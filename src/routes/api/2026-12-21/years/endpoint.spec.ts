import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setWorkerEnv } from '#lib/server/test-support/platform.ts';
import { yearsPath } from '#lib/api.ts';
import { QUALIFICATION_YEARS } from '#lib/qualification-years.ts';
import { createFlight, type FlightInput } from '#lib/server/flights.ts';
import { createPqpActivity } from '#lib/server/pqp-activity.ts';
import { apiEvent, corsHeaders, expectProblem } from '#lib/server/test-support/api-request.ts';
import { startTestDb, type TestDb } from '#lib/server/test-support/miniflare-d1.ts';

// The thresholds are the committed file's, read through the same module the route reads, and no
// test here depends on which years it holds. A module mock of it MUST NOT be used: the route reaches
// it through `#lib/server/years.ts`, and when another spec file has already loaded that module in
// the same process, as `vitest run --no-isolate` does, the mock never reaches it. The sums and
// standings against fictional thresholds are tested in `src/lib/server/years.spec.ts`.
const ENTRY_YEARS = QUALIFICATION_YEARS.map((entry) => entry.activityYear);

// The route is imported after the platform module, which puts the adapter's platform in place.
const { GET, fallback } = await import('./+server.ts');

// Every flight and row is fictional: real airport codes, which the flights table needs, on dates
// far in the future, and today is fictional too.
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
	vi.setSystemTime(new Date('2099-06-15T12:00:00Z'));
});

afterEach(() => {
	vi.useRealTimers();
});

afterAll(async () => {
	setWorkerEnv({});
	await testDb?.dispose();
});

type Event = Parameters<typeof GET>[0];

describe(`GET ${yearsPath()}`, () => {
	it('lists every year with a flight, an activity row or an entry, newest first', async () => {
		await createFlight(db, flight('2099-03-01', 600));
		await createFlight(db, flight('2100-02-01', 300));
		await createPqpActivity(db, {
			activityDate: '2098-05-01',
			description: 'Fictional seat purchase',
			pqpTenths: 125,
			pqf: false,
			annualRecurring: false
		});

		const response = await GET(apiEvent(yearsPath()) as unknown as Event);
		expect(response.status).toBe(200);
		expect(response.headers.get('content-type')).toBe('application/json');
		expect(response.headers.get('cache-control')).toBe('no-store');
		expect(corsHeaders(response)).toEqual([]);

		const body = await response.json<
			{
				activityYear: number;
				asOf: string;
				thresholds: unknown;
				totals: unknown;
				pace: unknown;
				flightCosts: unknown;
			}[]
		>();
		const expected = [...new Set([2100, 2099, 2098, ...ENTRY_YEARS])].sort((a, b) => b - a);
		expect(body.map((year) => year.activityYear)).toEqual(expected);
		expect(body.every((year) => year.asOf === '2099-06-15')).toBe(true);
		expect(body.map((year) => year.thresholds === null)).toEqual(
			expected.map((year) => !ENTRY_YEARS.includes(year))
		);
		const byYear = (year: number) => body.find((each) => each.activityYear === year);
		expect(byYear(2100)?.totals).toMatchObject({
			flown: { pqp: 0, flights: 0 },
			booked: { pqp: 300, flights: 1 }
		});
		expect(byYear(2098)?.totals).toMatchObject({ activity: { pqp: 12.5, rows: 1 } });
		// Every year has a pace field. Each entry's year is over by 2099, and 2098 to 2100 have no
		// thresholds, so each is null; the pace itself is tested in src/lib/server/years.spec.ts.
		expect(body.every((year) => 'pace' in year && year.pace === null)).toBe(true);
		// Every year has its flight costs. 2099's one flight has no price or cabin, so it has its 600 PQP
		// as an estimate, over 1,842 miles: 33 cents a mile, rounded up. 2098 has no flight, so nothing.
		const row = { pqpPerDollarHundredths: null, priced: 0 };
		expect(byYear(2099)?.flightCosts).toEqual({
			all: { ...row, centsPerMile: 33, pqpPerFlight: 600, flights: 1, estimated: 1 },
			cabins: []
		});
		expect(byYear(2098)?.flightCosts).toEqual({
			all: { ...row, centsPerMile: null, pqpPerFlight: null, flights: 0, estimated: 0 },
			cabins: []
		});
	});

	it('lists only the years with an entry when there is no data', async () => {
		const response = await GET(apiEvent(yearsPath()) as unknown as Event);
		const body = await response.json<{ activityYear: number }[]>();
		expect(ENTRY_YEARS.length).toBeGreaterThan(0);
		expect(body.map((year) => year.activityYear)).toEqual(ENTRY_YEARS.toSorted((a, b) => b - a));
	});
});

describe(`Other methods on ${yearsPath()}`, () => {
	it.each(['POST', 'PUT', 'PATCH', 'DELETE'])('answers %s with 405 and Allow', async (method) => {
		const response = await fallback(apiEvent(yearsPath(), { method }) as unknown as Event);
		await expectProblem(response, 405);
		expect(response.headers.get('allow')).toBe('GET, HEAD');
	});
});
