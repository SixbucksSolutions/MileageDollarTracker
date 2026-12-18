import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { setWorkerEnv } from '#lib/server/test-support/platform.ts';
import { flightPath, flightsPath } from '#lib/api.ts';
import { createFlight, getFlight, listFlights, type FlightInput } from '#lib/server/flights.ts';
import {
	apiEvent,
	corsHeaders,
	expectProblem,
	omit,
	type ApiCall
} from '#lib/server/test-support/api-request.ts';
import { startTestDb, type TestDb } from '#lib/server/test-support/miniflare-d1.ts';

// The route is imported after the platform module, which puts the adapter's platform in place.
const { GET, PUT, DELETE, fallback } = await import('./+server.ts');

// Every flight is fictional: real airport codes, which the API requires, on dates far in the future.
const sample: FlightInput = {
	departureDate: '2199-11-30',
	origin: 'ORD',
	destination: 'DEN',
	flightNumber: 4321,
	cabin: 'premium_economy',
	fareClass: 'Q',
	priceCents: 12345,
	pqp: 678,
	pqf: true,
	flownMiles: 910
};

/** `sample` as the server reads it back under `id`, on no ticket and with its typed price. */
function savedSample(id: string) {
	return {
		...sample,
		id,
		airline: 'UA',
		currency: 'USD',
		ticketId: null,
		price: { cents: sample.priceCents, source: 'typed' }
	};
}

/** A valid replacement, different from `sample` in every field. */
const replacement = {
	departureDate: '1901-03-04',
	origin: 'SFO',
	destination: 'IAH',
	flightNumber: 8765,
	cabin: 'business',
	fareClass: 'J',
	priceCents: 200050,
	pqp: 1500,
	pqf: false,
	flownMiles: 2222
};

const UNKNOWN_ID = '0aa0aa0a-0aa0-4aa0-8aa0-0aa0aa0aa0aa';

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

type Event = Parameters<typeof GET>[0];

function call(handler: typeof GET, id: string, extra: ApiCall = {}): Promise<Response> {
	return Promise.resolve(
		handler(apiEvent(flightPath(id), { params: { id }, ...extra }) as unknown as Event)
	);
}

describe(`GET ${flightsPath()}/<id>`, () => {
	it('answers 200 with the flight', async () => {
		const id = await createFlight(db, sample);
		const response = await call(GET, id);
		expect(response.status).toBe(200);
		expect(response.headers.get('content-type')).toBe('application/json');
		expect(corsHeaders(response)).toEqual([]);
		expect(await response.json()).toEqual({ ...sample, id, airline: 'UA', currency: 'USD' });
	});

	it('answers 404 as problem JSON for an id no flight has', async () => {
		const problem = await expectProblem(await call(GET, UNKNOWN_ID), 404);
		expect(problem.detail).toBe('Flight not found.');
	});

	it.each([
		['an old integer id', '5'],
		['an upper-case UUID', '0AA0AA0A-0AA0-4AA0-8AA0-0AA0AA0AA0AA'],
		['a UUID without hyphens', '0aa0aa0a0aa04aa08aa00aa0aa0aa0aa'],
		['a version 1 UUID', '0aa0aa0a-0aa0-1aa0-8aa0-0aa0aa0aa0aa'],
		['text', 'new']
	])('answers 404 as problem JSON for %s, as the pages do', async (_, id) => {
		await createFlight(db, sample);
		await expectProblem(await call(GET, id), 404);
	});
});

