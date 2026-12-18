// Tests one ticket, `GET`, `PUT` and `DELETE .../tickets/<id>` (card #181), through the route
// handlers, against real D1 with the migrations applied. Every flight, ticket and figure is
// fictional: real airport codes, which the API requires, on dates far in the future, and made-up
// airfares.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { setWorkerEnv } from '#lib/server/test-support/platform.ts';
import { flightPath, ticketPath, ticketsPath } from '#lib/api.ts';
import { TICKET_MESSAGES } from '#lib/ticket-json.ts';
import {
	createFlight,
	getFlight,
	prepareFlightUpdates,
	type FlightInput
} from '#lib/server/flights.ts';
import { TICKET_NOT_FOUND } from '#lib/server/ticket-api.ts';
import { createTicket } from '#lib/server/tickets.ts';
import {
	apiEvent,
	corsHeaders,
	expectProblem,
	type ApiCall
} from '#lib/server/test-support/api-request.ts';
import { startTestDb, type TestDb } from '#lib/server/test-support/miniflare-d1.ts';

// The routes are imported after the platform module, which puts the adapter's platform in place.
const { GET, PUT, DELETE, fallback } = await import('./+server.ts');
const flightRoute = await import('../../flights/[id]/+server.ts');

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

const UNKNOWN_ID = '0aa0aa0a-0aa0-4aa0-8aa0-0aa0aa0aa0aa';

let testDb: TestDb | undefined;
let db: D1Database;

beforeAll(async () => {
	testDb = await startTestDb();
	db = testDb.db;
	setWorkerEnv({ DB: db });
});

beforeEach(async () => {
	await testDb?.reset();
});

afterAll(async () => {
	setWorkerEnv({});
	await testDb?.dispose();
});

type Event = Parameters<typeof GET>[0];

function call(handler: typeof GET, id: string, extra: ApiCall = {}): Promise<Response> {
	return Promise.resolve(
		handler(apiEvent(ticketPath(id), { params: { id }, ...extra }) as unknown as Event)
	);
}

/** The flight as the API answers it. */
async function readFlight(id: string) {
	const response = await flightRoute.GET(
		apiEvent(flightPath(id), { params: { id } }) as unknown as Parameters<typeof flightRoute.GET>[0]
	);
	return response.json<Record<string, unknown>>();
}

/** Saves the round trip on a ticket of 400.01 dollars, and returns the ids. */
async function saved(): Promise<{ a: string; b: string; id: string }> {
	const a = await createFlight(db, outbound);
	const b = await createFlight(db, back);
	const made = await createTicket(db, { airfareCents: 40001, flightIds: [a, b].sort() });
	if (made.kind !== 'created') throw new Error('The ticket was not made.');
	return { a, b, id: made.id };
}

describe(`GET ${ticketsPath()}/<id>`, () => {
	it('answers 200 with the ticket, its airfare and each flight’s share', async () => {
		const { a, b, id } = await saved();
		const response = await call(GET, id);
		expect(response.status).toBe(200);
		expect(response.headers.get('content-type')).toBe('application/json');
		expect(corsHeaders(response)).toEqual([]);
		expect(await response.json()).toEqual({
			id,
			airfareCents: 40001,
			flights: [
				{ id: a, shareCents: 30000 },
				{ id: b, shareCents: 10001 }
			]
		});
	});

	it('re-splits the ticket on the next read after the import corrects a PQP', async () => {
		const { a, b, id } = await saved();
		await db.batch(
			prepareFlightUpdates(db, [
				{ id: b, pqp: 300, pqf: true, previousPqp: 100, previousPqf: true }
			])
		);
		expect(await (await call(GET, id)).json()).toMatchObject({
			flights: [
				{ id: a, shareCents: 20000 },
				{ id: b, shareCents: 20001 }
			]
		});
		expect(await readFlight(b)).toMatchObject({ priceCents: 20001, ticketId: id });
	});

	it('answers 404 as problem JSON for an id no ticket has, and for a malformed id', async () => {
		for (const target of [UNKNOWN_ID, '5', UNKNOWN_ID.toUpperCase(), 'new']) {
			const problem = await expectProblem(await call(GET, target), 404);
			expect(problem.detail).toBe(TICKET_NOT_FOUND);
		}
	});
});

