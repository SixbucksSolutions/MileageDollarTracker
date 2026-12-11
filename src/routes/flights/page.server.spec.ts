import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { setWorkerEnv } from '#lib/server/test-support/platform.ts';
import { createFlight, type Flight, type FlightInput } from '#lib/server/flights.ts';
import { startTestDb, type TestDb } from '#lib/server/test-support/miniflare-d1.ts';
import { render } from 'svelte/server';
import Page from './+page.svelte';

// Every value is fictional: made-up routes on dates far in the past or the future.
const older: FlightInput = {
	departureDate: '1901-03-04',
	origin: 'ZZA',
	destination: 'ZZB',
	flightNumber: 4321,
	cabin: 'economy',
	fareClass: 'Y',
	priceCents: 10000,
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

	it('exports no actions, so SvelteKit answers a POST to the page with 405', async () => {
		const pageServer = await import('./+page.server.ts');
		expect(Object.keys(pageServer).sort()).toEqual(['load', 'prerender']);
		expect('actions' in pageServer).toBe(false);
	});

	it('returns no flights from an empty database', async () => {
		expect((await callLoad()).flights).toEqual([]);
	});

	it('returns every flight, newest departure first, with every field', async () => {
		const olderId = await createFlight(testDb!.db, older);
		const newerId = await createFlight(testDb!.db, newer);

		const { flights } = await callLoad();

		expect(flights).toEqual([
			{ id: newerId, airline: 'UA', currency: 'USD', ...newer },
			{ id: olderId, airline: 'UA', currency: 'USD', ...older }
		]);
	});

	it('shows no integer key in the data or the page, only UUIDs in the addresses', async () => {
		const olderId = await createFlight(testDb!.db, older);
		const newerId = await createFlight(testDb!.db, newer);
		const keys = await testDb!.db.prepare('SELECT rowid AS id FROM flights').all<{ id: number }>();
		expect(keys.results).toHaveLength(2);

		const data = await callLoad();
		expect(data.flights.map((flight) => flight.id)).toEqual([newerId, olderId]);
		for (const flight of data.flights) {
			expect(typeof flight.id).toBe('string');
			expect(Object.keys(flight).sort()).toEqual(
				['id', 'airline', 'currency', ...Object.keys(older)].sort()
			);
		}

		const props = {
			data: {
				...data,
				schema: { ok: true as const, version: 5 },
				backup: { status: 'none' as const }
			},
			params: {},
			form: null
		};
		const body = render(Page, { props }).body;
		// Every flight address is `/flights/new`, `/flights/import` or `/flights/<uuid>`, and none is
		// an integer.
		const addresses = [...body.matchAll(/\/flights\/([^"?#\s]*)/g)].map((match) => match[1]);
		expect(addresses.filter((segment) => segment !== 'new' && segment !== 'import').sort()).toEqual(
			[newerId, olderId].sort()
		);
		for (const { id } of keys.results) {
			expect(body).not.toMatch(new RegExp(`/flights/${id}(?![0-9a-f-])`));
		}
		expect(body).not.toMatch(/\/flights\/\d+(?![0-9a-f-])/);
	});
});