describe(`PUT ${flightsPath()}/<id>`, () => {
	it('answers 200 with the flight, and replaces every editable field', async () => {
		const id = await createFlight(db, sample);
		const response = await call(PUT, id, { method: 'PUT', json: replacement });
		expect(response.status).toBe(200);
		expect(response.headers.get('content-type')).toBe('application/json');
		const expected = { ...replacement, id, airline: 'UA', currency: 'USD' };
		expect(await response.json()).toEqual(expected);
		expect(await getFlight(db, id)).toEqual({
			...expected,
			ticketId: null,
			price: { cents: replacement.priceCents, source: 'typed' }
		});
		expect(await listFlights(db)).toHaveLength(1);
	});

	it('edits a flight into Premium Plus and out of it, and answers it on a GET (card #168)', async () => {
		const id = await createFlight(db, sample);
		const plus = { ...replacement, cabin: 'premium_plus' };
		const response = await call(PUT, id, { method: 'PUT', json: plus });
		expect(response.status).toBe(200);
		expect(await response.json()).toMatchObject({ id, cabin: 'premium_plus' });
		expect(await (await call(GET, id)).json()).toEqual({
			...plus,
			id,
			airline: 'UA',
			currency: 'USD'
		});
		await call(PUT, id, { method: 'PUT', json: { ...plus, cabin: 'premium_economy' } });
		expect((await getFlight(db, id))?.cabin).toBe('premium_economy');
	});

	it('turns a missing or null optional field into null', async () => {
		const id = await createFlight(db, sample);
		const response = await call(PUT, id, { method: 'PUT', json: omit(replacement, 'flownMiles') });
		expect(response.status).toBe(200);
		expect((await getFlight(db, id))?.flownMiles).toBeNull();

		await call(PUT, id, { method: 'PUT', json: replacement });
		await call(PUT, id, { method: 'PUT', json: { ...replacement, flownMiles: null } });
		expect((await getFlight(db, id))?.flownMiles).toBeNull();
	});

	it('turns a missing or null cabin, fareClass and priceCents into null', async () => {
		const id = await createFlight(db, sample);
		const unknown = { cabin: null, fareClass: null, priceCents: null };
		const left = omit(omit(omit(replacement, 'cabin'), 'fareClass'), 'priceCents');
		const response = await call(PUT, id, { method: 'PUT', json: left });
		expect(response.status).toBe(200);
		expect(await response.json()).toMatchObject(unknown);
		expect(await getFlight(db, id)).toMatchObject(unknown);

		await call(PUT, id, { method: 'PUT', json: replacement });
		await call(PUT, id, { method: 'PUT', json: { ...replacement, ...unknown } });
		expect(await getFlight(db, id)).toMatchObject(unknown);
	});

	it('refuses an airport code that is not in the airport table, and changes nothing', async () => {
		const id = await createFlight(db, sample);
		const problem = await expectProblem(
			await call(PUT, id, { method: 'PUT', json: { ...replacement, destination: 'ZZZ' } }),
			400
		);
		expect(problem.errors).toEqual({
			destination:
				'This code is not in the airport list, which holds airports with scheduled service.'
		});
		expect(await getFlight(db, id)).toEqual(savedSample(id));
	});

	it('answers 400 for a missing required field, and changes nothing', async () => {
		const id = await createFlight(db, sample);
		const problem = await expectProblem(
			await call(PUT, id, { method: 'PUT', json: omit(replacement, 'pqf') }),
			400
		);
		expect(Object.keys(problem.errors ?? {})).toEqual(['pqf']);
		expect(await getFlight(db, id)).toEqual(savedSample(id));
	});

	it('ignores id, airline and currency in the body, and keeps its own', async () => {
		const id = await createFlight(db, sample);
		const response = await call(PUT, id, {
			method: 'PUT',
			json: { ...replacement, id: UNKNOWN_ID, airline: 'ZZ', currency: 'EUR' }
		});
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ ...replacement, id, airline: 'UA', currency: 'USD' });
		expect(await getFlight(db, UNKNOWN_ID)).toBeNull();
	});

	it('refuses an unknown field with 400', async () => {
		const id = await createFlight(db, sample);
		const problem = await expectProblem(
			await call(PUT, id, { method: 'PUT', json: { ...replacement, colour: 'blue' } }),
			400
		);
		expect(problem.errors).toEqual({ colour: 'This field is not part of a flight.' });
	});

	it.each([
		['a string for a number', { flightNumber: '4321' }, 'flightNumber'],
		['a float for an integer', { pqp: 1.5 }, 'pqp'],
		['a float for the price', { priceCents: 123.45 }, 'priceCents'],
		['a number for pqf', { pqf: 1 }, 'pqf'],
		['a string for pqf', { pqf: 'true' }, 'pqf'],
		['null for a required field', { departureDate: null }, 'departureDate'],
		['a number for text', { origin: 5 }, 'origin'],
		['a string for flown miles', { flownMiles: '910' }, 'flownMiles'],
		['an object for a number', { pqp: {} }, 'pqp']
	])('answers 400 for %s, naming only that field', async (_, change, field) => {
		const id = await createFlight(db, sample);
		const problem = await expectProblem(
			await call(PUT, id, { method: 'PUT', json: { ...replacement, ...change } }),
			400
		);
		expect(Object.keys(problem.errors ?? {})).toEqual([field]);
		expect((await getFlight(db, id))?.origin).toBe('ORD');
	});

	it('answers 400 for a body that is not valid JSON, or not an object', async () => {
		const id = await createFlight(db, sample);
		for (const raw of ['', '{', '[]', 'null']) {
			await expectProblem(
				await call(PUT, id, {
					method: 'PUT',
					body: raw,
					headers: { 'content-type': 'application/json' }
				}),
				400
			);
		}
	});

	it('answers 413 to a body over 64 KiB, and changes nothing', async () => {
		const id = await createFlight(db, sample);
		const padded = JSON.stringify(replacement) + ' '.repeat(64 * 1024);
		await expectProblem(
			await call(PUT, id, {
				method: 'PUT',
				body: padded,
				headers: { 'content-type': 'application/json' }
			}),
			413
		);
		expect((await getFlight(db, id))?.origin).toBe('ORD');
	});

	it('answers 400, keyed flightNumber, to a PUT of the GET body of a flight with no flight number', async () => {
		// A flight saved before migration 0003 has no flight number, so the row is set to NULL
		// directly, as that migration left the older rows. The API never writes null.
		const id = await createFlight(db, sample);
		await db.prepare('UPDATE flights SET flight_number = NULL WHERE uuid = ?').bind(id).run();

		const read = await call(GET, id);
		expect(read.status).toBe(200);
		const flight = await read.json<{ flightNumber: unknown }>();
		expect(flight.flightNumber).toBeNull();

		// A PUT of the same body is refused, because the flight number is required.
		const put = await call(PUT, id, { method: 'PUT', json: flight });
		const problem = await expectProblem(put, 400);
		expect(Object.keys(problem.errors ?? {})).toEqual(['flightNumber']);
		expect((await getFlight(db, id))?.flightNumber).toBeNull();

		// With a number it is accepted.
		const fixed = await call(PUT, id, { method: 'PUT', json: { ...flight, flightNumber: 12 } });
		expect(fixed.status).toBe(200);
		expect((await getFlight(db, id))?.flightNumber).toBe(12);
	});

	it('answers 404 for an unknown id even when the body is invalid, as the pages do', async () => {
		await expectProblem(await call(PUT, UNKNOWN_ID, { method: 'PUT', json: { origin: 5 } }), 404);
		await expectProblem(
			await call(PUT, UNKNOWN_ID, {
				method: 'PUT',
				body: '{',
				headers: { 'content-type': 'application/json' }
			}),
			404
		);
		await expectProblem(await call(PUT, UNKNOWN_ID, { method: 'PUT', json: replacement }), 404);
	});

	it('answers 404 for a malformed id', async () => {
		await expectProblem(await call(PUT, '5', { method: 'PUT', json: replacement }), 404);
	});

	it.each([
		['form-encoded', 'application/x-www-form-urlencoded', 'origin=SFO'],
		['plain text', 'text/plain', JSON.stringify(replacement)]
	])('answers 415 to a %s body before anything else, and writes nothing', async (_, type, raw) => {
		const id = await createFlight(db, sample);
		for (const target of [id, UNKNOWN_ID, '5']) {
			const event = apiEvent(flightPath(target), {
				method: 'PUT',
				params: { id: target },
				body: raw,
				headers: { 'content-type': type }
			});
			await expectProblem(await PUT(event as unknown as Event), 415);
			expect(event.request.bodyUsed).toBe(false);
		}
		expect(await getFlight(db, id)).toEqual(savedSample(id));
	});

	it('answers 415 when the request has no Content-Type', async () => {
		const id = await createFlight(db, sample);
		await expectProblem(await call(PUT, id, { method: 'PUT' }), 415);
	});
});