describe(`PUT ${ticketsPath()}/<id>`, () => {
	it('replaces the airfare and answers the ticket split anew', async () => {
		const { a, b, id } = await saved();
		const response = await call(PUT, id, {
			method: 'PUT',
			json: { airfareCents: 80000, flightIds: [a, b] }
		});
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({
			id,
			airfareCents: 80000,
			flights: [
				{ id: a, shareCents: 60000 },
				{ id: b, shareCents: 20000 }
			]
		});
	});

	it('takes a flight off the ticket, which then has no price and is estimated', async () => {
		const { a, b, id } = await saved();
		const response = await call(PUT, id, {
			method: 'PUT',
			json: { airfareCents: 40001, flightIds: [a] }
		});
		expect(await response.json()).toEqual({
			id,
			airfareCents: 40001,
			flights: [{ id: a, shareCents: 40001 }]
		});
		expect(await readFlight(b)).toMatchObject({
			priceCents: null,
			estimatedPriceCents: 10000,
			ticketId: null
		});
		expect(await getFlight(db, b)).toMatchObject({ priceCents: null, ticketId: null });
	});

	it('puts a flight on the ticket and clears its typed price', async () => {
		const { a, b, id } = await saved();
		const c = await createFlight(db, { ...outbound, departureDate: '2199-05-01', flightNumber: 5 });
		const response = await call(PUT, id, {
			method: 'PUT',
			json: { airfareCents: 70000, flightIds: [a, b, c] }
		});
		expect(response.status).toBe(200);
		expect(await getFlight(db, c)).toMatchObject({
			priceCents: null,
			ticketId: id,
			price: { cents: 30000, source: 'ticket' }
		});
	});

	it('refuses a PUT that would leave the ticket with no flight', async () => {
		const { id } = await saved();
		const problem = await expectProblem(
			await call(PUT, id, { method: 'PUT', json: { airfareCents: 1, flightIds: [] } }),
			400
		);
		expect(problem.errors).toEqual({ flightIds: TICKET_MESSAGES.flightIdsEmpty });
		expect((await (await call(GET, id)).json<{ flights: unknown[] }>()).flights).toHaveLength(2);
	});

	it('answers 409 for a flight on another ticket or not saved, and changes nothing', async () => {
		const { a, b, id } = await saved();
		const c = await createFlight(db, { ...outbound, departureDate: '2199-05-01', flightNumber: 5 });
		const other = await createTicket(db, { airfareCents: 5, flightIds: [c] });
		if (other.kind !== 'created') throw new Error('Not made.');
		const before = await (await call(GET, id)).json();
		const problem = (await expectProblem(
			await call(PUT, id, {
				method: 'PUT',
				json: { airfareCents: 1, flightIds: [a, c, UNKNOWN_ID] }
			}),
			409
		)) as { flightConflicts?: { id: string; reason: string }[] };
		expect(problem.flightConflicts).toEqual(
			[
				{ id: c, reason: 'on-another-ticket' },
				{ id: UNKNOWN_ID, reason: 'not-found' }
			].sort((x, y) => (x.id < y.id ? -1 : 1))
		);
		expect(await (await call(GET, id)).json()).toEqual(before);
		expect(await getFlight(db, b)).toMatchObject({ ticketId: id });
	});

	it('answers 400 with a message per field, and changes nothing', async () => {
		const { a, id } = await saved();
		const problem = await expectProblem(
			await call(PUT, id, { method: 'PUT', json: { airfareCents: '1', flightIds: [a], x: 1 } }),
			400
		);
		expect(problem.errors).toEqual({
			x: TICKET_MESSAGES.unknown,
			airfareCents: TICKET_MESSAGES.airfareNotNumber
		});
		expect(await (await call(GET, id)).json()).toMatchObject({ airfareCents: 40001 });
	});

	it('answers 404 for an unknown or malformed id, whatever the body holds', async () => {
		const { a } = await saved();
		for (const target of [UNKNOWN_ID, '5']) {
			for (const json of [{ airfareCents: 1, flightIds: [a] }, { x: 1 }]) {
				await expectProblem(await call(PUT, target, { method: 'PUT', json }), 404);
			}
		}
		expect(await getFlight(db, a)).toMatchObject({ price: { cents: 30000, source: 'ticket' } });
	});

	it('answers 415 to a body that is not JSON before anything else', async () => {
		const { id } = await saved();
		for (const target of [id, UNKNOWN_ID, '5']) {
			await expectProblem(
				await call(PUT, target, {
					method: 'PUT',
					body: 'airfareCents=1',
					headers: { 'content-type': 'application/x-www-form-urlencoded' }
				}),
				415
			);
		}
	});

	it('answers 413 to a body over 64 KiB', async () => {
		const { a, id } = await saved();
		const padded = JSON.stringify({ airfareCents: 1, flightIds: [a] }) + ' '.repeat(64 * 1024);
		await expectProblem(
			await call(PUT, id, {
				method: 'PUT',
				body: padded,
				headers: { 'content-type': 'application/json' }
			}),
			413
		);
	});
});

describe(`DELETE ${ticketsPath()}/<id>`, () => {
	it('answers 204, deletes the ticket, and takes each flight off it, so each is estimated', async () => {
		const { a, b, id } = await saved();
		const response = await call(DELETE, id, { method: 'DELETE' });
		expect(response.status).toBe(204);
		expect(await response.text()).toBe('');
		await expectProblem(await call(GET, id), 404);
		expect(await readFlight(a)).toMatchObject({
			priceCents: null,
			estimatedPriceCents: 30000,
			ticketId: null
		});
		expect(await readFlight(b)).toMatchObject({ estimatedPriceCents: 10000, ticketId: null });
		// The links are cleared in the same batch, so no ticket_id is left to name the deleted ticket.
		const left = await db
			.prepare('SELECT count(*) AS n FROM flights WHERE ticket_id IS NOT NULL')
			.first();
		expect(left).toEqual({ n: 0 });
	});

	it('lets a flight of the deleted ticket be deleted', async () => {
		const { a, id } = await saved();
		await call(DELETE, id, { method: 'DELETE' });
		const response = await flightRoute.DELETE(
			apiEvent(flightPath(a), { method: 'DELETE', params: { id: a } }) as unknown as Parameters<
				typeof flightRoute.DELETE
			>[0]
		);
		expect(response.status).toBe(204);
	});

	it('answers 404 the second time, for an unknown id and for a malformed one', async () => {
		const { id } = await saved();
		await call(DELETE, id, { method: 'DELETE' });
		for (const target of [id, UNKNOWN_ID, '1']) {
			await expectProblem(await call(DELETE, target, { method: 'DELETE' }), 404);
		}
	});
});

describe(`every other method on ${ticketsPath()}/<id>`, () => {
	it.each(['POST', 'PATCH', 'OPTIONS'])(
		'answers %s with 405 and an Allow header',
		async (method) => {
			const { id } = await saved();
			const response = await fallback(
				apiEvent(ticketPath(id), { method, params: { id } }) as unknown as Parameters<
					typeof fallback
				>[0]
			);
			await expectProblem(response, 405);
			expect(response.headers.get('allow')).toBe('GET, HEAD, PUT, DELETE');
		}
	);
});
