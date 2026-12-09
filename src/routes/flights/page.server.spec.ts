import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { setWorkerEnv } from '#lib/server/test-support/platform.ts';
import { createFlight, type Flight, type FlightInput } from '#lib/server/flights.ts';
import { startTestDb, type TestDb } from '#lib/server/test-support/miniflare-d1.ts';

// Every value is fictional: made-up routes on dates far in the past or the future.
const older: FlightInput = {
	departureDate: '1901-03-04',
	origin: 'ZZA',
	destination: 'ZZB',
	flightNumber: 4321,
	cabin: 'economy',
	fareClass: 'Y',
	priceCents: 10000,
	currency: 'USD',
	pqp: 100,
	pqf: false,
	flownMiles: null
};
const newer: FlightInput = {
	...older,
	departureDate: '2199-11-30',
	origin: 'ZZC',
	destination: 'ZZD',
	flightNumber: null,
	cabin: 'business',
	currency: 'EUR',
	pqf: true,
	flownMiles: 910
};

let testDb: TestDb | undefined;

beforeAll(async () => {
	testDb = await startTestDb();
	setWorkerEnv({ DB: testDb.db });
});

beforeEach(async () => {
	await testDb?.reset();
});

afterAll(async () => {
	setWorkerEnv({});
	await testDb?.dispose();
});

async function callLoad(): Promise<{ flights: Flight[] }> {
	const { load } = await import('./+page.server.ts');
	const event = {
		request: new Request('https://app.example.test/flights'),
		url: new URL('https://app.example.test/flights'),
		params: {},
		locals: {}
	};
	return (await load(event as unknown as Parameters<typeof load>[0])) as { flights: Flight[] };
}

describe('the flight list page', () => {
	it('is not prerendered', async () => {
		const { prerender } = await import('./+page.server.ts');
		expect(prerender).toBe(false);
	});

	it('returns no flights from an empty database', async () => {
		expect((await callLoad()).flights).toEqual([]);
	});

	it('returns every flight, newest departure first, with every field', async () => {
		const olderId = await createFlight(testDb!.db, older);
		const newerId = await createFlight(testDb!.db, newer);

		const { flights } = await callLoad();

		expect(flights).toEqual([
			{ id: newerId, airline: 'UA', ...newer },
			{ id: olderId, airline: 'UA', ...older }
		]);
	});
});