describe(`DELETE ${flightsPath()}/<id>`, () => {
	it('answers 204 with no body, and deletes the flight', async () => {
		const id = await createFlight(db, sample);
		const other = await createFlight(db, { ...sample, departureDate: '2199-01-01' });
		const response = await call(DELETE, id, { method: 'DELETE' });
		expect(response.status).toBe(204);
		expect(await response.text()).toBe('');
		expect(response.headers.get('content-type')).toBeNull();
		expect(corsHeaders(response)).toEqual([]);
		expect(await getFlight(db, id)).toBeNull();
		expect(await getFlight(db, other)).not.toBeNull();
	});

	it('answers 404 as problem JSON the second time, and for an unknown id', async () => {
		const id = await createFlight(db, sample);
		await call(DELETE, id, { method: 'DELETE' });
		await expectProblem(await call(DELETE, id, { method: 'DELETE' }), 404);
		await expectProblem(await call(DELETE, UNKNOWN_ID, { method: 'DELETE' }), 404);
	});

	it('answers 404 for a malformed id, and deletes nothing', async () => {
		const id = await createFlight(db, sample);
		await expectProblem(await call(DELETE, '1', { method: 'DELETE' }), 404);
		expect(await getFlight(db, id)).not.toBeNull();
	});
});

describe(`every other method on ${flightsPath()}/<id>`, () => {
	it.each(['POST', 'PATCH', 'OPTIONS', 'QUERY'])(
		'answers %s with 405 as problem JSON, an Allow header and no CORS header',
		async (method) => {
			const id = await createFlight(db, sample);
			const response = await fallback(
				apiEvent(flightPath(id), {
					method,
					params: { id },
					headers: { origin: 'https://other.example.test', 'access-control-request-method': 'PUT' }
				}) as unknown as Parameters<typeof fallback>[0]
			);
			await expectProblem(response, 405);
			expect(response.headers.get('allow')).toBe('GET, HEAD, PUT, DELETE');
			expect(await listFlights(db)).toHaveLength(1);
		}
	);
});
