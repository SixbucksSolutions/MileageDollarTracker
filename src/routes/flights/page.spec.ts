import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { setWorkerEnv } from '#lib/server/test-support/platform.ts';
import { render } from 'svelte/server';
import { flightsPath } from '#lib/api.ts';
import type { ReadFlight } from '#lib/flight-reads.ts';
import { apiEvent } from '#lib/server/test-support/api-request.ts';
import { createFlight, listFlights, type FlightInput } from '#lib/server/flights.ts';
import { startTestDb, type TestDb } from '#lib/server/test-support/miniflare-d1.ts';
import Page from './+page.svelte';

// The route modules are imported after the platform module, which puts the adapter's platform in place.
const api = await import('../api/2026-12-21/flights/+server.ts');
const pageModule = await import('./+page.ts');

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

/** The `fetch` of the load: it hands each request to the API route, which reads the test database. */
async function apiFetch(path: string, init?: RequestInit): Promise<Response> {
	expect(path).toBe(flightsPath());
	expect(init?.method).toBe('GET');
	return api.GET(apiEvent(path) as unknown as Parameters<typeof api.GET>[0]);
}

async function callLoad(fetchFn: typeof apiFetch = apiFetch): Promise<{ flights: ReadFlight[] }> {
	const event = { fetch: fetchFn, params: {}, url: new URL('https://app.example.test/flights') };
	return (await pageModule.load(event as unknown as Parameters<typeof pageModule.load>[0])) as {
		flights: ReadFlight[];
	};
}

describe('the flight list page’s load', () => {
	it('is not prerendered', () => {
		expect(pageModule.prerender).toBe(false);
	});

	it('exports no actions, so SvelteKit answers a POST to the page with 405', () => {
		expect(Object.keys(pageModule).sort()).toEqual(['load', 'prerender']);
		expect('actions' in pageModule).toBe(false);
	});

	it('returns no flights from an empty database', async () => {
		expect((await callLoad()).flights).toEqual([]);
	});

	it('returns every flight the API lists, newest departure first, with every field', async () => {
		const olderId = await createFlight(testDb!.db, older);
		const newerId = await createFlight(testDb!.db, newer);

		const { flights } = await callLoad();

		// The airports are not in the table, so neither flight has flown miles (card #181).
		const added = { airline: 'UA', currency: 'USD', estimatedPriceCents: null, ticketId: null };
		expect(flights).toEqual([
			{ id: newerId, ...added, ...newer, flownMiles: null },
			{ id: olderId, ...added, ...older }
		]);
	});

	it('keeps the order the list showed before the API: date, then most recently saved, then rowid', async () => {
		await createFlight(testDb!.db, { ...older, departureDate: '2199-01-01', flightNumber: 1 });
		await createFlight(testDb!.db, { ...older, departureDate: '2199-03-01', flightNumber: 2 });
		await createFlight(testDb!.db, { ...older, departureDate: '2199-01-01', flightNumber: 3 });
		await createFlight(testDb!.db, { ...older, departureDate: '2199-01-01', flightNumber: 4 });
		// Every row saved in the same second, so that only the tie-break orders the three of one date.
		await testDb!.db.prepare("UPDATE flights SET created_at = '2199-01-01 00:00:00'").run();

		const { flights } = await callLoad();
		const stored = await listFlights(testDb!.db);

		expect(flights.map((flight) => flight.id)).toEqual(stored.map((flight) => flight.id));
		expect(flights.map((flight) => flight.flightNumber)).toEqual([2, 4, 3, 1]);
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
				[
					'id',
					'airline',
					'currency',
					'estimatedPriceCents',
					'ticketId',
					...Object.keys(older)
				].sort()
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

	it('reads the list again each time it runs, so a write that invalidates it shows fresh data', async () => {
		expect((await callLoad()).flights).toEqual([]);
		const id = await createFlight(testDb!.db, newer);
		expect((await callLoad()).flights.map((flight) => flight.id)).toEqual([id]);
		await testDb!.db.prepare('DELETE FROM flights WHERE uuid = ?').bind(id).run();
		expect((await callLoad()).flights).toEqual([]);
	});

	it('gives the error page a message when the read fails, and does not catch it', async () => {
		const failing = () =>
			Promise.resolve(
				new Response('{}', { status: 500, headers: { 'content-type': 'application/problem+json' } })
			);
		await expect(callLoad(failing)).rejects.toMatchObject({ status: 500 });
	});
});
