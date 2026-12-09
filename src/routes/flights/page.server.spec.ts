import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFlight, type Flight, type FlightInput } from '#lib/server/flights.ts';
import { startTestDb, type TestDb } from '#lib/server/test-support/miniflare-d1.ts';

// The route reads its D1 binding from `cloudflare:workers`. Under Vitest the adapter's stand-in for
// that module reads `globalThis.__sveltekit_cloudflare_platform` when it loads, so the platform is
// set up before the route is imported. This relies on an adapter-cloudflare internal.
// `vi.mock('cloudflare:workers')` does not reach it, because the adapter resolves the module to a
// virtual one.
const workerEnv = vi.hoisted(() => {
	const env: { DB?: D1Database } = {};
	(globalThis as Record<string, unknown>).__sveltekit_cloudflare_platform = { env };
	return env;
});

// Every value is fictional: made-up routes on dates far in the past or the future.
const older: FlightInput = {
	departureDate: '1901-03-04',
	origin: 'ZZA',
	destination: 'ZZB',
	operatingCarrier: 'ZZ',
	marketingCarrier: 'ZZ',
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
	cabin: 'business',
	currency: 'EUR',
	pqf: true,
	flownMiles: 910
};

let testDb: TestDb | undefined;

beforeAll(async () => {
	testDb = await startTestDb();
	workerEnv.DB = testDb.db;
});

beforeEach(async () => {
	await testDb?.reset();
});

afterAll(async () => {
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
			{ id: newerId, ...newer },
			{ id: olderId, ...older }
		]);
	});
});
