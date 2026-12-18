// Tests the ticket collection, `GET` and `POST .../tickets` (card #181), through the route handlers,
// against real D1 with the migrations applied. Every flight, ticket and figure is fictional: real
// airport codes, which the API requires, on dates far in the future, and made-up airfares.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { setWorkerEnv } from '#lib/server/test-support/platform.ts';
import { flightPath, flightsPath, ticketPath, ticketsPath } from '#lib/api.ts';
import { TICKET_MESSAGES } from '#lib/ticket-json.ts';
import { createFlight, getFlight, type FlightInput } from '#lib/server/flights.ts';
import { createTicket, deleteTicket } from '#lib/server/tickets.ts';
import {
	apiEvent,
	corsHeaders,
	expectProblem,
	type ApiCall
} from '#lib/server/test-support/api-request.ts';
import { startTestDb, type TestDb } from '#lib/server/test-support/miniflare-d1.ts';
import { racingDb } from '#lib/server/test-support/racing-d1.ts';

// The routes are imported after the platform module, which puts the adapter's platform in place.
const { GET, POST, fallback } = await import('./+server.ts');
const flightRoute = await import('../flights/[id]/+server.ts');

const outbound: FlightInput = {
	departureDate: '2199-04-01',
	origin: 'ORD',
	destination: 'DEN',
	flightNumber: 4101,
	cabin: 'business',
	fareClass: 'J',
	priceCents: 55555,
	pqp: 300,
	pqf: true,
	flownMiles: null
};
const back: FlightInput = {
	...outbound,
	departureDate: '2199-04-08',
	origin: 'DEN',
	destination: 'ORD',
	flightNumber: 4102,
	pqp: 100
};

const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const UNKNOWN_ID = '0aa0aa0a-0aa0-4aa0-8aa0-0aa0aa0aa0aa';
const KEY = '00000000-0000-4000-8000-0000000000b1';

let testDb: TestDb | undefined;
let db: D1Database;

beforeAll(async () => {
	testDb = await startTestDb();
	db = testDb.db;
});

beforeEach(async () => {
	setWorkerEnv({ DB: db });
	await testDb?.reset();
});

afterAll(async () => {
	setWorkerEnv({});
	await testDb?.dispose();
});

type Event = Parameters<typeof GET>[0];

function get(call: ApiCall = {}) {
	return GET(apiEvent(ticketsPath(), call) as unknown as Event);
}

function post(call: ApiCall & { key?: string }) {
	const headers = { ...call.headers };
	if (call.key !== undefined) headers['idempotency-key'] = `"${call.key}"`;
	return POST(apiEvent(ticketsPath(), { method: 'POST', ...call, headers }) as unknown as Event);
}

/** Saves the two flights of a round trip and returns their ids, the outbound first. */
async function roundTrip(): Promise<[string, string]> {
	return [await createFlight(db, outbound), await createFlight(db, back)];
}

/** The flight as the API answers it. */
async function readFlight(id: string) {
	const response = await flightRoute.GET(
		apiEvent(flightPath(id), { params: { id } }) as unknown as Parameters<typeof flightRoute.GET>[0]
	);
	return response.json<Record<string, unknown>>();
}

async function count(table: string): Promise<number> {
	const row = await db.prepare(`SELECT count(*) AS n FROM ${table}`).first<{ n: number }>();
	return row?.n ?? -1;
}

