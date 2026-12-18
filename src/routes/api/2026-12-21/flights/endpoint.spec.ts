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
const { GET, POST, fallback } = await import('./+server.ts');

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

/** The great-circle miles from ORD to DEN, which the API works out from the airport table (card #181). */
const ORD_DEN_MILES = 886;

const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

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

function get(call: ApiCall = {}) {
	return GET(apiEvent(flightsPath(), call) as unknown as Event);
}

function post(call: ApiCall) {
	return POST(apiEvent(flightsPath(), { method: 'POST', ...call }) as unknown as Event);
}

describe(`GET ${flightsPath()}`, () => {
	it('answers 200 with an empty JSON array when there are no flights', async () => {
		const response = await get();
		expect(response.status).toBe(200);
		expect(response.headers.get('content-type')).toBe('application/json');
		expect(await response.json()).toEqual([]);
	});

	it('answers 200 with every flight, in the list order, newest departure first', async () => {
		await createFlight(db, { ...sample, departureDate: '2199-01-01' });
		await createFlight(db, { ...sample, departureDate: '2199-03-01' });
		await createFlight(db, { ...sample, departureDate: '2199-02-01' });
		const response = await get();
		expect(response.status).toBe(200);
		const flights = await response.json<{ id: string; departureDate: string }[]>();
		expect(flights.map((f) => f.departureDate)).toEqual(['2199-03-01', '2199-02-01', '2199-01-01']);
		expect(flights.map((f) => f.id)).toEqual((await listFlights(db)).map((f) => f.id));
	});

	it('lists the flights of one date most recently saved first, which is part of the contract', async () => {
		// The uuids ascend in the order saved, so an order by uuid would list the first two of one
		// second oldest first.
		const [savedFirst, savedSecond, savedThird] = ['1', '2', '3'].map(
			(n) => `00000000-0000-4000-8000-00000000000${n}`
		);
		for (const [i, id] of [savedFirst, savedSecond, savedThird].entries()) {
			const created = await createFlight(db, { ...sample, flightNumber: i + 1 });
			await db.prepare('UPDATE flights SET uuid = ? WHERE uuid = ?').bind(id, created).run();
		}
		// The first two saved in one second, and the third a second later.
		await db
			.prepare('UPDATE flights SET created_at = ? WHERE uuid IN (?, ?)')
			.bind('2199-01-01 00:00:01', savedFirst, savedSecond)
			.run();
		await db
			.prepare('UPDATE flights SET created_at = ? WHERE uuid = ?')
			.bind('2199-01-01 00:00:02', savedThird)
			.run();
		const flights = await (await get()).json<{ id: string }[]>();
		expect(flights.map((f) => f.id)).toEqual([savedThird, savedSecond, savedFirst]);
	});

	it('sends each flight with exactly the contract fields, as JSON types', async () => {
		const id = await createFlight(db, { ...sample, flownMiles: null });
		const flights = await (await get()).json<unknown[]>();
		expect(flights).toEqual([
			{
				id,
				departureDate: '2199-11-30',
				origin: 'ORD',
				destination: 'DEN',
				airline: 'UA',
				flightNumber: 4321,
				cabin: 'premium_economy',
				fareClass: 'Q',
				priceCents: 12345,
				currency: 'USD',
				pqp: 678,
				pqf: true,
				flownMiles: ORD_DEN_MILES,
				estimatedPriceCents: null,
				ticketId: null
			}
		]);
		expect(Object.keys(flights[0] as object)).toEqual([
			'id',
			'departureDate',
			'origin',
			'destination',
			'airline',
			'flightNumber',
			'cabin',
			'fareClass',
			'priceCents',
			'currency',
			'pqp',
			'pqf',
			'flownMiles',
			'estimatedPriceCents',
			'ticketId'
		]);
	});

	it('sends an estimate for a flight with no price, and none at zero PQP or with a price (card #181)', async () => {
		const estimated = await createFlight(db, { ...sample, flightNumber: 1, priceCents: null });
		const typedZero = await createFlight(db, { ...sample, flightNumber: 2, priceCents: 0 });
		const nothing = await createFlight(db, {
			...sample,
			flightNumber: 3,
			priceCents: null,
			pqp: 0
		});
		const priced = await createFlight(db, { ...sample, flightNumber: 4 });
		const byId = new Map(
			(await (await get()).json<{ id: string }[]>()).map((flight) => [flight.id, flight])
		);
		expect(byId.get(estimated)).toMatchObject({ priceCents: null, estimatedPriceCents: 67800 });
		// A typed price of zero counts as no price, so it is estimated as well.
		expect(byId.get(typedZero)).toMatchObject({ priceCents: null, estimatedPriceCents: 67800 });
		expect(byId.get(nothing)).toMatchObject({ priceCents: null, estimatedPriceCents: null });
		expect(byId.get(priced)).toMatchObject({ priceCents: 12345, estimatedPriceCents: null });
	});

	it('gives a flight whose airport has no coordinates no flown miles, never zero', async () => {
		const id = await createFlight(db, sample);
		// A code that is not in the airport table can only be saved past the API, as before v0.03.
		await db.prepare("UPDATE flights SET origin = 'ZZA' WHERE uuid = ?").bind(id).run();
		const [flight] = await (await get()).json<{ flownMiles: unknown }[]>();
		expect(flight.flownMiles).toBeNull();
	});

	it('sends no CORS header, and says no-store', async () => {
		const response = await get({ headers: { origin: 'https://other.example.test' } });
		expect(corsHeaders(response)).toEqual([]);
		expect(response.headers.get('cache-control')).toBe('no-store');
	});
});

