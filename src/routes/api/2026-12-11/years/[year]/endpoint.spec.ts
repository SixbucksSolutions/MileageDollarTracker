import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setWorkerEnv } from '#lib/server/test-support/platform.ts';
import { yearPath, yearsPath } from '#lib/api.ts';
import { createFlight, type FlightInput } from '#lib/server/flights.ts';
import { createPqpActivity } from '#lib/server/pqp-activity.ts';
import {
	apiEvent,
	corsHeaders,
	expectProblem,
	type ApiCall
} from '#lib/server/test-support/api-request.ts';
import { startTestDb, type TestDb } from '#lib/server/test-support/miniflare-d1.ts';

// The thresholds are fictional, in place of the committed file's, so that the tests do not change
// when a real year is added to it.
vi.mock('#lib/qualification-years.ts', async (importOriginal) => {
	const original = await importOriginal<typeof import('#lib/qualification-years.ts')>();
	return {
		...original,
		QUALIFICATION_YEARS: original.loadQualificationYears({
			years: [2099, 2101].map((activityYear) => ({
				activityYear,
				statusYear: activityYear + 1,
				source: 'https://example.com/fictional-thresholds',
				checked: '2099-01-01',
				tiers: {
					silver: { pqp: 1000, unitedFlights: 2 },
					gold: { pqp: 2000, unitedFlights: 3 }
				}
			}))
		})
	};
});

// The route is imported after the platform module, which puts the adapter's platform in place.
const { GET, fallback } = await import('./+server.ts');

// Every flight and row is fictional: real airport codes, which the flights table needs, on dates
// far in the future, and today is fictional too.
const TODAY = '2099-06-15';

function flight(departureDate: string, pqp: number): FlightInput {
	return {
		departureDate,
		origin: 'SFO',
		destination: 'ORD',
		flightNumber: 1234,
		cabin: null,
		fareClass: null,
		priceCents: null,
		pqp,
		pqf: false,
		flownMiles: null
	};
}

let testDb: TestDb | undefined;
let db: D1Database;

beforeAll(async () => {
	testDb = await startTestDb();
	db = testDb.db;
	setWorkerEnv({ DB: db });
});

beforeEach(async () => {
	await testDb?.reset();
	vi.useFakeTimers({ toFake: ['Date'] });
	vi.setSystemTime(new Date(`${TODAY}T12:00:00Z`));
});

afterEach(() => {
	vi.useRealTimers();
});

afterAll(async () => {
	setWorkerEnv({});
	await testDb?.dispose();
});

type Event = Parameters<typeof GET>[0];

function call(handler: typeof GET, year: string, extra: ApiCall = {}): Promise<Response> {
	return Promise.resolve(
		handler(apiEvent(yearPath(year), { params: { year }, ...extra }) as unknown as Event)
	);
}

async function seed() {
	await createFlight(db, flight('2099-03-01', 600));
	// Today: flown.
	await createFlight(db, flight(TODAY, 200));
	await createFlight(db, flight('2099-09-01', 700));
	await createFlight(db, flight('2100-02-01', 300));
	await createPqpActivity(db, {
		activityDate: '2098-05-01',
		description: 'Fictional seat purchase',
		pqpTenths: 125,
		pqf: false
	});
}

describe(`GET ${yearsPath()}/<year>`, () => {
	it('answers a year with an entry with its totals, flown and booked apart, and both standings', async () => {
		await seed();
		const response = await call(GET, '2099');
		expect(response.status).toBe(200);
		expect(response.headers.get('content-type')).toBe('application/json');
		expect(response.headers.get('cache-control')).toBe('no-store');
		expect(corsHeaders(response)).toEqual([]);

		const body = await response.json<Record<string, unknown>>();
		expect(body).toMatchObject({
			activityYear: 2099,
			asOf: TODAY,
			thresholds: {
				statusYear: 2100,
				source: 'https://example.com/fictional-thresholds',
				checked: '2099-01-01'
			},
			totals: {
				flown: { pqp: 800, pqf: 0, flights: 2, unitedFlights: 2 },
				booked: { pqp: 700, pqf: 0, flights: 1, unitedFlights: 1 },
				flights: { pqp: 1500, pqf: 0, flights: 3, unitedFlights: 3 },
				activity: { pqp: 0, pqf: 0, rows: 0 },
				flownAndActivity: { pqp: 800, pqf: 0, unitedFlights: 2 },
				all: { pqp: 1500, pqf: 0, unitedFlights: 3 }
			}
		});
		expect(body.tiers).toEqual([
			{
				tier: 'silver',
				name: 'Silver',
				met: true,
				path: 'pqp',
				pqp: { required: 1000, difference: 500, met: true },
				combined: null,
				unitedFlights: { required: 2, difference: 1, met: true }
			},
			{
				tier: 'gold',
				name: 'Gold',
				met: false,
				path: null,
				pqp: { required: 2000, difference: -500, met: false },
				combined: null,
				unitedFlights: { required: 3, difference: 0, met: true }
			}
		]);
		expect(body.flownTiers).toMatchObject([
			{ tier: 'silver', met: false, pqp: { difference: -200 } },
			{ tier: 'gold', met: false, unitedFlights: { difference: -1 } }
		]);
	});

	it('answers a year without an entry with its totals and no tiers', async () => {
		await seed();
		const body = await (await call(GET, '2100')).json<Record<string, unknown>>();
		expect(body).toMatchObject({
			activityYear: 2100,
			thresholds: null,
			tiers: [],
			flownTiers: [],
			totals: { booked: { pqp: 300, flights: 1 }, flown: { flights: 0 } }
		});
	});

	it('answers a year with only activity', async () => {
		await seed();
		const body = await (await call(GET, '2098')).json<Record<string, unknown>>();
		expect(body).toMatchObject({
			activityYear: 2098,
			thresholds: null,
			totals: { activity: { pqp: 12.5, rows: 1 }, flights: { flights: 0 }, all: { pqp: 12.5 } }
		});
	});

	it('answers a year with an entry and no data with totals of zero', async () => {
		const body = await (await call(GET, '2101')).json<Record<string, unknown>>();
		expect(body).toMatchObject({ activityYear: 2101, totals: { all: { pqp: 0 } } });
		expect(body.tiers).toHaveLength(2);
	});

	it('answers 404 as problem JSON for a year with nothing', async () => {
		await seed();
		const problem = await expectProblem(await call(GET, '2097'), 404);
		expect(problem.detail).toBe('Year not found.');
	});

	it.each([
		['a two-digit year', '99'],
		['a five-digit year', '02099'],
		['a year with a sign', '+2099'],
		['a date', '2099-01-01'],
		['text', 'latest']
	])('answers 404 as problem JSON for %s', async (_, year) => {
		await seed();
		const problem = await expectProblem(await call(GET, year), 404);
		expect(problem.detail).toBe('Year not found.');
	});
});

describe(`Other methods on ${yearsPath()}/<year>`, () => {
	it.each(['POST', 'PUT', 'PATCH', 'DELETE'])('answers %s with 405 and Allow', async (method) => {
		await seed();
		const response = await call(fallback, '2099', { method });
		await expectProblem(response, 405);
		expect(response.headers.get('allow')).toBe('GET, HEAD');
	});
});
