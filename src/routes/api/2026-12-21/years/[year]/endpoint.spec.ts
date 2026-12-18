import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setWorkerEnv } from '#lib/server/test-support/platform.ts';
import { yearPath, yearsPath } from '#lib/api.ts';
import { QUALIFICATION_YEARS, TIERS } from '#lib/qualification-years.ts';
import { createFlight, type FlightInput } from '#lib/server/flights.ts';
import { createPqpActivity } from '#lib/server/pqp-activity.ts';
import {
	apiEvent,
	corsHeaders,
	expectProblem,
	type ApiCall
} from '#lib/server/test-support/api-request.ts';
import { startTestDb, type TestDb } from '#lib/server/test-support/miniflare-d1.ts';

// The thresholds are the committed file's, read through the same module the route reads, and no
// test here depends on which years it holds. A module mock of it MUST NOT be used: the route reaches
// it through `#lib/server/years.ts`, and when another spec file has already loaded that module in
// the same process, as `vitest run --no-isolate` does, the mock never reaches it. The sums and
// standings against fictional thresholds are tested in `src/lib/server/years.spec.ts`.
const ENTRY = QUALIFICATION_YEARS.at(-1);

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
		pqf: false,
		annualRecurring: false
	});
}

describe(`GET ${yearsPath()}/<year>`, () => {
	it('answers a year without an entry with its totals, flown and booked apart', async () => {
		await seed();
		const response = await call(GET, '2099');
		expect(response.status).toBe(200);
		expect(response.headers.get('content-type')).toBe('application/json');
		expect(response.headers.get('cache-control')).toBe('no-store');
		expect(corsHeaders(response)).toEqual([]);

		const body = await response.json<Record<string, unknown>>();
		expect(body).toEqual({
			activityYear: 2099,
			asOf: TODAY,
			thresholds: null,
			totals: {
				flown: { pqp: 800, pqf: 0, flights: 2, unitedFlights: 2 },
				booked: { pqp: 700, pqf: 0, flights: 1, unitedFlights: 1 },
				flights: { pqp: 1500, pqf: 0, flights: 3, unitedFlights: 3 },
				activity: { pqp: 0, pqf: 0, rows: 0 },
				flownAndActivity: { pqp: 800, pqf: 0, unitedFlights: 2 },
				all: { pqp: 1500, pqf: 0, unitedFlights: 3 }
			},
			tiers: [],
			flownTiers: [],
			pace: null,
			// No flight has a price or a cabin, so each has its PQP as an estimate, and none is in a
			// cabin's row. 1,500 PQP of estimates over three flights of 1,842 miles is 28 cents a mile,
			// rounded up.
			flightCosts: {
				all: {
					pqpPerDollarHundredths: null,
					centsPerMile: 28,
					pqpPerFlight: 500,
					flights: 3,
					priced: 0,
					estimated: 3
				},
				cabins: []
			}
		});
		const other = await (await call(GET, '2100')).json<Record<string, unknown>>();
		expect(other).toMatchObject({
			activityYear: 2100,
			thresholds: null,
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

	it('answers a year with an entry and no data with its thresholds and totals of zero', async () => {
		if (ENTRY === undefined) throw new Error('The thresholds file has no year.');
		await seed();
		const response = await call(GET, String(ENTRY.activityYear));
		expect(response.status).toBe(200);
		const body = await response.json<{
			thresholds: unknown;
			tiers: { tier: string; met: boolean; pqp: { required: number; difference: number } }[];
			flownTiers: unknown[];
		}>();
		expect(body).toMatchObject({
			activityYear: ENTRY.activityYear,
			asOf: TODAY,
			thresholds: {
				statusYear: ENTRY.statusYear,
				source: ENTRY.source,
				checked: ENTRY.checked
			},
			totals: {
				flights: { pqp: 0, pqf: 0, flights: 0, unitedFlights: 0 },
				activity: { pqp: 0, pqf: 0, rows: 0 },
				all: { pqp: 0, pqf: 0, unitedFlights: 0 }
			}
		});
		expect(body.tiers.map((tier) => tier.tier)).toEqual(TIERS.map((tier) => tier.id));
		expect(body.flownTiers).toHaveLength(TIERS.length);
		for (const tier of body.tiers) {
			const required = ENTRY.tiers[tier.tier as keyof typeof ENTRY.tiers].pqp;
			expect(tier).toMatchObject({ met: false, pqp: { required, difference: -required } });
		}
	});

	it('answers the current year with a pace, and a finished one with none', async () => {
		if (ENTRY === undefined) throw new Error('The thresholds file has no year.');
		// Today is a day in the entry's year, and the year has no rows, so its PQP is 0.
		vi.setSystemTime(new Date(`${ENTRY.activityYear}-01-01T12:00:00Z`));
		const body = await (
			await call(GET, String(ENTRY.activityYear))
		).json<{
			pace: {
				estimate: unknown;
				tiers: { tier: string; state: string; projection: unknown; bar: { threshold: number } }[];
			} | null;
		}>();
		expect(body.pace?.estimate).toEqual({
			current: 0,
			flights: null,
			activity: null,
			yearEnd: 0
		});
		expect(
			body.pace?.tiers.map(({ tier, state, bar, projection }) => ({
				tier,
				state,
				threshold: bar.threshold,
				projection
			}))
		).toEqual(
			TIERS.map((tier) => ({
				tier: tier.id,
				state: 'noPqp',
				threshold: ENTRY.tiers[tier.id].pqp,
				projection: null
			}))
		);

		vi.setSystemTime(new Date(`${ENTRY.activityYear + 1}-01-01T12:00:00Z`));
		const after = await (await call(GET, String(ENTRY.activityYear))).json<{ pace: unknown }>();
		expect(after.pace).toBeNull();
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
