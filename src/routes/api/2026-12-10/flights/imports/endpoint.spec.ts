import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { setWorkerEnv } from '#lib/server/test-support/platform.ts';
import { importsPath } from '#lib/api.ts';
import { MAX_IMPORT_BODY_BYTES, MAX_IMPORT_FLIGHTS } from '#lib/flight-import.ts';
import { createFlight, listFlights, type FlightInput } from '#lib/server/flights.ts';
import {
	apiEvent,
	corsHeaders,
	expectProblem,
	omit,
	type ApiCall,
	type Problem
} from '#lib/server/test-support/api-request.ts';
import { startTestDb, type TestDb } from '#lib/server/test-support/miniflare-d1.ts';

// The route is imported after the platform module, which puts the adapter's platform in place.
const { POST, fallback } = await import('./+server.ts');

// Every flight is fictional: real airport codes, which the API requires, on dates far in the future
// with made-up flight numbers.
const flight = {
	departureDate: '2099-01-01',
	origin: 'ORD',
	destination: 'DEN',
	flightNumber: 9999,
	cabin: 'economy',
	fareClass: 'Y',
	priceCents: 12345,
	pqp: 678,
	pqf: true,
	flownMiles: 888
};

/** A flight that differs from `flight` in its key and in every other field. */
const other = {
	departureDate: '2099-01-02',
	origin: 'SFO',
	destination: 'IAH',
	flightNumber: 9998,
	cabin: 'first',
	fareClass: 'F',
	priceCents: 0,
	pqp: 0,
	pqf: false,
	flownMiles: null
};

const asSaved = (body: object) => ({ ...body, airline: 'UA', currency: 'USD' });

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

type Event = Parameters<typeof POST>[0];

function post(call: ApiCall) {
	return POST(apiEvent(importsPath(), { method: 'POST', ...call }) as unknown as Event);
}

/** The flights of the import's 201, without their ids. */
type SavedFlight = { id: string } & Record<string, unknown>;

/** `count` distinct flights, numbered from 1, on one date and route. */
function manyFlights(count: number) {
	return Array.from({ length: count }, (_, i) => ({ ...flight, flightNumber: i + 1 }));
}

/** A problem with the members that this endpoint adds. */
interface ImportProblem extends Problem {
	invalid?: { index: number; detail: string; errors: Record<string, string> }[];
	duplicates?: { index: number; duplicateOf?: number; savedId?: string }[];
}

const UNKNOWN_AIRPORT =
	'This code is not in the airport list, which holds US airports with scheduled service.';

