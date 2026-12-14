import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import { flightsPath, pqpActivityPath } from '#lib/api.ts';
import type { ApiFetch } from '#lib/api-client.ts';
import type { SavedActivityKey, SavedFlightKey } from '#lib/import-preview.ts';
import Page from './+page.svelte';

// Every value is fictional: made-up flights and activity on dates far in the past or the future.

/** The page's route modules, by file name. */
const modules = Object.keys(import.meta.glob('./+page*.{ts,svelte}')).sort();

/** A flight as `GET .../flights` sends it, newest departure date first. */
const FLIGHTS = [
	{
		id: 'f2',
		departureDate: '2199-11-30',
		origin: 'SFO',
		destination: 'IAH',
		airline: 'UA',
		flightNumber: null,
		cabin: null,
		fareClass: null,
		priceCents: null,
		currency: 'USD',
		pqp: 100,
		pqf: false,
		flownMiles: 888
	},
	{
		id: 'f1',
		departureDate: '1901-03-04',
		origin: 'ORD',
		destination: 'DEN',
		airline: 'UA',
		flightNumber: 4321,
		cabin: 'economy',
		fareClass: 'Y',
		priceCents: 10000,
		currency: 'USD',
		pqp: 100,
		pqf: false,
		flownMiles: 888
	}
];

/** PQP activity as `GET .../pqp-activity` sends it, newest first: a second copy added after the first. */
const ACTIVITY = [
	{
		id: 'copy',
		activityDate: '2199-11-30',
		description: 'Fictional seat purchase',
		pqp: 60.5,
		pqf: 0
	},
	{
		id: 'first',
		activityDate: '2199-11-30',
		description: 'Fictional seat purchase',
		pqp: 60.5,
		pqf: 0
	},
	{ id: 'partner', activityDate: '1901-03-04', description: 'ZZ 4321 NRT - CDG', pqp: 250, pqf: 1 }
];

/** A fake `fetch` that answers the two lists the load reads. */
function apiFetch(flights: unknown, activity: unknown): ApiFetch {
	return (input) => {
		const body = input === flightsPath() ? flights : input === pqpActivityPath() ? activity : null;
		if (body === null) return Promise.resolve(new Response('', { status: 404 }));
		return Promise.resolve(
			new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })
		);
	};
}

type LoadData = { saved: SavedFlightKey[]; savedActivity: SavedActivityKey[] };

async function callLoad(fetchFn: ApiFetch): Promise<LoadData> {
	const { load } = await import('./+page.ts');
	const event = {
		fetch: fetchFn,
		url: new URL('https://app.example.test/flights/import'),
		params: {}
	};
	return (await load(event as unknown as Parameters<typeof load>[0])) as LoadData;
}

describe('the import page’s load', () => {
	it('is not prerendered', async () => {
		const { prerender } = await import('./+page.ts');
		expect(prerender).toBe(false);
	});

	it('has no server module, so the page has no actions and SvelteKit answers a POST with 405', () => {
		expect(modules).toEqual(['./+page.svelte', './+page.ts']);
	});

	it('gives no saved flights from empty lists', async () => {
		expect(await callLoad(apiFetch([], []))).toEqual({ saved: [], savedActivity: [] });
	});

	it('gives every saved flight in the API’s order, with only its key, its PQP and its PQF', async () => {
		expect((await callLoad(apiFetch(FLIGHTS, []))).saved).toEqual([
			{
				id: 'f2',
				departureDate: '2199-11-30',
				flightNumber: null,
				origin: 'SFO',
				destination: 'IAH',
				pqp: 100,
				pqf: false
			},
			{
				id: 'f1',
				departureDate: '1901-03-04',
				flightNumber: 4321,
				origin: 'ORD',
				destination: 'DEN',
				pqp: 100,
				pqf: false
			}
		]);
	});

	it('gives every saved PQP activity row oldest first, with only the fields the duplicate check needs', async () => {
		const purchase = {
			activityDate: '2199-11-30',
			description: 'Fictional seat purchase',
			pqpTenths: 605
		};
		expect(await callLoad(apiFetch([], ACTIVITY))).toEqual({
			saved: [],
			savedActivity: [
				{
					id: 'partner',
					activityDate: '1901-03-04',
					description: 'ZZ 4321 NRT - CDG',
					pqpTenths: 2500
				},
				{ id: 'first', ...purchase },
				{ id: 'copy', ...purchase }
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
			params: {}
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
