import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { setWorkerEnv } from '#lib/server/test-support/platform.ts';
import { isHttpError } from '@sveltejs/kit';
import { flightPath, ticketPath } from '#lib/api.ts';
import { createTicket } from '#lib/server/tickets.ts';
import { apiEvent } from '#lib/server/test-support/api-request.ts';
import { createFlight, type FlightInput } from '#lib/server/flights.ts';
import { startTestDb, type TestDb } from '#lib/server/test-support/miniflare-d1.ts';

// The route modules are imported after the platform module, which puts the adapter's platform in place.
const api = await import('../../api/2026-12-21/flights/[id]/+server.ts');
const ticketApi = await import('../../api/2026-12-21/tickets/[id]/+server.ts');
const pageModule = await import('./+page.ts');
const { load } = pageModule;

// Every value is fictional: made-up routes on dates far in the past or the future.
const sample: FlightInput = {
	departureDate: '2199-11-30',
	origin: 'SFO',
	destination: 'ORD',
	flightNumber: 4321,
	cabin: 'premium_economy',
	fareClass: 'Q',
	priceCents: 12345,
	pqp: 678,
	pqf: true,
	flownMiles: 910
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

type ApiEvent = Parameters<typeof api.GET>[0];
type LoadEvent = Parameters<typeof load>[0];

/** The paths the load asked for, so that a test can see that a bad id is never sent. */
let asked: string[] = [];

/** The `fetch` of the load: it hands each request to the API route, which reads the test database. */
async function apiFetch(path: string): Promise<Response> {
	asked.push(path);
	const id = decodeURIComponent(path.slice(path.lastIndexOf('/') + 1));
	if (path.includes('/tickets/')) {
		return ticketApi.GET(
			apiEvent(path, { params: { id } }) as unknown as Parameters<typeof ticketApi.GET>[0]
		);
	}
	return api.GET(apiEvent(path, { params: { id } }) as unknown as ApiEvent);
}

beforeEach(() => {
	asked = [];
});

const runLoad = (id: string) =>
	load({
		fetch: apiFetch,
		params: { id },
		url: new URL(`https://app.example.test/flights/${id}`)
	} as unknown as LoadEvent);

/** Runs a load that is expected to throw, and returns what it threw. */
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
	expect(isHttpError(e) && e.body.message).toBe('Flight not found.');
}

// A valid id that no test saves.
const missingId = '3f2b8c1e-9d4a-4e7b-8a6c-0b1d2e3f4a5b';

// Every integer id answers 404, because the integer key is no longer an address: `1` and `5` are
// the keys the first flights of a fresh table get.
const badIds = [
	'1',
	'5',
	'0',
	'-1',
	'1.5',
	'abc',
	'..',
	'',
	' ',
	missingId.toUpperCase(),
	'3f2b8c1e-9d4a-4e7b-8a6c-0b1d2e3f4a5b\n',
	'{3f2b8c1e-9d4a-4e7b-8a6c-0b1d2e3f4a5b}',
	missingId.replaceAll('-', '')
];

