import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { flightsPath } from '#lib/api.ts';
import { createFlight, type FlightInput } from '#lib/server/flights.ts';
import { createTicket } from '#lib/server/tickets.ts';
import { apiEvent } from '#lib/server/test-support/api-request.ts';
import { startTestDb, type TestDb } from '#lib/server/test-support/miniflare-d1.ts';
import { setWorkerEnv } from '#lib/server/test-support/platform.ts';

// The route modules are imported after the platform module, which puts the adapter's platform in place.
const flightsApi = await import('../../api/2026-12-21/flights/+server.ts');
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
	priceCents: 55555,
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

let asked: string[] = [];
beforeEach(() => {
	asked = [];
});

/** The `fetch` of the load: it hands each request to the API route, which reads the test database. */
async function apiFetch(path: string): Promise<Response> {
	asked.push(path);
	return flightsApi.GET(apiEvent(path) as unknown as FlightsEvent);
}

const runLoad = () =>
	load({
		fetch: apiFetch,
		url: new URL('https://app.example.test/tickets/new')
	} as unknown as LoadEvent) as Promise<{ flights: { id: string }[] }>;

describe('load', () => {
	it('offers the flights that have no ticket, newest departure first', async () => {
		const older = await createFlight(db, { ...sample, departureDate: '2199-05-01' });
		const newer = await createFlight(db, { ...sample, departureDate: '2199-06-01' });
		const data = await runLoad();
		expect(data.flights.map((flight) => flight.id)).toEqual([newer, older]);
		expect(asked).toEqual([flightsPath()]);
	});

	it('leaves out a flight that is on a ticket, past or booked', async () => {
		const free = await createFlight(db, sample);
		const taken = await createFlight(db, { ...sample, departureDate: '2199-05-22' });
		const booked = await createFlight(db, { ...sample, departureDate: '2299-01-01' });
		await createTicket(db, { airfareCents: 10000, flightIds: [taken, booked] });
		const data = await runLoad();
		expect(data.flights.map((flight) => flight.id)).toEqual([free]);
	});

	it('offers none when there is no flight', async () => {
		expect((await runLoad()).flights).toEqual([]);
	});
});

describe('the new ticket page has no form actions', () => {
	it('is not prerendered', () => {
		expect(pageModule.prerender).toBe(false);
	});

	it('exports no actions, so SvelteKit answers a POST to the page with 405', () => {
		expect(Object.keys(pageModule).sort()).toEqual(['load', 'prerender']);
		expect('actions' in pageModule).toBe(false);
	});
});
