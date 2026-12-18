import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { setWorkerEnv } from '#lib/server/test-support/platform.ts';
import { importsPath } from '#lib/api.ts';
import {
	IMPORT_MESSAGES,
	MAX_IMPORT_BODY_BYTES,
	MAX_IMPORT_ITEMS,
	MAX_SAVED_COPIES
} from '#lib/flight-import.ts';
import {
	createFlight,
	deleteFlight,
	getFlight,
	listFlights,
	updateFlight,
	type FlightInput
} from '#lib/server/flights.ts';
import { flightJson } from '#lib/server/flight-api.ts';
import { flownMilesOf } from '#lib/flown-miles.ts';
import { createTicket } from '#lib/server/tickets.ts';
import { JSON_MESSAGES } from '#lib/flight-json.ts';
import { MESSAGES } from '#lib/flight-rules.ts';
import { createPqpActivity, listPqpActivity } from '#lib/server/pqp-activity.ts';
import { PQP_ACTIVITY_MESSAGES } from '#lib/pqp-activity-rules.ts';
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

/**
 * A flight of the body as the API answers it once saved, on no ticket: its miles worked out from its
 * airports, a price of zero as no price, and an estimate for no price and PQP above zero (card #181).
 */
const asSaved = <
	T extends { origin: string; destination: string; priceCents: number | null; pqp: number }
>(
	body: T
) => {
	const priceCents = body.priceCents !== null && body.priceCents > 0 ? body.priceCents : null;
	return {
		...body,
		airline: 'UA',
		currency: 'USD',
		priceCents,
		flownMiles: flownMilesOf(body),
		estimatedPriceCents: priceCents === null && body.pqp > 0 ? body.pqp * 100 : null,
		ticketId: null
	};
};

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
	invalidActivity?: { index: number; detail: string; errors: Record<string, string> }[];
	duplicates?: { index: number; duplicateOf?: number; savedId?: string }[];
	activityDuplicates?: { index: number; duplicateOf?: number; savedId?: string }[];
	invalidUpdates?: { index: number; detail: string; errors: Record<string, string> }[];
	updateConflicts?: { index: number; id: string }[];
}

/** A UUIDv4 in upper case, which no id the app writes is. */
const UPPER_ID = '3F2B8C1E-9D4A-4E7B-8A6C-0B1D2E3F4A5B';

// Every activity row is fictional: made-up descriptions on dates far in the future, and a partner
// flight of the fake carrier ZZ.
const purchase = {
	activityDate: '2099-01-03',
	description: 'Fictional seat purchase',
	pqp: 60.5,
	pqf: 0
};
const partner = {
	activityDate: '2099-01-04',
	description: 'ZZ 9990 NRT - CDG',
	pqp: 250,
	pqf: 1
};

/** The activity rows of the import's 201. */
type SavedActivity = { id: string } & Record<string, unknown>;

/** The saved activity rows, as their fields without ids, newest first. */
async function activityFields() {
	return (await listPqpActivity(db)).map((row) => omit(row, 'id'));
}