describe(`GET ${ticketsPath()}`, () => {
	it('answers 200 with an empty JSON array when there are no tickets', async () => {
		const response = await get();
		expect(response.status).toBe(200);
		expect(response.headers.get('content-type')).toBe('application/json');
		expect(response.headers.get('cache-control')).toBe('no-store');
		expect(corsHeaders(response)).toEqual([]);
		expect(await response.json()).toEqual([]);
	});

	it('lists every ticket, most recently saved first, each with its flights and shares', async () => {
		const [a, b] = await roundTrip();
		const c = await createFlight(db, { ...outbound, departureDate: '2199-06-01', flightNumber: 7 });
		const first = await createTicket(db, { airfareCents: 40001, flightIds: [a, b].sort() });
		const second = await createTicket(db, { airfareCents: 999, flightIds: [c] });
		if (first.kind !== 'created' || second.kind !== 'created') throw new Error('Not made.');
		// Both saved in one second, so the rowid orders them, newest first.
		await db.prepare("UPDATE tickets SET created_at = '2199-01-01 00:00:00'").run();
		const tickets = await (await get()).json<object[]>();
		expect(tickets).toEqual([
			{ id: second.id, airfareCents: 999, flights: [{ id: c, shareCents: 999 }] },
			{
				id: first.id,
				airfareCents: 40001,
				flights: [
					{ id: a, shareCents: 30000 },
					{ id: b, shareCents: 10001 }
				]
			}
		]);
		expect(Object.keys(tickets[0])).toEqual(['id', 'airfareCents', 'flights']);
	});
});

