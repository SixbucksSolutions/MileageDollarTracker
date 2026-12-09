import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { setWorkerEnv } from '#lib/server/test-support/platform.ts';
import { isHttpError } from '@sveltejs/kit';
import { createFlight, type FlightInput } from '#lib/server/flights.ts';
import { startTestDb, type TestDb } from '#lib/server/test-support/miniflare-d1.ts';

// The route is imported after the platform module, which puts the adapter's platform in place.
const pageServer = await import('./+page.server.ts');
const { load } = pageServer;

// Every value is fictional: made-up routes on dates far in the past or the future.
const sample: FlightInput = {
	departureDate: '2199-11-30',
	origin: 'ZZA',
	destination: 'ZZB',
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

/** A minimal event: only what the route reads, cast to what the handler's type asks for. */
function eventFor(id: string) {
	const url = new URL(`https://app.example.test/flights/${id}`);
	return { params: { id }, url, locals: {}, request: new Request(url) };
}

type Event = ReturnType<typeof eventFor>;
type LoadEvent = Parameters<typeof load>[0];

const runLoad = (event: Event) => load(event as unknown as LoadEvent);

/** Runs a handler that is expected to throw, and returns what it threw. */
async function thrown(run: () => unknown): Promise<unknown> {
	try {
		await run();
	} catch (e) {
		return e;
	}
	throw new Error('The handler did not throw.');
}

async function expectNotFound(run: () => unknown) {
	const e = await thrown(run);
	expect(isHttpError(e)).toBe(true);
	expect(isHttpError(e) && e.status).toBe(404);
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
		const data = await runLoad(eventFor(id));
		expect(data).toEqual({
			values: {
				departureDate: '2199-11-30',
				origin: 'ZZA',
				destination: 'ZZB',
				flightNumber: '4321',
				cabin: 'premium_economy',
				fareClass: 'Q',
				priceCents: '123.45',
				pqp: '678',
				pqf: 'on',
				flownMiles: '910'
			},
			currency: 'USD'
		});
	});

	it('returns the flight’s own stored currency, and USD for a null one', async () => {
		const id = await createFlight(db, sample);
		await db.prepare("UPDATE flights SET currency = 'EUR' WHERE uuid = ?").bind(id).run();
		expect(await runLoad(eventFor(id))).toMatchObject({ currency: 'EUR' });
		await db.prepare('UPDATE flights SET currency = NULL WHERE uuid = ?').bind(id).run();
		expect(await runLoad(eventFor(id))).toMatchObject({ currency: 'USD' });
	});

	it('shows an empty flight number for a flight saved without one, so that the form asks for it', async () => {
		const id = await createFlight(db, { ...sample, flightNumber: null });
		const data = (await runLoad(eventFor(id))) as { values: Record<string, string> };
		expect(data.values.flightNumber).toBe('');
	});

	it('shows an unknown cabin, fare class and price as empty, and every other field as saved', async () => {
		const id = await createFlight(db, {
			...sample,
			cabin: null,
			fareClass: null,
			priceCents: null
		});
		const data = (await runLoad(eventFor(id))) as { values: Record<string, string> };
		expect(data.values).toEqual({
			departureDate: '2199-11-30',
			origin: 'ZZA',
			destination: 'ZZB',
			flightNumber: '4321',
			cabin: '',
			fareClass: '',
			priceCents: '',
			pqp: '678',
			pqf: 'on',
			flownMiles: '910'
		});
	});

	it.each(badIds)('answers 404 to the id %j', async (id) => {
		await createFlight(db, sample);
		await expectNotFound(() => runLoad(eventFor(id)));
	});

	it('answers 404 to an id that is not saved', async () => {
		await expectNotFound(() => runLoad(eventFor(missingId)));
	});
});

describe('the edit page has no form actions', () => {
	it('is not prerendered', () => {
		expect(pageServer.prerender).toBe(false);
	});

	it('exports no actions, so SvelteKit answers a POST to the page with 405', () => {
		expect(Object.keys(pageServer).sort()).toEqual(['load', 'prerender']);
		expect('actions' in pageServer).toBe(false);
	});
});