describe('load', () => {
	it('returns the saved flight as the form’s text', async () => {
		const id = await createFlight(db, sample);
		const data = await runLoad(id);
		expect(data).toEqual({
			values: {
				departureDate: '2199-11-30',
				origin: 'SFO',
				destination: 'ORD',
				flightNumber: '4321',
				cabin: 'premium_economy',
				fareClass: 'Q',
				priceCents: '123.45',
				pqp: '678',
				pqf: 'on'
			},
			currency: 'USD',
			ticket: null,
			// The API works the miles out from the airports (card #181), and the ratios come from them.
			ratios: { flownMiles: 1842, pqpPerDollarHundredths: 549, centsPerMile: 7 }
		});
		expect(asked).toEqual([flightPath(id)]);
	});

	it('returns the flight’s own stored currency, and USD for a null one', async () => {
		const id = await createFlight(db, sample);
		await db.prepare("UPDATE flights SET currency = 'EUR' WHERE uuid = ?").bind(id).run();
		expect(await runLoad(id)).toMatchObject({ currency: 'EUR' });
		await db.prepare('UPDATE flights SET currency = NULL WHERE uuid = ?').bind(id).run();
		expect(await runLoad(id)).toMatchObject({ currency: 'USD' });
	});

	it('shows an empty flight number for a flight saved without one, so that the form asks for it', async () => {
		const id = await createFlight(db, { ...sample, flightNumber: null });
		const data = (await runLoad(id)) as { values: Record<string, string> };
		expect(data.values.flightNumber).toBe('');
	});

	it('shows an unknown cabin, fare class and price as empty, and every other field as saved', async () => {
		const id = await createFlight(db, {
			...sample,
			cabin: null,
			fareClass: null,
			priceCents: null
		});
		const data = (await runLoad(id)) as { values: Record<string, string> };
		expect(data.values).toEqual({
			departureDate: '2199-11-30',
			origin: 'SFO',
			destination: 'ORD',
			flightNumber: '4321',
			cabin: '',
			fareClass: '',
			priceCents: '',
			pqp: '678',
			pqf: 'on'
		});
	});

	it('leaves the price empty for a flight with only an estimate, and gives its ratios without a PQP per dollar (card #185)', async () => {
		const id = await createFlight(db, { ...sample, priceCents: null });
		const data = (await runLoad(id)) as {
			values: Record<string, string>;
			ticket: unknown;
			ratios: unknown;
		};
		// The estimate, 678 PQP at a dollar each, is not the form's text, so that saving cannot keep it as
		// a typed price.
		expect(data.values.priceCents).toBe('');
		expect(data.ticket).toBeNull();
		// 67,800 cents over 1,842 miles is 36.8 cents a mile, rounded up.
		expect(data.ratios).toEqual({
			flownMiles: 1842,
			pqpPerDollarHundredths: null,
			centsPerMile: 37
		});
		expect(asked).toEqual([flightPath(id)]);
	});

	it('leaves out a zero price’s ratios, as a flight with no price and no PQP has none', async () => {
		const id = await createFlight(db, { ...sample, priceCents: null, pqp: 0 });
		const data = (await runLoad(id)) as { ratios: unknown };
		expect(data.ratios).toEqual({
			flownMiles: 1842,
			pqpPerDollarHundredths: null,
			centsPerMile: null
		});
	});

	it('reads the ticket of a flight on one, with its airfare and flights, and shows its share (card #185)', async () => {
		const first = await createFlight(db, { ...sample, priceCents: null });
		const second = await createFlight(db, {
			...sample,
			departureDate: '2199-12-02',
			priceCents: null,
			pqp: 322
		});
		const made = await createTicket(db, { airfareCents: 128450, flightIds: [first, second] });
		if (made.kind !== 'created') throw new Error('The ticket was not saved.');
		const data = (await runLoad(first)) as {
			values: Record<string, string>;
			ticket: unknown;
			ratios: unknown;
		};
		expect(data.ticket).toEqual({
			id: made.id,
			airfareCents: 128450,
			flights: 2,
			label: '$1,284.50, 2 flights'
		});
		// The share of 678 of 1,000 PQP, a real price, which the page shows disabled.
		expect(data.values.priceCents).toBe('870.89');
		expect(data.ratios).toEqual({ flownMiles: 1842, pqpPerDollarHundredths: 77, centsPerMile: 48 });
		expect(asked).toEqual([flightPath(first), ticketPath(made.id)]);
	});

	it.each(badIds)('answers 404, "Flight not found.", to the id %j', async (id) => {
		await createFlight(db, sample);
		await expectNotFound(() => runLoad(id));
		expect(asked).toEqual([]);
	});

	it('answers 404, "Flight not found.", to an id that is not saved, from the API’s own 404', async () => {
		await expectNotFound(() => runLoad(missingId));
		expect(asked).toEqual([flightPath(missingId)]);
	});

	it('answers 404 to an id the API says is malformed, as the page does for itself', async () => {
		// The API answers 404 to what the page refuses, so that the two never disagree.
		const response = await api.GET(
			apiEvent(flightPath('5'), { params: { id: '5' } }) as unknown as ApiEvent
		);
		expect(response.status).toBe(404);
	});
});

describe('the edit page has no form actions', () => {
	it('is not prerendered', () => {
		expect(pageModule.prerender).toBe(false);
	});

	it('exports no actions, so SvelteKit answers a POST to the page with 405', () => {
		expect(Object.keys(pageModule).sort()).toEqual(['load', 'prerender']);
		expect('actions' in pageModule).toBe(false);
	});
});
