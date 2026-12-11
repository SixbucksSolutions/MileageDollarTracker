import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import { setWorkerEnv } from '#lib/server/test-support/platform.ts';
import { createFlight, type FlightInput } from '#lib/server/flights.ts';
import { startTestDb, type TestDb } from '#lib/server/test-support/miniflare-d1.ts';
import { createPqpActivity } from '#lib/server/pqp-activity.ts';
import type { SavedActivityKey, SavedFlightKey } from '#lib/import-preview.ts';
import Page from './+page.svelte';

// Every value is fictional: made-up flights on dates far in the past or the future.
const older: FlightInput = {
	departureDate: '1901-03-04',
	origin: 'ORD',
	destination: 'DEN',
	flightNumber: 4321,
	cabin: 'economy',
	fareClass: 'Y',
	priceCents: 10000,
	pqp: 100,
	pqf: false,
	flownMiles: 888
};
const newer: FlightInput = {
	...older,
	departureDate: '2199-11-30',
	origin: 'SFO',
	destination: 'IAH',
	flightNumber: null,
	cabin: null,
	fareClass: null,
	priceCents: null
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

type LoadData = { saved: SavedFlightKey[]; savedActivity: SavedActivityKey[] };

async function callLoad(): Promise<LoadData> {
	const { load } = await import('./+page.server.ts');
	const event = {
		request: new Request('https://app.example.test/flights/import'),
		url: new URL('https://app.example.test/flights/import'),
		params: {},
		locals: {}
	};
	return (await load(event as unknown as Parameters<typeof load>[0])) as LoadData;
}

describe('the import page’s load', () => {
	it('is not prerendered', async () => {
		const { prerender } = await import('./+page.server.ts');
		expect(prerender).toBe(false);
	});

	it('exports no actions, so SvelteKit answers a POST to the page with 405', async () => {
		const pageServer = await import('./+page.server.ts');
		expect(Object.keys(pageServer).sort()).toEqual(['load', 'prerender']);
	});

	it('gives no saved flights from an empty database', async () => {
		expect(await callLoad()).toEqual({ saved: [], savedActivity: [] });
	});

	it('gives every saved flight, with only its key, its PQP and its PQF', async () => {
		const olderId = await createFlight(testDb!.db, older);
		const newerId = await createFlight(testDb!.db, newer);
		expect(await callLoad()).toEqual({
			saved: [
				{
					id: newerId,
					departureDate: '2199-11-30',
					flightNumber: null,
					origin: 'SFO',
					destination: 'IAH',
					pqp: 100,
					pqf: false
				},
				{
					id: olderId,
					departureDate: '1901-03-04',
					flightNumber: 4321,
					origin: 'ORD',
					destination: 'DEN',
					pqp: 100,
					pqf: false
				}
			],
			savedActivity: []
		});
	});

	it('gives every saved PQP activity row oldest first, with only the fields the duplicate check needs', async () => {
		const id = await createPqpActivity(testDb!.db, {
			activityDate: '2199-11-30',
			description: 'Fictional seat purchase',
			pqpTenths: 605,
			pqf: false
		});
		const partnerId = await createPqpActivity(testDb!.db, {
			activityDate: '1901-03-04',
			description: 'ZZ 4321 NRT - CDG',
			pqpTenths: 2500,
			pqf: true
		});
		// A second copy of the first row, added later, comes after it.
		const copyId = await createPqpActivity(testDb!.db, {
			activityDate: '2199-11-30',
			description: 'Fictional seat purchase',
			pqpTenths: 605,
			pqf: false
		});
		const purchase = {
			activityDate: '2199-11-30',
			description: 'Fictional seat purchase',
			pqpTenths: 605
		};
		expect(await callLoad()).toEqual({
			saved: [],
			savedActivity: [
				{
					id: partnerId,
					activityDate: '1901-03-04',
					description: 'ZZ 4321 NRT - CDG',
					pqpTenths: 2500
				},
				{ id, ...purchase },
				{ id: copyId, ...purchase }
			]
		});
	});
});

describe('the import page before a file is chosen', () => {
	const body = render(Page, {
		props: {
			data: {
				saved: [],
				savedActivity: [],
				schema: { ok: true as const, version: 5 },
				backup: { status: 'none' as const }
			},
			params: {},
			form: null
		}
	}).body;

	it('has a disabled file input for a CSV, until its JavaScript runs', () => {
		expect(body).toMatch(/<input[^>]*type="file"[^>]*accept="\.csv,text\/csv"[^>]*disabled/);
	});

	it('has no form, so that nothing is ever posted natively', () => {
		expect(body).not.toContain('<form');
	});

	it('shows no preview and no Save until a file is read', () => {
		expect(body).not.toContain('New flights');
		expect(body).not.toContain('<button');
	});

	it('links back to the flight list', () => {
		expect(body).toContain('href="/flights"');
	});
});
