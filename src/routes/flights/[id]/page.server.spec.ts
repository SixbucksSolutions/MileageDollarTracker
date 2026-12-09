import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { setWorkerEnv } from '#lib/server/test-support/platform.ts';
import { isHttpError, isRedirect } from '@sveltejs/kit';
import { createFlight, getFlight, type FlightInput } from '#lib/server/flights.ts';
import { startTestDb, type TestDb } from '#lib/server/test-support/miniflare-d1.ts';

// The route is imported after the platform module, which puts the adapter's platform in place.
const { actions, load } = await import('./+page.server.ts');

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

/** The form fields of a valid edit, different from `sample` in several fields. */
const validEdit: Record<string, string> = {
	departureDate: '1901-03-04',
	origin: 'ZZC',
	destination: 'ZZD',
	flightNumber: '8765',
	cabin: 'business',
	fareClass: 'J',
	priceCents: '2,000.50',
	// The form has no currency field, so the server ignores one that a request carries.
	currency: 'EUR',
	pqp: '1500',
	pqf: 'on',
	flownMiles: '2222'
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

function formOf(fields: Record<string, string>): FormData {
	const form = new FormData();
	for (const [name, value] of Object.entries(fields)) form.set(name, value);
	return form;
}

/** A minimal event: only what the route reads, cast to what the handler's type asks for. */
function eventFor(id: string, fields?: Record<string, string>) {
	const url = new URL(`https://app.example.test/flights/${id}`);
	return {
		params: { id },
		url,
		locals: {},
		request:
			fields === undefined
				? new Request(url)
				: new Request(url, { method: 'POST', body: formOf(fields) })
	};
}

type Event = ReturnType<typeof eventFor>;
type LoadEvent = Parameters<typeof load>[0];
type ActionEvent = Parameters<typeof actions.update>[0];

const runLoad = (event: Event) => load(event as unknown as LoadEvent);
const runUpdate = (event: Event) => actions.update(event as unknown as ActionEvent);
const runDelete = (event: Event) => actions.delete(event as unknown as ActionEvent);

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

async function expectRedirectToFlights(run: () => unknown) {
	const e = await thrown(run);
	expect(isRedirect(e)).toBe(true);
	expect(isRedirect(e) && e.status).toBe(303);
	expect(isRedirect(e) && e.location).toBe('/flights');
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
			}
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

describe('update action', () => {
	it('saves a valid submission and redirects 303 to /flights', async () => {
		const id = await createFlight(db, sample);
		await expectRedirectToFlights(() => runUpdate(eventFor(id, validEdit)));
		expect(await getFlight(db, id)).toEqual({
			id,
			airline: 'UA',
			departureDate: '1901-03-04',
			origin: 'ZZC',
			destination: 'ZZD',
			flightNumber: 8765,
			cabin: 'business',
			fareClass: 'J',
			priceCents: 200050,
			currency: 'USD',
			pqp: 1500,
			pqf: true,
			flownMiles: 2222
		});
	});

	it('writes USD whatever currency the request carries, and for a row saved in another currency', async () => {
		const id = await createFlight(db, sample);
		await db.prepare("UPDATE flights SET currency = 'EUR' WHERE uuid = ?").bind(id).run();
		await expectRedirectToFlights(() => runUpdate(eventFor(id, { ...validEdit, currency: 'GBP' })));
		const row = await db.prepare('SELECT currency FROM flights WHERE uuid = ?').bind(id).first();
		expect(row).toEqual({ currency: 'USD' });
	});

	it('changes the flight number and keeps the airline UA', async () => {
		const id = await createFlight(db, sample);
		await expectRedirectToFlights(() =>
			runUpdate(eventFor(id, { ...validEdit, flightNumber: '17', operatingCarrier: 'ZZ' }))
		);
		expect(await getFlight(db, id)).toMatchObject({ airline: 'UA', flightNumber: 17 });
		const row = await db
			.prepare('SELECT operating_carrier, marketing_carrier FROM flights WHERE uuid = ?')
			.bind(id)
			.first();
		expect(row).toEqual({ operating_carrier: 'UA', marketing_carrier: 'UA' });
	});

	it('asks for a flight number when the saved flight has none', async () => {
		const id = await createFlight(db, { ...sample, flightNumber: null });
		const data = (await runLoad(eventFor(id))) as { values: Record<string, string> };
		expect(data.values.flightNumber).toBe('');
		const result = (await runUpdate(eventFor(id, { ...validEdit, flightNumber: '' }))) as {
			status: number;
			data: { errors: Record<string, string> };
		};
		expect(result.status).toBe(400);
		expect(Object.keys(result.data.errors)).toEqual(['flightNumber']);
	});

	it('answers 400 with the errors and the submitted values, and changes nothing', async () => {
		const id = await createFlight(db, sample);
		const before = await getFlight(db, id);
		const bad = { ...validEdit, origin: 'Z', priceCents: 'abc', pqf: '' };
		const result = (await runUpdate(eventFor(id, bad))) as {
			status: number;
			data: { errors: Record<string, string>; values: Record<string, string> };
		};
		expect(result.status).toBe(400);
		expect(Object.keys(result.data.errors).sort()).toEqual(['origin', 'priceCents']);
		expect(result.data.values.origin).toBe('Z');
		expect(result.data.values.priceCents).toBe('abc');
		expect(result.data.values.destination).toBe('ZZD');
		expect(await getFlight(db, id)).toEqual(before);
	});

	it.each(badIds)('answers 404 to the id %j', async (id) => {
		const saved = await createFlight(db, sample);
		await expectNotFound(() => runUpdate(eventFor(id, validEdit)));
		expect((await getFlight(db, saved))?.origin).toBe('ZZA');
	});

	it('answers 404 to a valid submission for an id that is not saved', async () => {
		await expectNotFound(() => runUpdate(eventFor(missingId, validEdit)));
	});

	it('answers 404, not 400, to a bad submission for an id that is not saved', async () => {
		await expectNotFound(() => runUpdate(eventFor(missingId, { ...validEdit, origin: 'Z' })));
	});
});

describe('delete action', () => {
	it('answers 400 without the confirmation and deletes nothing', async () => {
		const id = await createFlight(db, sample);
		const e = await thrown(() => runDelete(eventFor(id, {})));
		expect(isHttpError(e)).toBe(true);
		expect(isHttpError(e) && e.status).toBe(400);
		expect(isHttpError(e) && e.body.message).toBe('The delete was not confirmed.');
		expect(await getFlight(db, id)).not.toBeNull();
	});

	it('answers 400 to a confirmation with any other value', async () => {
		const id = await createFlight(db, sample);
		const e = await thrown(() => runDelete(eventFor(id, { confirm: 'no' })));
		expect(isHttpError(e) && e.status).toBe(400);
		expect(await getFlight(db, id)).not.toBeNull();
	});

	it('deletes with the confirmation and redirects 303 to /flights', async () => {
		const id = await createFlight(db, sample);
		const other = await createFlight(db, { ...sample, origin: 'ZZE' });
		await expectRedirectToFlights(() => runDelete(eventFor(id, { confirm: 'yes' })));
		expect(await getFlight(db, id)).toBeNull();
		expect(await getFlight(db, other)).not.toBeNull();
	});

	it('answers 404, not 400, to an unconfirmed delete of an id that is not saved', async () => {
		await expectNotFound(() => runDelete(eventFor(missingId, {})));
	});

	it('answers 404 to an id that is not saved, and to a second delete', async () => {
		const id = await createFlight(db, sample);
		await expectRedirectToFlights(() => runDelete(eventFor(id, { confirm: 'yes' })));
		await expectNotFound(() => runDelete(eventFor(id, { confirm: 'yes' })));
		await expectNotFound(() => runDelete(eventFor(missingId, { confirm: 'yes' })));
	});

	it.each(badIds)('answers 404 to the id %j', async (id) => {
		const saved = await createFlight(db, sample);
		await expectNotFound(() => runDelete(eventFor(id, { confirm: 'yes' })));
		expect(await getFlight(db, saved)).not.toBeNull();
	});
});