describe(`POST ${flightsPath()}`, () => {
	const body = {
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

	it('answers 201 with a Location path and the flight', async () => {
		const response = await post({ json: body });
		expect(response.status).toBe(201);
		expect(response.headers.get('content-type')).toBe('application/json');
		const flight = await response.json<{ id: string }>();
		expect(flight.id).toMatch(uuidV4);
		expect(response.headers.get('location')).toBe(flightPath(flight.id));
		expect(flight).toEqual({
			...body,
			id: flight.id,
			airline: 'UA',
			currency: 'USD',
			flownMiles: ORD_DEN_MILES,
			estimatedPriceCents: null,
			ticketId: null
		});
		expect(corsHeaders(response)).toEqual([]);
	});

	it('stores the flight, so a later GET returns it', async () => {
		const created = await (await post({ json: body })).json<{ id: string }>();
		expect(await getFlight(db, created.id)).toEqual({
			...body,
			id: created.id,
			airline: 'UA',
			currency: 'USD',
			// The body's miles are ignored, and the column is never written.
			flownMiles: null,
			ticketId: null,
			price: { cents: body.priceCents, source: 'typed' }
		});
		const listed = await (await get()).json<{ id: string }[]>();
		expect(listed.map((f) => f.id)).toEqual([created.id]);
	});

	it('saves a Premium Plus flight as premium_plus, and refuses the cabin by its name (card #168)', async () => {
		const response = await post({ json: { ...body, cabin: 'premium_plus' } });
		expect(response.status).toBe(201);
		const created = await response.json<{ id: string; cabin: string }>();
		expect(created.cabin).toBe('premium_plus');
		expect(await getFlight(db, created.id)).toMatchObject({ cabin: 'premium_plus' });
		const listed = await (await get()).json<{ cabin: string }[]>();
		expect(listed.map((flight) => flight.cabin)).toEqual(['premium_plus']);
		for (const cabin of ['Premium Plus', 'premium plus', 'PREMIUM_PLUS']) {
			const problem = await expectProblem(await post({ json: { ...body, cabin } }), 400);
			expect(problem.errors).toEqual({ cabin: 'Choose a cabin.' });
		}
		expect(await listFlights(db)).toHaveLength(1);
	});

	it('ignores flown miles, an estimate and a ticket in the body, and answers its own (card #181)', async () => {
		const ticketId = '00000000-0000-4000-8000-000000000000';
		for (const json of [
			omit(body, 'flownMiles'),
			{ ...body, flownMiles: null },
			{ ...body, flownMiles: '910', estimatedPriceCents: 5, ticketId },
			{ ...body, priceCents: null, estimatedPriceCents: 1, ticketId: 'x' }
		]) {
			const response = await post({ json });
			expect(response.status).toBe(201);
			const flight = await response.json<{ flownMiles: unknown; ticketId: unknown }>();
			expect(flight.flownMiles).toBe(ORD_DEN_MILES);
			expect(flight.ticketId).toBeNull();
		}
		expect((await listFlights(db)).map((flight) => flight.flownMiles)).toEqual([
			null,
			null,
			null,
			null
		]);
	});

	it('accepts a charset parameter and any case in the media type', async () => {
		for (const type of [
			'application/json; charset=utf-8',
			'Application/JSON',
			' application/json '
		]) {
			const response = await post({ json: body, headers: { 'content-type': type } });
			expect(response.status, type).toBe(201);
		}
	});

	it('ignores id, airline and currency in the body, and writes its own', async () => {
		const response = await post({
			json: {
				...body,
				id: '00000000-0000-4000-8000-000000000000',
				airline: 'ZZ',
				currency: 'EUR'
			}
		});
		expect(response.status).toBe(201);
		const flight = await response.json<{ id: string; airline: string; currency: string }>();
		expect(flight.id).toMatch(uuidV4);
		expect(flight.id).not.toBe('00000000-0000-4000-8000-000000000000');
		expect(flight.airline).toBe('UA');
		expect(flight.currency).toBe('USD');
	});

	it('ignores read-only fields of any type, even invalid ones', async () => {
		const response = await post({ json: { ...body, id: 5, airline: null, currency: { a: 1 } } });
		expect(response.status).toBe(201);
	});

	it('answers 400 with a message per field, as problem JSON, and writes nothing', async () => {
		const response = await post({
			json: { ...body, departureDate: '2199-02-30', origin: 'zz', pqp: -1 }
		});
		const problem = await expectProblem(response, 400);
		expect(problem.errors).toEqual({
			departureDate: 'Enter a real date as YYYY-MM-DD, such as 2199-11-30.',
			origin: 'Enter a three-letter airport code, such as ORD.',
			pqp: 'Enter PQP as a whole number of zero or more, such as 1250.'
		});
		expect(await listFlights(db)).toEqual([]);
	});

	it('stores a missing or null cabin, fareClass and priceCents as null, and returns null', async () => {
		const unknown = { cabin: null, fareClass: null, priceCents: null };
		const left = omit(omit(omit(body, 'cabin'), 'fareClass'), 'priceCents');
		for (const json of [left, { ...body, ...unknown }]) {
			const response = await post({ json });
			expect(response.status).toBe(201);
			const flight = await response.json<{ id: string }>();
			expect(flight).toEqual({
				...body,
				...unknown,
				id: flight.id,
				airline: 'UA',
				currency: 'USD',
				flownMiles: ORD_DEN_MILES,
				estimatedPriceCents: 67800,
				ticketId: null
			});
			expect(await getFlight(db, flight.id)).toMatchObject(unknown);
		}
		expect(await listFlights(db)).toHaveLength(2);
	});

	it('keeps the rules for a cabin, fareClass and priceCents that is not null', async () => {
		const problem = await expectProblem(
			await post({ json: { ...body, cabin: '', fareClass: '', priceCents: -1 } }),
			400
		);
		expect(problem.errors).toEqual({
			cabin: 'Choose a cabin.',
			fareClass: 'Enter a one-letter fare class, such as Y.',
			priceCents: 'Enter a price of zero or more.'
		});
		expect(await listFlights(db)).toEqual([]);
	});

	it('refuses an airport code that is not in the airport table, and writes nothing', async () => {
		const problem = await expectProblem(
			await post({ json: { ...body, origin: 'ZZZ', destination: 'zzz' } }),
			400
		);
		const message =
			'This code is not in the airport list, which holds airports with scheduled service.';
		expect(problem.errors).toEqual({ origin: message, destination: message });
		expect(await listFlights(db)).toEqual([]);
	});

	it('upper-cases a known code sent in lower case', async () => {
		const response = await post({ json: { ...body, origin: ' sfo ', destination: 'iah' } });
		expect(await response.json()).toMatchObject({ origin: 'SFO', destination: 'IAH' });
	});

	it('answers 400 for a missing required field, and for a null one', async () => {
		const missing = await expectProblem(await post({ json: omit(body, 'pqp') }), 400);
		expect(Object.keys(missing.errors ?? {})).toEqual(['pqp']);
		const nulled = await expectProblem(await post({ json: { ...body, flightNumber: null } }), 400);
		expect(Object.keys(nulled.errors ?? {})).toEqual(['flightNumber']);
		expect(await listFlights(db)).toEqual([]);
	});

	it('refuses an unknown field with 400, keyed by its name', async () => {
		const problem = await expectProblem(
			await post({ json: { ...body, favouriteColour: 'blue' } }),
			400
		);
		expect(problem.errors).toEqual({ favouriteColour: 'This field is not part of a flight.' });
		expect(await listFlights(db)).toEqual([]);
	});

	it('answers 400 for a body that is not valid JSON, or not an object', async () => {
		const headers = { 'content-type': 'application/json' };
		for (const raw of ['', '{', 'not json']) {
			const problem = await expectProblem(await post({ body: raw, headers }), 400);
			expect(problem.errors, raw).toBeUndefined();
		}
		for (const raw of ['null', '[]', '"text"', '5']) {
			const problem = await expectProblem(await post({ body: raw, headers }), 400);
			expect(problem.errors, raw).toEqual({});
		}
		expect(await listFlights(db)).toEqual([]);
	});

	it('answers 413 to a body over 64 KiB as problem JSON, and writes nothing', async () => {
		const headers = { 'content-type': 'application/json' };
		const padded = JSON.stringify({ ...body }) + ' '.repeat(64 * 1024);
		await expectProblem(await post({ body: padded, headers }), 413);
		await expectProblem(
			await post({
				body: JSON.stringify(body),
				headers: { ...headers, 'content-length': '70000' }
			}),
			413
		);
		// Thousands of unknown keys make a large body, which is refused before it is parsed.
		const many = JSON.stringify(
			Object.fromEntries(Array.from({ length: 20000 }, (_, i) => [`k${i}`, 1]))
		);
		await expectProblem(await post({ body: many, headers }), 413);
		expect(await listFlights(db)).toEqual([]);
	});

	it('answers 415 before 413 for a large body of the wrong type', async () => {
		await expectProblem(
			await post({ body: 'x'.repeat(70000), headers: { 'content-type': 'text/plain' } }),
			415
		);
	});

	it.each([
		['form-encoded', 'application/x-www-form-urlencoded', 'origin=ORD'],
		['multipart', 'multipart/form-data; boundary=x', '--x--'],
		['plain text', 'text/plain', JSON.stringify(body)],
		['a lookalike type', 'application/jsonp', JSON.stringify(body)],
		['a structured suffix', 'application/vnd.api+json', JSON.stringify(body)]
	])('answers 415 to a %s body, without reading it or writing', async (_, type, raw) => {
		const event = apiEvent(flightsPath(), {
			method: 'POST',
			body: raw,
			headers: { 'content-type': type }
		});
		const response = await POST(event as unknown as Event);
		await expectProblem(response, 415);
		expect(event.request.bodyUsed).toBe(false);
		expect(await listFlights(db)).toEqual([]);
	});

	it('answers 415 when the request has no Content-Type', async () => {
		const response = await POST(apiEvent(flightsPath(), { method: 'POST' }) as unknown as Event);
		await expectProblem(response, 415);
	});
});

describe(`every other method on ${flightsPath()}`, () => {
	it.each(['PUT', 'PATCH', 'DELETE', 'OPTIONS', 'QUERY'])(
		'answers %s with 405 as problem JSON, an Allow header and no CORS header',
		async (method) => {
			const response = await fallback(
				apiEvent(flightsPath(), {
					method,
					headers: { origin: 'https://other.example.test', 'access-control-request-method': 'POST' }
				}) as unknown as Parameters<typeof fallback>[0]
			);
			await expectProblem(response, 405);
			expect(response.headers.get('allow')).toBe('GET, HEAD, POST');
		}
	);
});

describe('the rules, shared with the form', () => {
	it('refuses with the form’s own message for the same rule', async () => {
		const problem = await expectProblem(
			await post({
				json: {
					departureDate: '2199-11-30',
					origin: 'ORD',
					destination: 'ord',
					flightNumber: 10000,
					cabin: 'steerage',
					fareClass: 'QQ',
					priceCents: 12.5,
					pqp: 1,
					pqf: false
				}
			}),
			400
		);
		expect(problem.errors).toEqual({
			destination: 'The destination is the same as the origin.',
			flightNumber:
				'Enter the flight number as a whole number from 1 to 9999, with no leading zero.',
			cabin: 'Choose a cabin.',
			fareClass: 'Enter a one-letter fare class, such as Y.',
			priceCents: 'Enter the price as a whole number of cents, such as 12345.'
		});
	});
});
