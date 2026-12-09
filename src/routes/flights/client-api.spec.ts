// The pages' client against the API's own handlers: a fake `fetch` that hands each request to the
// route that serves it, over a test database. It shows that what the client sends is what the API
// accepts, and that what the API answers is what the client reads.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { setWorkerEnv } from '#lib/server/test-support/platform.ts';
import { API_VERSION } from '#lib/api.ts';
import {
	createFlight as sendCreate,
	deleteFlight as sendDelete,
	updateFlight as sendUpdate,
	type FlightFetch
} from '#lib/flight-client.ts';
import { parseFlightForm } from '#lib/flight-form.ts';
import { createFlight, getFlight, listFlights, type FlightInput } from '#lib/server/flights.ts';
import { apiEvent } from '#lib/server/test-support/api-request.ts';
import { startTestDb, type TestDb } from '#lib/server/test-support/miniflare-d1.ts';

// The routes are imported after the platform module, which puts the adapter's platform in place.
const collection = await import('../api/2026-12-09/flights/+server.ts');
const member = await import('../api/2026-12-09/flights/[id]/+server.ts');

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

/** A `fetch` that answers from the API's handlers, as the Worker would route the request. */
const apiFetch: FlightFetch = (input, init = {}) => {
	const method = init.method ?? 'GET';
	const headers = Object.fromEntries(new Headers(init.headers));
	const call = { method, headers, body: init.body ?? undefined };
	const prefix = `/api/${API_VERSION}/flights`;
	if (input === prefix) {
		const handler = (collection as Record<string, unknown>)[method] as (e: unknown) => Response;
		return Promise.resolve(handler(apiEvent(input, call)));
	}
	const id = decodeURIComponent(input.slice(prefix.length + 1));
	const handler = (member as Record<string, unknown>)[method] as (e: unknown) => Response;
	return Promise.resolve(handler(apiEvent(input, { ...call, params: { id } })));
};

function parsed(overrides: Record<string, string | null> = {}) {
	const fields: Record<string, string | null> = {
		departureDate: '2199-11-30',
		origin: 'zza',
		destination: 'ZZB',
		flightNumber: '4321',
		cabin: 'premium_economy',
		fareClass: 'q',
		priceCents: '$1,234.50',
		pqp: '678',
		pqf: 'on',
		flownMiles: '910',
		...overrides
	};
	const form = new FormData();
	for (const [name, text] of Object.entries(fields)) if (text !== null) form.set(name, text);
	const result = parseFlightForm(form);
	if (!result.ok) throw new Error('The form was refused.');
	return result.value;
}

describe('the pages’ client against the API', () => {
	it('adds a flight with a POST that the API accepts', async () => {
		expect(await sendCreate(apiFetch, parsed())).toEqual({ status: 'ok' });
		const saved = (await listFlights(db)).map((flight) => ({ ...flight, id: undefined }));
		expect(saved).toEqual([
			{
				airline: 'UA',
				departureDate: '2199-11-30',
				origin: 'ZZA',
				destination: 'ZZB',
				flightNumber: 4321,
				cabin: 'premium_economy',
				fareClass: 'Q',
				priceCents: 123450,
				currency: 'USD',
				pqp: 678,
				pqf: true,
				flownMiles: 910
			}
		]);
	});

	it('adds a flight with no flown miles and no PQF', async () => {
		expect(await sendCreate(apiFetch, parsed({ flownMiles: '', pqf: null }))).toEqual({
			status: 'ok'
		});
		expect(await listFlights(db)).toMatchObject([{ flownMiles: null, pqf: false }]);
	});

	it('edits a flight with a PUT that the API accepts', async () => {
		const id = await createFlight(db, sample);
		const edit = parsed({ origin: 'zzc', destination: 'zzd', flightNumber: '8765', pqp: '1500' });
		expect(await sendUpdate(apiFetch, id, edit)).toEqual({ status: 'ok' });
		expect(await getFlight(db, id)).toMatchObject({
			origin: 'ZZC',
			destination: 'ZZD',
			flightNumber: 8765,
			pqp: 1500
		});
	});

	it('deletes a flight with a DELETE that the API accepts', async () => {
		const id = await createFlight(db, sample);
		const other = await createFlight(db, { ...sample, origin: 'ZZE' });
		expect(await sendDelete(apiFetch, id)).toEqual({ status: 'ok' });
		expect(await getFlight(db, id)).toBeNull();
		expect(await getFlight(db, other)).not.toBeNull();
	});

	it('reads a 404 for a flight that is not there as not found, for an edit and for a delete', async () => {
		const missing = '3f2b8c1e-9d4a-4e7b-8a6c-0b1d2e3f4a5b';
		expect(await sendUpdate(apiFetch, missing, parsed())).toMatchObject({ status: 'notFound' });
		expect(await sendDelete(apiFetch, missing)).toMatchObject({ status: 'notFound' });
		expect(await sendUpdate(apiFetch, 'not-an-id', parsed())).toMatchObject({
			status: 'notFound'
		});
	});

	it('reads a 400 as the server’s message for the field, and writes nothing', async () => {
		// A body the form's own check would refuse, sent anyway: the server decides, so it refuses it.
		const value = { ...parsed(), flightNumber: 0 };
		const result = await sendCreate(apiFetch, value);
		expect(result).toMatchObject({ status: 'fieldErrors' });
		expect(Object.keys('errors' in result ? result.errors : {})).toEqual(['flightNumber']);
		expect(await listFlights(db)).toEqual([]);
	});

	it('reads a 400 on an edit as the server’s message, and changes nothing', async () => {
		const id = await createFlight(db, sample);
		const before = await getFlight(db, id);
		const result = await sendUpdate(apiFetch, id, { ...parsed(), pqp: -1 });
		expect(result.status).toBe('fieldErrors');
		expect(Object.keys('errors' in result ? result.errors : {})).toEqual(['pqp']);
		expect(await getFlight(db, id)).toEqual(before);
	});
});