const UNKNOWN_AIRPORT =
	'This code is not in the airport list, which holds airports with scheduled service.';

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

	it('takes and saves a cabin by its stored value, never by the name a page shows (card #167)', async () => {
		const flights = [
			{ ...flight, cabin: 'premium_economy' },
			{ ...other, cabin: 'business' }
		];
		const response = await post({ json: { flights } });
		expect(response.status).toBe(201);
		expect(await response.json()).toMatchObject({ flights: flights.map(asSaved) });
		const stored = await db
			.prepare('SELECT cabin FROM flights ORDER BY departure_date')
			.all<{ cabin: string }>();
		expect(stored.results).toEqual([{ cabin: 'premium_economy' }, { cabin: 'business' }]);

		await testDb?.reset();
		const named = flights.map((each, n) => ({ ...each, cabin: ['Economy Plus', 'Polaris'][n] }));
		const problem = (await expectProblem(
			await post({ json: { flights: named } }),
			400
		)) as ImportProblem;
		expect(problem.invalid?.map((item) => Object.keys(item.errors))).toEqual([
			['cabin'],
			['cabin']
		]);
		expect(await listFlights(db)).toEqual([]);
	});

	it('takes and saves a Premium Plus flight as premium_plus, and refuses it by its name (card #168)', async () => {
		const flights = [
			{ ...flight, cabin: 'premium_plus' },
			{ ...other, cabin: 'premium_economy' }
		];
		const response = await post({ json: { flights } });
		expect(response.status).toBe(201);
		expect(await response.json()).toMatchObject({ flights: flights.map(asSaved) });
		const stored = await db
			.prepare('SELECT cabin FROM flights ORDER BY departure_date')
			.all<{ cabin: string }>();
		expect(stored.results).toEqual([{ cabin: 'premium_plus' }, { cabin: 'premium_economy' }]);

		await testDb?.reset();
		const named = [{ ...flight, cabin: 'Premium Plus' }];
		const problem = (await expectProblem(
			await post({ json: { flights: named } }),
			400
		)) as ImportProblem;
		expect(problem.invalid?.map((item) => Object.keys(item.errors))).toEqual([['cabin']]);
		expect(await listFlights(db)).toEqual([]);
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

	describe('PQP activity', () => {
		it('saves flights and activity together, answering each list with ids in the order sent', async () => {
			const response = await post({ json: { flights: [flight], activity: [purchase, partner] } });
			expect(response.status).toBe(201);
			const body = await response.json<{ flights: SavedFlight[]; activity: SavedActivity[] }>();
			expect(body.flights).toEqual([{ ...asSaved(flight), id: body.flights[0].id }]);
			expect(body.activity).toHaveLength(2);
			for (const row of body.activity) expect(row.id).toMatch(uuidV4);
			expect(body.activity[0]).toEqual({
				...purchase,
				annualRecurring: false,
				id: body.activity[0].id
			});
			expect(body.activity[1]).toEqual({
				...partner,
				annualRecurring: false,
				id: body.activity[1].id
			});
			expect(await listFlights(db)).toHaveLength(1);
			expect(await activityFields()).toEqual([
				{
					activityDate: '2099-01-04',
					description: 'ZZ 9990 NRT - CDG',
					pqpTenths: 2500,
					pqf: true,
					annualRecurring: false
				},
				{
					activityDate: '2099-01-03',
					description: 'Fictional seat purchase',
					pqpTenths: 605,
					pqf: false,
					annualRecurring: false
				}
			]);
		});

		it('saves activity alone, with an empty flights array', async () => {
			const response = await post({ json: { flights: [], activity: [purchase] } });
			expect(response.status).toBe(201);
			const body = await response.json<{ flights: SavedFlight[]; activity: SavedActivity[] }>();
			expect(body.flights).toEqual([]);
			expect(body.activity).toMatchObject([purchase]);
			expect(await listPqpActivity(db)).toHaveLength(1);
		});

		it('answers an empty activity list for a body of flights alone, as before activity existed', async () => {
			for (const activity of [undefined, null]) {
				await testDb?.reset();
				const response = await post({ json: { flights: [flight], activity } });
				expect(response.status).toBe(201);
				const body = await response.json<{ activity: SavedActivity[] }>();
				expect(body.activity).toEqual([]);
			}
		});

		it('reads each row as a POST of one row does: trimmed, id ignored, pqf missing as 0', async () => {
			const response = await post({
				json: {
					flights: [],
					activity: [
						{ ...omit(purchase, 'pqf'), description: '  Fictional seat purchase ', id: 'x' }
					]
				}
			});
			expect(response.status).toBe(201);
			expect(await activityFields()).toEqual([
				{
					activityDate: '2099-01-03',
					description: 'Fictional seat purchase',
					pqpTenths: 605,
					pqf: false,
					annualRecurring: false
				}
			]);
		});

		it('answers 400 listing invalid activity by index beside invalid flights, and saves none', async () => {
			const response = await post({
				json: {
					flights: [flight, { ...other, origin: 'ZZZ' }],
					activity: [purchase, { ...partner, pqp: 0 }, 'not a row', { ...purchase, pqf: true }]
				}
			});
			const problem = (await expectProblem(response, 400)) as ImportProblem;
			expect(problem.detail).toBe(
				'Some flights, PQP activity rows or updates are not valid, so nothing was saved.'
			);
			expect(problem.invalid?.map((entry) => entry.index)).toEqual([1]);
			expect(problem.invalidActivity).toEqual([
				{
					index: 1,
					detail: 'The PQP activity has fields that are not valid.',
					errors: { pqp: PQP_ACTIVITY_MESSAGES.pqpZero }
				},
				{ index: 2, detail: 'Send the PQP activity as a JSON object.', errors: {} },
				{
					index: 3,
					detail: 'The PQP activity has fields that are not valid.',
					errors: { pqf: PQP_ACTIVITY_MESSAGES.pqf }
				}
			]);
			expect(await listFlights(db)).toEqual([]);
			expect(await listPqpActivity(db)).toEqual([]);
		});

		it('saves no flight when only activity is invalid', async () => {
			const response = await post({
				json: { flights: [flight], activity: [{ ...purchase, description: ' ' }] }
			});
			const problem = (await expectProblem(response, 400)) as ImportProblem;
			expect(problem.invalid).toEqual([]);
			expect(problem.invalidActivity?.map((entry) => entry.index)).toEqual([0]);
			expect(await listFlights(db)).toEqual([]);
		});

		it('refuses a row already saved with a 409 naming it, and saves no flight or row', async () => {
			const savedId = await createPqpActivity(db, {
				activityDate: '2099-01-03',
				description: 'Fictional seat purchase',
				pqpTenths: 605,
				// The PQF and the annual recurring mark are not compared.
				pqf: true,
				annualRecurring: true
			});
			const response = await post({ json: { flights: [flight], activity: [partner, purchase] } });
			const problem = (await expectProblem(response, 409)) as ImportProblem;
			expect(problem.detail).toBe(
				'Some flights or PQP activity rows are already saved or repeat another in the import, so nothing was saved.'
			);
			expect(problem.duplicates).toEqual([]);
			expect(problem.activityDuplicates).toEqual([{ index: 1, savedId }]);
			expect(await listFlights(db)).toEqual([]);
			expect((await listPqpActivity(db)).map((row) => row.id)).toEqual([savedId]);
		});

		it('saves a row as annual recurring only when the body says so', async () => {
			const response = await post({
				json: {
					flights: [],
					activity: [
						{ ...purchase, annualRecurring: true },
						{ ...purchase, annualRecurring: false },
						{ ...purchase, annualRecurring: null },
						purchase
					]
				}
			});
			expect(response.status).toBe(201);
			const { activity } = await response.json<{ activity: Record<string, unknown>[] }>();
			expect(activity.map((row) => row.annualRecurring)).toEqual([true, false, false, false]);
			// The list is newest first, the reverse of the order sent.
			const saved = await listPqpActivity(db);
			expect(saved.map((row) => row.annualRecurring)).toEqual([false, false, false, true]);
		});

		it('refuses a mark of another type, naming the field, and saves nothing', async () => {
			const response = await post({
				json: { flights: [flight], activity: [purchase, { ...purchase, annualRecurring: 1 }] }
			});
			const problem = (await expectProblem(response, 400)) as ImportProblem;
			expect(problem.invalidActivity).toEqual([
				{
					index: 1,
					detail: 'The PQP activity has fields that are not valid.',
					errors: { annualRecurring: PQP_ACTIVITY_MESSAGES.annualRecurring }
				}
			]);
			expect(await listFlights(db)).toEqual([]);
			expect(await listPqpActivity(db)).toEqual([]);
		});

		it('never changes the mark of a saved row, whether it refuses a copy of it or saves another', async () => {
			const marked = {
				activityDate: purchase.activityDate,
				description: purchase.description,
				pqpTenths: 605,
				pqf: false,
				annualRecurring: true
			};
			const id = await createPqpActivity(db, marked);
			const refusedCopy = await post({
				json: { flights: [], activity: [{ ...purchase, annualRecurring: false }] }
			});
			await expectProblem(refusedCopy, 409);
			expect(await listPqpActivity(db)).toEqual([{ ...marked, id }]);

			const added = await post({
				json: { flights: [], activity: [{ ...purchase, savedCopies: 1 }] }
			});
			expect(added.status).toBe(201);
			const saved = await listPqpActivity(db);
			expect(saved.find((row) => row.id === id)).toEqual({ ...marked, id });
			expect(saved.filter((row) => row.id !== id)).toMatchObject([{ annualRecurring: false }]);
		});

		it('does not take a row that repeats an earlier one of the body for a duplicate', async () => {
			const savedFlight = await createFlight(db, flight as FlightInput);
			const response = await post({
				json: {
					flights: [flight],
					activity: [purchase, partner, { ...purchase, pqf: 1 }, { ...purchase, pqp: 60.4 }]
				}
			});
			const problem = (await expectProblem(response, 409)) as ImportProblem;
			expect(problem.duplicates).toEqual([{ index: 0, savedId: savedFlight }]);
			expect(problem.activityDuplicates).toEqual([]);
			expect(await listPqpActivity(db)).toEqual([]);
		});

		it('does not take another date, description or PQP for a duplicate', async () => {
			await createPqpActivity(db, {
				activityDate: '2099-01-03',
				description: 'Fictional seat purchase',
				pqpTenths: 605,
				pqf: false,
				annualRecurring: false
			});
			const response = await post({
				json: {
					flights: [],
					activity: [
						{ ...purchase, activityDate: '2099-01-05' },
						{ ...purchase, description: 'Fictional seat purchase.' },
						{ ...purchase, description: 'fictional seat purchase' },
						{ ...purchase, pqp: -60.5 }
					]
				}
			});
			expect(response.status).toBe(201);
			expect(await listPqpActivity(db)).toHaveLength(5);
		});

		it('answers 409 and saves nothing when a row is saved between the check and the write', async () => {
			// Another request saves a row of the import just before the endpoint's batch runs: the
			// guarded insert fails, the batch, flights included, is rolled back, and the endpoint
			// looks again and answers 409 naming the row.
			const input = {
				activityDate: purchase.activityDate,
				description: purchase.description,
				pqpTenths: 605,
				pqf: false,
				annualRecurring: false
			};
			let savedId: string | undefined;
			const racing = new Proxy(db, {
				get(target, property) {
					if (property === 'batch') {
						return async (statements: D1PreparedStatement[]) => {
							savedId ??= await createPqpActivity(target, input);
							return target.batch(statements);
						};
					}
					const value: unknown = Reflect.get(target, property);
					return typeof value === 'function' ? (value as () => unknown).bind(target) : value;
				}
			});
			setWorkerEnv({ DB: racing });
			try {
				const response = await post({ json: { flights: [flight], activity: [partner, purchase] } });
				const problem = (await expectProblem(response, 409)) as ImportProblem;
				expect(problem.duplicates).toEqual([]);
				expect(problem.activityDuplicates).toEqual([{ index: 1, savedId }]);
			} finally {
				setWorkerEnv({ DB: db });
			}
			expect(savedId).toBeDefined();
			expect(await listFlights(db)).toEqual([]);
			expect((await listPqpActivity(db)).map((row) => row.id)).toEqual([savedId]);
		});
	});

	describe('copies of one activity row (card #64)', () => {
		const input = {
			activityDate: purchase.activityDate,
			description: purchase.description,
			pqpTenths: 605,
			pqf: false,
			annualRecurring: false
		};

		/** Saves `count` copies of `purchase` one at a time, and returns their ids, oldest first. */
		async function saveCopies(count: number): Promise<string[]> {
			const ids: string[] = [];
			for (let i = 0; i < count; i++) ids.push(await createPqpActivity(db, input));
			return ids;
		}

		/** `k` copies of `purchase`, each saying that the caller saw `savedCopies` saved. */
		const copies = (k: number, savedCopies?: number) =>
			Array.from({ length: k }, () =>
				savedCopies === undefined ? purchase : { ...purchase, savedCopies }
			);

		/** The number of saved copies of `purchase`. */
		async function savedCount(): Promise<number> {
			return (await listPqpActivity(db)).filter((row) => row.description === purchase.description)
				.length;
		}

		it('saves every copy in the body, n > m with m = 0 and n = 2', async () => {
			const response = await post({ json: { flights: [flight], activity: copies(2, 0) } });
			expect(response.status).toBe(201);
			const body = await response.json<{ activity: SavedActivity[] }>();
			expect(body.activity).toMatchObject([purchase, purchase]);
			expect(body.activity[0].id).not.toBe(body.activity[1].id);
			expect(await savedCount()).toBe(2);
		});

		it('saves every copy in a body without savedCopies, which is read as 0', async () => {
			for (const savedCopies of [undefined, null]) {
				await testDb?.reset();
				const activity = [{ ...purchase, savedCopies }, purchase];
				expect((await post({ json: { flights: [], activity } })).status).toBe(201);
				expect(await savedCount()).toBe(2);
			}
		});

		it('saves the copies the caller counted as new, n > m with m = 1 and n = 2', async () => {
			await saveCopies(1);
			const response = await post({ json: { flights: [], activity: copies(1, 1) } });
			expect(response.status).toBe(201);
			expect(await savedCount()).toBe(2);
		});

		it('saves nothing more when n = m: the copy a stale caller sends names the saved row', async () => {
			// n = m = 2: the page sends no copy. A caller that still sends one, from a count of 1, is
			// refused, naming the second saved row.
			const ids = await saveCopies(2);
			const problem = (await expectProblem(
				await post({ json: { flights: [flight], activity: copies(1, 1) } }),
				409
			)) as ImportProblem;
			expect(problem.activityDuplicates).toEqual([{ index: 0, savedId: ids[1] }]);
			expect(await listFlights(db)).toEqual([]);
			expect(await savedCount()).toBe(2);
		});

		it('refuses copies the caller did not count, n < m, naming the saved rows in order', async () => {
			const ids = await saveCopies(3);
			const problem = (await expectProblem(
				await post({ json: { flights: [], activity: [partner, ...copies(2, 0)] } }),
				409
			)) as ImportProblem;
			expect(problem.activityDuplicates).toEqual([
				{ index: 1, savedId: ids[0] },
				{ index: 2, savedId: ids[1] }
			]);
			expect(await savedCount()).toBe(3);
			expect(await listPqpActivity(db)).toHaveLength(3);
		});

		it('names only the copies that are saved when some of them are', async () => {
			const ids = await saveCopies(2);
			const problem = (await expectProblem(
				await post({ json: { flights: [], activity: copies(2, 1) } }),
				409
			)) as ImportProblem;
			expect(problem.activityDuplicates).toEqual([{ index: 0, savedId: ids[1] }]);
			expect(await savedCount()).toBe(2);
		});

		it.each<[string, unknown]>([
			['a negative number', -1],
			['a fraction', 1.5],
			['a string', '1'],
			['a boolean', true],
			['a number over the limit', MAX_SAVED_COPIES + 1]
		])('answers 400 to savedCopies that is %s, and saves nothing', async (_, savedCopies) => {
			const response = await post({
				json: { flights: [flight], activity: [partner, { ...purchase, savedCopies }] }
			});
			const problem = (await expectProblem(response, 400)) as ImportProblem;
			expect(problem.invalid).toEqual([]);
			expect(problem.invalidActivity).toEqual([
				{
					index: 1,
					detail: 'The PQP activity has fields that are not valid.',
					errors: { savedCopies: IMPORT_MESSAGES.savedCopies }
				}
			]);
			expect(await listFlights(db)).toEqual([]);
			expect(await listPqpActivity(db)).toEqual([]);
		});

		it('answers 400 when copies of one key carry different savedCopies', async () => {
			const response = await post({
				json: {
					flights: [],
					activity: [{ ...purchase, savedCopies: 1 }, partner, { ...purchase, savedCopies: 0 }]
				}
			});
			const problem = (await expectProblem(response, 400)) as ImportProblem;
			expect(problem.invalidActivity).toEqual([
				{
					index: 2,
					detail: 'The PQP activity has fields that are not valid.',
					errors: { savedCopies: IMPORT_MESSAGES.savedCopiesDiffer(0) }
				}
			]);
			expect(await listPqpActivity(db)).toEqual([]);
		});

		it('reports savedCopies beside the row’s own field errors', async () => {
			const response = await post({
				json: { flights: [], activity: [{ ...purchase, pqp: 0, savedCopies: -1 }] }
			});
			const problem = (await expectProblem(response, 400)) as ImportProblem;
			expect(problem.invalidActivity?.[0].errors).toEqual({
				pqp: PQP_ACTIVITY_MESSAGES.pqpZero,
				savedCopies: IMPORT_MESSAGES.savedCopies
			});
		});

		it.each<[string, number, number]>([
			['m = 0 and n = 2', 0, 2],
			['m = 1 and n = 3', 1, 3]
		])('saves no more than n when two imports of one file race, %s', async (_, m, n) => {
			// Both imports were previewed when m copies were saved, and send the other n - m, and
			// nothing else, so that only the guard of the copies can refuse one. The second runs
			// whole between the first's check and its batch: the first's guard sees the second's
			// rows, and its batch is rolled back.
			const saved = await saveCopies(m);
			const json = { flights: [], activity: copies(n - m, m) };
			let competing: Response | undefined;
			const racing = new Proxy(db, {
				get(target, property) {
					if (property === 'batch') {
						return async (statements: D1PreparedStatement[]) => {
							if (competing === undefined) {
								setWorkerEnv({ DB: target });
								competing = await post({ json });
								setWorkerEnv({ DB: racing });
							}
							return target.batch(statements);
						};
					}
					const value: unknown = Reflect.get(target, property);
					return typeof value === 'function' ? (value as () => unknown).bind(target) : value;
				}
			});
			setWorkerEnv({ DB: racing });
			let response: Response;
			try {
				response = await post({ json });
			} finally {
				setWorkerEnv({ DB: db });
			}
			expect(competing?.status).toBe(201);
			const problem = (await expectProblem(response, 409)) as ImportProblem;
			// The list is newest first, so reversed it is oldest first.
			const ids = (await listPqpActivity(db))
				.filter((row) => row.description === purchase.description)
				.map((row) => row.id)
				.reverse();
			expect(ids).toHaveLength(n);
			expect(ids.slice(0, m)).toEqual(saved);
			// Each copy the first sent is now a saved row, which the 409 names.
			expect(problem.duplicates).toEqual([]);
			expect(problem.activityDuplicates).toEqual(
				ids.slice(m).map((savedId, index) => ({ index, savedId }))
			);
			expect(await savedCount()).toBe(n);
		});

		it.each<[string, unknown, Record<string, string>]>([
			[
				'activity that is not an array',
				{ flights: [flight], activity: purchase },
				{ activity: 'Send the PQP activity as a JSON array.' }
			],
			[
				'no flight and no row',
				{ flights: [], activity: [] },
				{ flights: 'Send at least one flight, PQP activity row or update.' }
			],
			['activity without flights', { activity: [purchase] }, { flights: 'This field is required.' }]
		])('answers 400 to a body with %s', async (_, json, errors) => {
			const problem = await expectProblem(await post({ json }), 400);
			expect(problem.errors).toEqual(errors);
			expect(await listPqpActivity(db)).toEqual([]);
		});

		it('counts flights and activity together against the limit', async () => {
			const activity = Array.from({ length: MAX_IMPORT_ITEMS }, (_, i) => ({
				...purchase,
				description: `Fictional purchase ${i}`
			}));
			const problem = await expectProblem(
				await post({ json: { flights: [flight], activity } }),
				413
			);
			expect(problem.detail).toBe(
				'An import holds at most 1000 flights, PQP activity rows and updates in all.'
			);
			const fits = await post({ json: { flights: [flight], activity: activity.slice(1) } });
			expect(fits.status).toBe(201);
			expect(await listPqpActivity(db)).toHaveLength(MAX_IMPORT_ITEMS - 1);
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
			expect(problem.detail).toBe(
				'Send the import as a JSON object with a "flights" array and optional "activity" and "updates" arrays.'
			);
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
			[
				'no flight at all',
				{ flights: [] },
				{ flights: 'Send at least one flight, PQP activity row or update.' }
			],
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
			expect(MAX_IMPORT_ITEMS).toBe(1000);
			expect(MAX_IMPORT_BODY_BYTES).toBe(1024 * 1024);
		});

		it('saves the most flights an import holds, in a body far over 64 KiB', async () => {
			const body = JSON.stringify({ flights: manyFlights(MAX_IMPORT_ITEMS) }, null, 1);
			expect(body.length).toBeGreaterThan(64 * 1024);
			expect(body.length).toBeLessThan(MAX_IMPORT_BODY_BYTES);
			const response = await post({ body, headers: { 'content-type': 'application/json' } });
			expect(response.status).toBe(201);
			const { flights } = await response.json<{ flights: SavedFlight[] }>();
			expect(flights.map((f) => f.flightNumber)).toEqual(
				Array.from({ length: MAX_IMPORT_ITEMS }, (_, i) => i + 1)
			);
			expect(new Set(flights.map((f) => f.id)).size).toBe(MAX_IMPORT_ITEMS);
			expect(await listFlights(db)).toHaveLength(MAX_IMPORT_ITEMS);
		});

		it('answers 413 to one flight more than that, and saves none', async () => {
			const problem = await expectProblem(
				await post({ json: { flights: manyFlights(MAX_IMPORT_ITEMS + 1) } }),
				413
			);
			expect(problem.detail).toBe(
				'An import holds at most 1000 flights, PQP activity rows and updates in all.'
			);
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

describe(`corrections of saved flights through ${importsPath()} (card #66)`, () => {
	/** The update that sets the saved `flight`'s PQP and PQF, read when it had `flight`'s values. */
	const correction = (id: string, change: Record<string, unknown> = {}) => ({
		id,
		pqp: 700,
		pqf: false,
		previousPqp: flight.pqp,
		previousPqf: flight.pqf,
		...change
	});

	/** Saves `flight` and returns its id. */
	const saveFlight = (change: Partial<FlightInput> = {}) =>
		createFlight(db, { ...(flight as FlightInput), ...change });

	/** The saved flights as the API gives them, without their ids, newest first. */
	async function flightFields() {
		return (await listFlights(db)).map((saved) => omit(flightJson(saved), 'id'));
	}

	it.each<[string, { pqp: number; pqf: boolean }]>([
		['a changed PQP', { pqp: 700, pqf: flight.pqf }],
		['a changed PQF', { pqp: flight.pqp, pqf: false }],
		['a changed PQP and PQF', { pqp: 700, pqf: false }]
	])('saves %s, answering 201 with the corrected flight', async (_, values) => {
		const id = await saveFlight();
		const response = await post({
			json: { flights: [], updates: [correction(id, values)] }
		});
		expect(response.status).toBe(201);
		const body = await response.json<{
			flights: SavedFlight[];
			activity: SavedActivity[];
			updates: SavedFlight[];
		}>();
		expect(body).toEqual({
			flights: [],
			activity: [],
			updates: [{ ...asSaved(flight), ...values, id }]
		});
		// Nothing but the PQP and the PQF changed.
		expect(await flightFields()).toEqual([{ ...asSaved(flight), ...values }]);
	});

	it('answers an empty updates list for a body without updates, as before updates existed', async () => {
		const response = await post({ json: { flights: [flight] } });
		expect(response.status).toBe(201);
		expect((await response.json<{ updates: unknown[] }>()).updates).toEqual([]);
	});

	it('saves new flights, corrections and activity together, in one import', async () => {
		const id = await saveFlight();
		const response = await post({
			json: { flights: [other], activity: [purchase], updates: [correction(id)] }
		});
		expect(response.status).toBe(201);
		const body = await response.json<{ flights: SavedFlight[]; updates: SavedFlight[] }>();
		expect(body.flights).toMatchObject([asSaved(other)]);
		expect(body.updates).toEqual([{ ...asSaved(flight), pqp: 700, pqf: false, id }]);
		expect(await listFlights(db)).toHaveLength(2);
		expect(await activityFields()).toHaveLength(1);
	});

	it.each<[string, Record<string, unknown>]>([
		['a stale previousPqp', { previousPqp: flight.pqp + 1 }],
		['a stale previousPqf', { previousPqf: !flight.pqf }]
	])('answers 409 to %s, naming the update, and saves nothing', async (_, change) => {
		const id = await saveFlight();
		const otherId = await saveFlight({ flightNumber: 9990 });
		const response = await post({
			json: {
				flights: [other],
				activity: [purchase],
				updates: [correction(otherId), correction(id, change)]
			}
		});
		const problem = (await expectProblem(response, 409)) as ImportProblem;
		expect(problem.detail).toBe(IMPORT_MESSAGES.updateConflicts);
		expect(problem.updateConflicts).toEqual([{ index: 1, id }]);
		expect(problem.duplicates).toEqual([]);
		expect(problem.activityDuplicates).toEqual([]);
		// The other update, the new flight and the activity are not saved either.
		// Both were saved in the same second, so the list orders them by id; sort them by number.
		const fields = (await flightFields()).sort(
			(a, b) => (a.flightNumber ?? 0) - (b.flightNumber ?? 0)
		);
		expect(fields).toEqual([asSaved({ ...flight, flightNumber: 9990 }), asSaved(flight)]);
		expect(await listPqpActivity(db)).toEqual([]);
	});

	it('answers 409 to an update of a deleted flight, naming it, and saves nothing', async () => {
		const id = await saveFlight();
		await deleteFlight(db, id);
		const response = await post({ json: { flights: [other], updates: [correction(id)] } });
		const problem = (await expectProblem(response, 409)) as ImportProblem;
		expect(problem.updateConflicts).toEqual([{ index: 0, id }]);
		expect(await listFlights(db)).toEqual([]);
	});

	it('lists stale updates beside duplicates, with its own detail', async () => {
		const id = await saveFlight();
		const response = await post({
			json: { flights: [flight], updates: [correction(id, { previousPqp: 1 })] }
		});
		const problem = (await expectProblem(response, 409)) as ImportProblem;
		expect(problem.detail).toBe(IMPORT_MESSAGES.conflicts);
		expect(problem.duplicates).toEqual([{ index: 0, savedId: id }]);
		expect(problem.updateConflicts).toEqual([{ index: 0, id }]);
		expect(await flightFields()).toEqual([asSaved(flight)]);
	});

	it.each<[string, (db: D1Database, id: string) => Promise<unknown>]>([
		['changed', (target, id) => updateFlight(target, id, { ...(flight as FlightInput), pqp: 1 })],
		['deleted', (target, id) => deleteFlight(target, id)]
	])(
		'answers 409 and saves nothing when the flight is %s between the check and the write',
		async (_, change) => {
			// Another request changes the flight just before the endpoint's batch runs: the guard of
			// the updates fails, the batch, new flights and activity included, is rolled back, and the
			// endpoint looks again and answers 409 naming the update.
			const id = await saveFlight();
			let changed = false;
			const racing = new Proxy(db, {
				get(target, property) {
					if (property === 'batch') {
						return async (statements: D1PreparedStatement[]) => {
							if (!changed) {
								changed = true;
								await change(target, id);
							}
							return target.batch(statements);
						};
					}
					const value: unknown = Reflect.get(target, property);
					return typeof value === 'function' ? (value as () => unknown).bind(target) : value;
				}
			});
			setWorkerEnv({ DB: racing });
			let response: Response;
			try {
				response = await post({
					json: { flights: [other], activity: [purchase], updates: [correction(id)] }
				});
			} finally {
				setWorkerEnv({ DB: db });
			}
			expect(changed).toBe(true);
			const problem = (await expectProblem(response, 409)) as ImportProblem;
			expect(problem.updateConflicts).toEqual([{ index: 0, id }]);
			expect(problem.duplicates).toEqual([]);
			expect(problem.activityDuplicates).toEqual([]);
			expect((await listFlights(db)).map((saved) => saved.flightNumber)).not.toContain(
				other.flightNumber
			);
			expect((await listFlights(db)).every((saved) => saved.pqp !== 700)).toBe(true);
			expect(await listPqpActivity(db)).toEqual([]);
		}
	);

	it.each<[string, Record<string, unknown>, Record<string, string>]>([
		['a negative PQP', { pqp: -1 }, { pqp: MESSAGES.pqp }],
		['a fractional PQP', { pqp: 1.5 }, { pqp: MESSAGES.pqp }],
		['a PQP as a string', { pqp: '700' }, { pqp: JSON_MESSAGES.notNumber }],
		['a negative previousPqp', { previousPqp: -1 }, { previousPqp: MESSAGES.pqp }],
		['a PQF as a number', { pqf: 1 }, { pqf: JSON_MESSAGES.notBoolean }],
		['a previousPqf as a number', { previousPqf: 0 }, { previousPqf: JSON_MESSAGES.notBoolean }],
		['a missing PQP', { pqp: null }, { pqp: JSON_MESSAGES.required }],
		['a missing previousPqf', { previousPqf: undefined }, { previousPqf: JSON_MESSAGES.required }],
		['an id that is not a UUIDv4', { id: 'ZZZ' }, { id: IMPORT_MESSAGES.updateId }],
		['an id in upper case', { id: UPPER_ID }, { id: IMPORT_MESSAGES.updateId }],
		['an id that is a number', { id: 5 }, { id: JSON_MESSAGES.notString }],
		['an unknown key', { cabin: 'economy' }, { cabin: IMPORT_MESSAGES.updateUnknown }]
	])(
		'answers 400 to an update with %s, listing it, and saves nothing',
		async (_, change, errors) => {
			const id = await saveFlight();
			const response = await post({
				json: {
					flights: [other],
					updates: [correction(id, { pqp: 1 }), correction(id, change)]
				}
			});
			const problem = (await expectProblem(response, 400)) as ImportProblem;
			expect(problem.detail).toBe(IMPORT_MESSAGES.invalidItems);
			expect(problem.invalid).toEqual([]);
			expect(problem.invalidActivity).toEqual([]);
			expect(problem.invalidUpdates).toEqual([
				{ index: 1, detail: IMPORT_MESSAGES.invalidUpdate, errors }
			]);
			expect(await flightFields()).toEqual([asSaved(flight)]);
		}
	);

	it('answers 400 to an update that is not an object', async () => {
		const problem = (await expectProblem(
			await post({ json: { flights: [], updates: ['x'] } }),
			400
		)) as ImportProblem;
		expect(problem.invalidUpdates).toEqual([
			{ index: 0, detail: IMPORT_MESSAGES.updateNotObject, errors: {} }
		]);
	});

	it('answers 400 to a second update of the same flight', async () => {
		const id = await saveFlight();
		const problem = (await expectProblem(
			await post({ json: { flights: [], updates: [correction(id), correction(id, { pqp: 1 })] } }),
			400
		)) as ImportProblem;
		expect(problem.invalidUpdates).toEqual([
			{
				index: 1,
				detail: IMPORT_MESSAGES.invalidUpdate,
				errors: { id: IMPORT_MESSAGES.updateIdRepeated(0) }
			}
		]);
		expect(await flightFields()).toEqual([asSaved(flight)]);
	});

	it.each<[string, unknown, Record<string, string>]>([
		[
			'updates that are not an array',
			{ flights: [], updates: {} },
			{ updates: IMPORT_MESSAGES.updatesNotArray }
		],
		[
			'empty updates and nothing else',
			{ flights: [], activity: [], updates: [] },
			{ flights: IMPORT_MESSAGES.empty }
		]
	])('answers 400 to a body with %s', async (_, json, errors) => {
		const problem = await expectProblem(await post({ json }), 400);
		expect(problem.errors).toEqual(errors);
	});

	it('counts updates with flights and activity against the limit', async () => {
		const id = await saveFlight();
		const activity = Array.from({ length: MAX_IMPORT_ITEMS - 1 }, (_, i) => ({
			...purchase,
			description: `Fictional purchase ${i}`
		}));
		const problem = await expectProblem(
			await post({ json: { flights: [other], activity, updates: [correction(id)] } }),
			413
		);
		expect(problem.detail).toBe(IMPORT_MESSAGES.tooMany);
		expect(await flightFields()).toEqual([asSaved(flight)]);
		const fits = await post({ json: { flights: [], activity, updates: [correction(id)] } });
		expect(fits.status).toBe(201);
		expect(await listPqpActivity(db)).toHaveLength(MAX_IMPORT_ITEMS - 1);
		expect(await flightFields()).toEqual([{ ...asSaved(flight), pqp: 700, pqf: false }]);
	});

	it('refuses the same update sent twice, so a second Save from one preview saves nothing', async () => {
		const id = await saveFlight();
		const json = { flights: [], updates: [correction(id)] };
		expect((await post({ json })).status).toBe(201);
		const problem = (await expectProblem(await post({ json }), 409)) as ImportProblem;
		expect(problem.updateConflicts).toEqual([{ index: 0, id }]);
		expect(await flightFields()).toEqual([{ ...asSaved(flight), pqp: 700, pqf: false }]);
	});
});

describe(`flights on a ticket through ${importsPath()} (card #181)`, () => {
	/** Saves `flight` and a later flight of 2 PQP on a fictional ticket of 680.00 dollars. */
	async function onTicket(): Promise<{ id: string; later: string; ticketId: string }> {
		const id = await createFlight(db, flight as FlightInput);
		const later = await createFlight(db, {
			...(flight as FlightInput),
			departureDate: '2099-01-05',
			flightNumber: 9990,
			pqp: 2
		});
		const made = await createTicket(db, { airfareCents: 68000, flightIds: [id, later].sort() });
		if (made.kind !== 'created') throw new Error('The ticket was not made.');
		return { id, later, ticketId: made.id };
	}

	it('sets no price on a flight on a ticket when it corrects its PQP, and re-splits the ticket', async () => {
		const { id, later, ticketId } = await onTicket();
		expect(await getFlight(db, id)).toMatchObject({ price: { cents: 67800, source: 'ticket' } });
		const response = await post({
			json: {
				flights: [],
				updates: [{ id, pqp: 98, pqf: true, previousPqp: flight.pqp, previousPqf: flight.pqf }]
			}
		});
		expect(response.status).toBe(201);
		const body = await response.json<{ updates: SavedFlight[] }>();
		expect(body.updates).toMatchObject([{ id, pqp: 98, priceCents: 66640, ticketId }]);
		// The typed price stays null, and the next read splits the airfare by the corrected PQP.
		expect(await getFlight(db, id)).toMatchObject({
			priceCents: null,
			price: { cents: 66640, source: 'ticket' }
		});
		expect(await getFlight(db, later)).toMatchObject({
			priceCents: null,
			price: { cents: 1360, source: 'ticket' }
		});
	});

	it('saves a new flight of an import on no ticket, with its typed price', async () => {
		await onTicket();
		const response = await post({ json: { flights: [{ ...other, priceCents: 4321, pqp: 1 }] } });
		expect(response.status).toBe(201);
		const body = await response.json<{ flights: SavedFlight[] }>();
		expect(body.flights).toMatchObject([{ priceCents: 4321, ticketId: null }]);
	});
});