describe(`POST ${importsPath()}`, () => {
	it('answers 201 with the saved flights, with their ids, in the order sent', async () => {
		const response = await post({ json: { flights: [other, flight] } });
		expect(response.status).toBe(201);
		expect(response.headers.get('content-type')).toBe('application/json');
		expect(response.headers.get('cache-control')).toBe('no-store');
		expect(corsHeaders(response)).toEqual([]);
		const { flights } = await response.json<{ flights: SavedFlight[] }>();
		expect(flights).toHaveLength(2);
		for (const saved of flights) expect(saved.id).toMatch(uuidV4);
		expect(flights[0]).toEqual({ ...asSaved(other), id: flights[0].id });
		expect(flights[1]).toEqual({ ...asSaved(flight), id: flights[1].id });
		const listed = await listFlights(db);
		expect(new Set(listed.map((f) => f.id))).toEqual(new Set(flights.map((f) => f.id)));
	});

	it('saves a missing or null cabin, fare class and price as null', async () => {
		const unknown = { cabin: null, fareClass: null, priceCents: null };
		const left = omit(omit(omit(flight, 'cabin'), 'fareClass'), 'priceCents');
		const response = await post({ json: { flights: [left, { ...other, ...unknown }] } });
		expect(response.status).toBe(201);
		const { flights } = await response.json<{ flights: SavedFlight[] }>();
		expect(
			flights.map(({ cabin, fareClass, priceCents }) => ({ cabin, fareClass, priceCents }))
		).toEqual([unknown, unknown]);
		expect(await listFlights(db)).toMatchObject([unknown, unknown]);
	});

	it('reads each flight as a POST of one flight does: codes upper-cased, read-only fields ignored', async () => {
		const response = await post({
			json: {
				flights: [
					{ ...flight, origin: ' ord ', fareClass: 'y', id: 'x', airline: 'ZZ', currency: 'EUR' }
				]
			}
		});
		expect(response.status).toBe(201);
		const { flights } = await response.json<{ flights: SavedFlight[] }>();
		expect(flights[0]).toEqual({ ...asSaved(flight), id: flights[0].id });
	});

	describe('all or nothing', () => {
		it('answers 400 listing each failing flight’s index and field errors, and saves none', async () => {
			const response = await post({
				json: {
					flights: [
						flight,
						{ ...other, origin: 'ZZZ', pqp: -1 },
						other,
						'not a flight',
						{ ...omit(other, 'departureDate'), surprise: 1 }
					]
				}
			});
			const problem = (await expectProblem(response, 400)) as ImportProblem;
			expect(problem.detail).toBe('Some flights are not valid, so none was saved.');
			expect(problem.invalid).toEqual([
				{
					index: 1,
					detail: 'The flight has fields that are not valid.',
					errors: {
						origin: UNKNOWN_AIRPORT,
						pqp: 'Enter PQP as a whole number of zero or more, such as 1250.'
					}
				},
				{ index: 3, detail: 'Send the flight as a JSON object.', errors: {} },
				{
					index: 4,
					detail: 'The flight has fields that are not valid.',
					errors: {
						departureDate: 'This field is required.',
						surprise: 'This field is not part of a flight.'
					}
				}
			]);
			expect(await listFlights(db)).toEqual([]);
		});

		it('saves none when the last of many flights fails', async () => {
			const flights = manyFlights(50);
			flights[49] = { ...flights[49], destination: 'ZZZ' };
			const problem = (await expectProblem(
				await post({ json: { flights } }),
				400
			)) as ImportProblem;
			expect(problem.invalid?.map((entry) => entry.index)).toEqual([49]);
			expect(await listFlights(db)).toEqual([]);
		});

		it('does not check for duplicates until every flight is valid', async () => {
			await createFlight(db, flight as FlightInput);
			const response = await post({ json: { flights: [flight, { ...other, origin: 'ZZZ' }] } });
			const problem = (await expectProblem(response, 400)) as ImportProblem;
			expect(problem.invalid?.map((entry) => entry.index)).toEqual([1]);
			expect(problem.duplicates).toBeUndefined();
		});
	});

	describe('duplicates', () => {
		it('refuses a flight that is already saved with a 409 naming it, and saves none', async () => {
			const savedId = await createFlight(db, flight as FlightInput);
			// Only the date, flight number and route are compared: this one differs in everything else.
			const same = { ...other, ...omit(flight, 'cabin'), cabin: 'business', priceCents: 1, pqp: 5 };
			const response = await post({ json: { flights: [other, same] } });
			const problem = (await expectProblem(response, 409)) as ImportProblem;
			expect(problem.title).toBe('Conflict');
			expect(problem.detail).toBe(
				'Some flights are already saved or repeat another flight in the import, so none was saved.'
			);
			expect(problem.duplicates).toEqual([{ index: 1, savedId }]);
			expect((await listFlights(db)).map((f) => f.id)).toEqual([savedId]);
		});

		it('refuses a flight that repeats an earlier one in the same body, naming both', async () => {
			const response = await post({
				json: {
					flights: [
						flight,
						other,
						{ ...flight, origin: 'ord', pqp: 1 },
						{ ...other, flightNumber: 1 },
						flight
					]
				}
			});
			const problem = (await expectProblem(response, 409)) as ImportProblem;
			expect(problem.duplicates).toEqual([
				{ index: 2, duplicateOf: 0 },
				{ index: 4, duplicateOf: 0 }
			]);
			expect(await listFlights(db)).toEqual([]);
		});

		it('names both causes when a flight repeats an earlier one and a saved one', async () => {
			const savedId = await createFlight(db, flight as FlightInput);
			const response = await post({ json: { flights: [flight, other, flight] } });
			const problem = (await expectProblem(response, 409)) as ImportProblem;
			expect(problem.duplicates).toEqual([
				{ index: 0, savedId },
				{ index: 2, duplicateOf: 0, savedId }
			]);
			expect(await listFlights(db)).toHaveLength(1);
		});

		it('does not take another date, flight number or route for a duplicate', async () => {
			await createFlight(db, flight as FlightInput);
			const response = await post({
				json: {
					flights: [
						{ ...flight, departureDate: '2099-01-03' },
						{ ...flight, flightNumber: 9997 },
						{ ...flight, origin: 'EWR' },
						{ ...flight, destination: 'LAX' },
						{ ...flight, origin: 'DEN', destination: 'ORD' }
					]
				}
			});
			expect(response.status).toBe(201);
			expect(await listFlights(db)).toHaveLength(6);
		});

		it('does not take a saved flight that has no flight number for a duplicate', async () => {
			await createFlight(db, { ...(flight as FlightInput), flightNumber: null });
			expect((await post({ json: { flights: [flight] } })).status).toBe(201);
		});
	});

	describe('the body', () => {
		it.each([
			['null', 'null'],
			['an array', JSON.stringify([flight])],
			['a string', '"text"']
		])('answers 400 to %s, which is not an import', async (_, raw) => {
			const problem = await expectProblem(
				await post({ body: raw, headers: { 'content-type': 'application/json' } }),
				400
			);
			expect(problem.detail).toBe('Send the import as a JSON object with a "flights" array.');
		});

		it.each<[string, unknown, Record<string, string>]>([
			['no flights', {}, { flights: 'This field is required.' }],
			['null flights', { flights: null }, { flights: 'This field is required.' }],
			[
				'flights that are not an array',
				{ flights: flight },
				{
					flights: 'Send the flights as a JSON array.'
				}
			],
			['no flight at all', { flights: [] }, { flights: 'Send at least one flight.' }],
			[
				'an unknown key',
				{ flights: [flight], dryRun: true },
				{
					dryRun: 'This field is not part of an import.'
				}
			]
		])('answers 400 to a body with %s', async (_, json, errors) => {
			const problem = await expectProblem(await post({ json }), 400);
			expect(problem.errors).toEqual(errors);
			expect(await listFlights(db)).toEqual([]);
		});

		it('answers 400 to a body that is not JSON', async () => {
			const problem = await expectProblem(
				await post({ body: '{"flights": [', headers: { 'content-type': 'application/json' } }),
				400
			);
			expect(problem.detail).toBe('The body is not valid JSON.');
		});
	});

	describe('the limits', () => {
		it('sets 1,000 flights and 1 MiB', () => {
			expect(MAX_IMPORT_FLIGHTS).toBe(1000);
			expect(MAX_IMPORT_BODY_BYTES).toBe(1024 * 1024);
		});

		it('saves the most flights an import holds, in a body far over 64 KiB', async () => {
			const body = JSON.stringify({ flights: manyFlights(MAX_IMPORT_FLIGHTS) }, null, 1);
			expect(body.length).toBeGreaterThan(64 * 1024);
			expect(body.length).toBeLessThan(MAX_IMPORT_BODY_BYTES);
			const response = await post({ body, headers: { 'content-type': 'application/json' } });
			expect(response.status).toBe(201);
			const { flights } = await response.json<{ flights: SavedFlight[] }>();
			expect(flights.map((f) => f.flightNumber)).toEqual(
				Array.from({ length: MAX_IMPORT_FLIGHTS }, (_, i) => i + 1)
			);
			expect(new Set(flights.map((f) => f.id)).size).toBe(MAX_IMPORT_FLIGHTS);
			expect(await listFlights(db)).toHaveLength(MAX_IMPORT_FLIGHTS);
		});

		it('answers 413 to one flight more than that, and saves none', async () => {
			const problem = await expectProblem(
				await post({ json: { flights: manyFlights(MAX_IMPORT_FLIGHTS + 1) } }),
				413
			);
			expect(problem.detail).toBe('An import holds at most 1000 flights.');
			expect(await listFlights(db)).toEqual([]);
		});

		it('answers 413 to a body over 1 MiB, whether it says so or not', async () => {
			const headers = { 'content-type': 'application/json' };
			const padded = JSON.stringify({ flights: [flight] }) + ' '.repeat(MAX_IMPORT_BODY_BYTES);
			const problem = await expectProblem(await post({ body: padded, headers }), 413);
			expect(problem.detail).toBe(`The body is larger than ${MAX_IMPORT_BODY_BYTES} bytes.`);
			await expectProblem(
				await post({
					body: JSON.stringify({ flights: [flight] }),
					headers: { ...headers, 'content-length': String(MAX_IMPORT_BODY_BYTES + 1) }
				}),
				413
			);
			expect(await listFlights(db)).toEqual([]);
		});

		it.each([
			['plain text', 'text/plain'],
			['form-encoded', 'application/x-www-form-urlencoded'],
			['a structured suffix', 'application/vnd.api+json']
		])('answers 415 to a %s body, without reading it', async (_, type) => {
			const event = apiEvent(importsPath(), {
				method: 'POST',
				body: 'x'.repeat(MAX_IMPORT_BODY_BYTES + 1),
				headers: { 'content-type': type }
			});
			await expectProblem(await POST(event as unknown as Event), 415);
			expect(event.request.bodyUsed).toBe(false);
		});

		it('answers 415 when the request has no Content-Type', async () => {
			await expectProblem(
				await POST(apiEvent(importsPath(), { method: 'POST' }) as unknown as Event),
				415
			);
		});
	});
});

describe(`every other method on ${importsPath()}`, () => {
	it.each(['GET', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'QUERY'])(
		'answers %s with 405 as problem JSON and an Allow header',
		async (method) => {
			const response = await fallback(
				apiEvent(importsPath(), { method }) as unknown as Parameters<typeof fallback>[0]
			);
			await expectProblem(response, 405);
			expect(response.headers.get('allow')).toBe('POST');
		}
	);
});