describe(`POST ${ticketsPath()}`, () => {
	it('answers 201 with a Location path and the ticket, its shares adding up to the airfare', async () => {
		const [a, b] = await roundTrip();
		const response = await post({ json: { airfareCents: 40001, flightIds: [b, a] } });
		expect(response.status).toBe(201);
		expect(response.headers.get('content-type')).toBe('application/json');
		expect(corsHeaders(response)).toEqual([]);
		const ticket = await response.json<{ id: string }>();
		expect(ticket.id).toMatch(uuidV4);
		expect(response.headers.get('location')).toBe(ticketPath(ticket.id));
		expect(ticket).toEqual({
			id: ticket.id,
			airfareCents: 40001,
			flights: [
				{ id: a, shareCents: 30000 },
				{ id: b, shareCents: 10001 }
			]
		});
	});

	it('gives each flight its share as its price and its ticket, and clears its typed price', async () => {
		const [a, b] = await roundTrip();
		const ticket = await (
			await post({ json: { airfareCents: 40001, flightIds: [a, b] } })
		).json<{ id: string }>();
		expect(await readFlight(a)).toMatchObject({
			priceCents: 30000,
			estimatedPriceCents: null,
			ticketId: ticket.id
		});
		expect(await readFlight(b)).toMatchObject({ priceCents: 10001, ticketId: ticket.id });
		const stored = await db
			.prepare('SELECT price_cents, ticket_id FROM flights ORDER BY departure_date')
			.all();
		expect(stored.results).toEqual([
			{ price_cents: null, ticket_id: ticket.id },
			{ price_cents: null, ticket_id: ticket.id }
		]);
	});

	it('takes any flight, past or booked', async () => {
		const past = await createFlight(db, { ...outbound, departureDate: '1901-03-04' });
		const booked = await createFlight(db, back);
		const response = await post({ json: { airfareCents: 500, flightIds: [past, booked] } });
		expect(response.status).toBe(201);
	});

	it('ignores id and flights in the body', async () => {
		const [a] = await roundTrip();
		const response = await post({
			json: {
				id: UNKNOWN_ID,
				flights: [{ id: UNKNOWN_ID, shareCents: 1 }],
				airfareCents: 7,
				flightIds: [a]
			}
		});
		expect(response.status).toBe(201);
		const ticket = await response.json<{ id: string }>();
		expect(ticket).toEqual({ id: ticket.id, airfareCents: 7, flights: [{ id: a, shareCents: 7 }] });
		expect(ticket.id).not.toBe(UNKNOWN_ID);
	});

	it('answers 400 with a message per field, as the flight API does, and saves nothing', async () => {
		const [a] = await roundTrip();
		const problem = await expectProblem(
			await post({ json: { airfareCents: 0, flightIds: [a, a], extra: 1 } }),
			400
		);
		expect(problem.errors).toEqual({
			extra: TICKET_MESSAGES.unknown,
			airfareCents: TICKET_MESSAGES.airfare,
			flightIds: TICKET_MESSAGES.flightIdTwice
		});
		expect(await count('tickets')).toBe(0);
	});

	it('refuses a ticket with no flight', async () => {
		const problem = await expectProblem(
			await post({ json: { airfareCents: 100, flightIds: [] } }),
			400
		);
		expect(problem.errors).toEqual({ flightIds: TICKET_MESSAGES.flightIdsEmpty });
	});

	it('answers 400 for a body that is not valid JSON, or not an object', async () => {
		for (const raw of ['', '{', '[]', 'null']) {
			await expectProblem(
				await post({ body: raw, headers: { 'content-type': 'application/json' } }),
				400
			);
		}
	});

	it('answers 409 for a flight that is not saved, listing it, and saves nothing', async () => {
		const [a] = await roundTrip();
		const problem = (await expectProblem(
			await post({ json: { airfareCents: 100, flightIds: [a, UNKNOWN_ID] } }),
			409
		)) as { flightConflicts?: unknown };
		expect(problem.flightConflicts).toEqual([{ id: UNKNOWN_ID, reason: 'not-found' }]);
		expect(await count('tickets')).toBe(0);
		expect(await getFlight(db, a)).toMatchObject({ ticketId: null, priceCents: 55555 });
	});

	it('answers 409 for a flight on another ticket, listing it, and saves nothing', async () => {
		const [a, b] = await roundTrip();
		const taken = await createTicket(db, { airfareCents: 100, flightIds: [a] });
		if (taken.kind !== 'created') throw new Error('Not made.');
		const problem = (await expectProblem(
			await post({ json: { airfareCents: 100, flightIds: [a, b] } }),
			409
		)) as { flightConflicts?: unknown };
		expect(problem.flightConflicts).toEqual([{ id: a, reason: 'on-another-ticket' }]);
		expect(await count('tickets')).toBe(1);
		expect(await getFlight(db, b)).toMatchObject({ ticketId: null, priceCents: 55555 });
	});

	it('takes a flight whose ticket_id names no saved ticket, which counts as none', async () => {
		const [a] = await roundTrip();
		await db.prepare('UPDATE flights SET ticket_id = ? WHERE uuid = ?').bind(UNKNOWN_ID, a).run();
		expect((await post({ json: { airfareCents: 100, flightIds: [a] } })).status).toBe(201);
	});

	it('lets one of two racing tickets take a flight, and answers the other 409', async () => {
		const [a, b] = await roundTrip();
		const race = racingDb(db, 2);
		setWorkerEnv({ DB: race.db });
		// Each request sends its batch before either runs, so only the guard in the batch can stop one.
		const answers = await Promise.all([
			post({ json: { airfareCents: 100, flightIds: [a] } }),
			post({ json: { airfareCents: 200, flightIds: [a, b] } })
		]);
		expect(race.failures).toBe(1);
		expect(answers.map((answer) => answer.status).sort()).toEqual([201, 409]);
		expect(await count('tickets')).toBe(1);
	});

	it('answers 413 to a body over 64 KiB, and 415 to a body that is not JSON', async () => {
		const [a] = await roundTrip();
		const padded = JSON.stringify({ airfareCents: 1, flightIds: [a] }) + ' '.repeat(64 * 1024);
		await expectProblem(
			await post({ body: padded, headers: { 'content-type': 'application/json' } }),
			413
		);
		await expectProblem(
			await post({ body: 'airfareCents=1', headers: { 'content-type': 'text/plain' } }),
			415
		);
		expect(await count('tickets')).toBe(0);
	});
});

