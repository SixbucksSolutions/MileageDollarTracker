import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { isHttpError } from '@sveltejs/kit';
import { flightsPath, ticketPath } from '#lib/api.ts';
import { createFlight, type FlightInput } from '#lib/server/flights.ts';
import { createTicket, deleteTicket } from '#lib/server/tickets.ts';
import { apiEvent } from '#lib/server/test-support/api-request.ts';
import { startTestDb, type TestDb } from '#lib/server/test-support/miniflare-d1.ts';
import { setWorkerEnv } from '#lib/server/test-support/platform.ts';

// The route modules are imported after the platform module, which puts the adapter's platform in place.
const flightsApi = await import('../../api/2026-12-21/flights/+server.ts');
const ticketApi = await import('../../api/2026-12-21/tickets/[id]/+server.ts');
const pageModule = await import('./+page.ts');
const { load } = pageModule;

// Every value is fictional: real airport codes, which the API requires, on dates far in the future.
const sample: FlightInput = {
	departureDate: '2199-05-20',
	origin: 'ORD',
	destination: 'DEN',
	flightNumber: 4101,
	cabin: 'business',
	fareClass: 'J',
	priceCents: null,
	pqp: 300,
	pqf: true,
	flownMiles: null
};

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

type LoadEvent = Parameters<typeof load>[0];
type FlightsEvent = Parameters<typeof flightsApi.GET>[0];
type TicketEvent = Parameters<typeof ticketApi.GET>[0];

let asked: string[] = [];
beforeEach(() => {
	asked = [];
});

/** The `fetch` of the load: it hands each request to the API route, which reads the test database. */
async function apiFetch(path: string): Promise<Response> {
	asked.push(path);
	if (path === flightsPath()) return flightsApi.GET(apiEvent(path) as unknown as FlightsEvent);
	const id = decodeURIComponent(path.slice(path.lastIndexOf('/') + 1));
	return ticketApi.GET(apiEvent(path, { params: { id } }) as unknown as TicketEvent);
}

type Data = {
	ticket: { id: string; airfareCents: number; flights: { id: string; shareCents: number }[] };
	flights: { id: string }[];
};

const runLoad = (id: string) =>
	load({
		fetch: apiFetch,
		params: { id },
		url: new URL(`https://app.example.test/tickets/${id}`)
	} as unknown as LoadEvent) as Promise<Data>;

async function thrown(run: () => unknown): Promise<unknown> {
	try {
		await run();
	} catch (e) {
		return e;
	}
	throw new Error('The load did not throw.');
}

async function expectNotFound(run: () => unknown) {
	const e = await thrown(run);
	expect(isHttpError(e)).toBe(true);
	expect(isHttpError(e) && e.status).toBe(404);
	expect(isHttpError(e) && e.body.message).toBe('Ticket not found.');
}

// A valid id that no test saves.
const missingId = '3f2b8c1e-9d4a-4e7b-8a6c-0b1d2e3f4a5b';

describe('load', () => {
	it('returns the ticket with each flight’s share, and the ticket’s own flights and the free ones to pick from', async () => {
		const a = await createFlight(db, sample);
		const b = await createFlight(db, { ...sample, departureDate: '2199-05-27', pqp: 100 });
		const free = await createFlight(db, { ...sample, departureDate: '2199-06-10' });
		const other = await createFlight(db, { ...sample, departureDate: '2199-07-01' });
		await createTicket(db, { airfareCents: 20000, flightIds: [other] });
		const made = await createTicket(db, { airfareCents: 10001, flightIds: [a, b] });
		if (made.kind !== 'created') throw new Error('The ticket was not made.');

		const data = await runLoad(made.id);
		expect(data.ticket).toEqual({
			id: made.id,
			airfareCents: 10001,
			// 300 PQP and 100: 7500 and 2500 cents, and the leftover cent goes on the later flight.
			flights: [
				{ id: a, shareCents: 7500 },
				{ id: b, shareCents: 2501 }
			]
		});
		// The other ticket's flight is not offered, because the API would refuse it.
		expect(data.flights.map((flight) => flight.id).sort()).toEqual([a, b, free].sort());
		expect(asked.sort()).toEqual([flightsPath(), ticketPath(made.id)].sort());
	});

	it.each([
		'1',
		'0',
		'-1',
		'abc',
		'..',
		'',
		' ',
		missingId.toUpperCase(),
		`${missingId}\n`,
		`{${missingId}}`,
		missingId.replaceAll('-', '')
	])('answers 404, "Ticket not found.", to the id %j, and never sends it', async (id) => {
		await expectNotFound(() => runLoad(id));
		expect(asked).toEqual([]);
	});

	it('answers 404, "Ticket not found.", to an id that is not saved, from the API’s own 404', async () => {
		await expectNotFound(() => runLoad(missingId));
		expect(asked).toContain(ticketPath(missingId));
	});

	it('answers 404 to a ticket that has been deleted', async () => {
		const a = await createFlight(db, sample);
		const made = await createTicket(db, { airfareCents: 100, flightIds: [a] });
		if (made.kind !== 'created') throw new Error('The ticket was not made.');
		await deleteTicket(db, made.id);
		await expectNotFound(() => runLoad(made.id));
	});
});

describe('the ticket page has no form actions', () => {
	it('is not prerendered', () => {
		expect(pageModule.prerender).toBe(false);
	});

	it('exports no actions, so SvelteKit answers a POST to the page with 405', () => {
		expect(Object.keys(pageModule).sort()).toEqual(['load', 'prerender']);
		expect('actions' in pageModule).toBe(false);
	});
});