describe(`POST ${ticketsPath()} with an Idempotency-Key`, () => {
	it('saves one ticket and its key, and answers a repeat with the same ticket', async () => {
		const [a, b] = await roundTrip();
		const first = await post({ json: { airfareCents: 40001, flightIds: [a, b] }, key: KEY });
		expect(first.status).toBe(201);
		// The order of the ids does not make another body.
		const repeat = await post({ json: { airfareCents: 40001, flightIds: [b, a] }, key: KEY });
		expect(repeat.status).toBe(201);
		const [one, two] = [await first.json(), await repeat.json()];
		expect(two).toEqual(one);
		expect(repeat.headers.get('location')).toBe(first.headers.get('location'));
		expect(await count('tickets')).toBe(1);
		const keys = await db.prepare('SELECT resource, created_id FROM idempotency_keys').all();
		expect(keys.results).toEqual([{ resource: 'tickets', created_id: (one as { id: string }).id }]);
	});

	it('answers 422 to the key with another body, and saves nothing', async () => {
		const [a, b] = await roundTrip();
		await post({ json: { airfareCents: 40001, flightIds: [a] }, key: KEY });
		await expectProblem(
			await post({ json: { airfareCents: 40002, flightIds: [a] }, key: KEY }),
			422
		);
		await expectProblem(
			await post({ json: { airfareCents: 40001, flightIds: [a, b] }, key: KEY }),
			422
		);
		expect(await count('tickets')).toBe(1);
	});

	it('answers 422 to a key that a flight add saved', async () => {
		const [a] = await roundTrip();
		const flights = await import('../flights/+server.ts');
		const added = await flights.POST(
			apiEvent(flightsPath(), {
				method: 'POST',
				json: { ...outbound, flightNumber: 1, flownMiles: undefined },
				headers: { 'idempotency-key': KEY }
			}) as unknown as Parameters<typeof flights.POST>[0]
		);
		expect(added.status).toBe(201);
		await expectProblem(await post({ json: { airfareCents: 1, flightIds: [a] }, key: KEY }), 422);
	});

	it('answers 409 to a repeat whose ticket has since been deleted, and saves nothing', async () => {
		const [a] = await roundTrip();
		const first = await (
			await post({ json: { airfareCents: 1, flightIds: [a] }, key: KEY })
		).json<{ id: string }>();
		expect(await deleteTicket(db, first.id)).toBe(true);
		await expectProblem(await post({ json: { airfareCents: 1, flightIds: [a] }, key: KEY }), 409);
		expect(await count('tickets')).toBe(0);
		expect(await getFlight(db, a)).toMatchObject({ ticketId: null });
	});

	it('saves no key for a 400 or a 409, so the key is still free', async () => {
		const [a] = await roundTrip();
		await expectProblem(await post({ json: { airfareCents: 0, flightIds: [a] }, key: KEY }), 400);
		await expectProblem(
			await post({ json: { airfareCents: 1, flightIds: [UNKNOWN_ID] }, key: KEY }),
			409
		);
		expect(await count('idempotency_keys')).toBe(0);
		expect((await post({ json: { airfareCents: 1, flightIds: [a] }, key: KEY })).status).toBe(201);
	});

	it('answers 400 to a key that is not a lower-case UUIDv4, before the body', async () => {
		const problem = await expectProblem(
			await post({
				body: '{',
				headers: { 'content-type': 'application/json', 'idempotency-key': 'x' }
			}),
			400
		);
		expect(problem.detail).toContain('Idempotency-Key');
	});

	it('saves one ticket for two racing adds with one key', async () => {
		const [a] = await roundTrip();
		const race = racingDb(db, 2);
		setWorkerEnv({ DB: race.db });
		const answers = await Promise.all([
			post({ json: { airfareCents: 1, flightIds: [a] }, key: KEY }),
			post({ json: { airfareCents: 1, flightIds: [a] }, key: KEY })
		]);
		expect(race.failures).toBe(1);
		expect(answers.map((answer) => answer.status)).toEqual([201, 201]);
		const [one, two] = await Promise.all(answers.map((answer) => answer.json()));
		expect(one).toEqual(two);
		expect(await count('tickets')).toBe(1);
	});
});

describe(`every other method on ${ticketsPath()}`, () => {
	it.each(['PUT', 'PATCH', 'DELETE', 'OPTIONS'])(
		'answers %s with 405 and an Allow header',
		async (method) => {
			const response = await fallback(
				apiEvent(ticketsPath(), { method }) as unknown as Parameters<typeof fallback>[0]
			);
			await expectProblem(response, 405);
			expect(response.headers.get('allow')).toBe('GET, HEAD, POST');
		}
	);
});
