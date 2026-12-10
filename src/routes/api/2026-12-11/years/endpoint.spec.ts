import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setWorkerEnv } from '#lib/server/test-support/platform.ts';
import { yearsPath } from '#lib/api.ts';
import { createFlight, type FlightInput } from '#lib/server/flights.ts';
import { createPqpActivity } from '#lib/server/pqp-activity.ts';
import { apiEvent, corsHeaders, expectProblem } from '#lib/server/test-support/api-request.ts';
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
			pqf: false
		});

		const response = await GET(apiEvent(yearsPath()) as unknown as Event);
		expect(response.status).toBe(200);
		expect(response.headers.get('content-type')).toBe('application/json');
		expect(response.headers.get('cache-control')).toBe('no-store');
		expect(corsHeaders(response)).toEqual([]);

		const body =
			await response.json<
				{ activityYear: number; asOf: string; thresholds: unknown; totals: unknown }[]
			>();
		expect(body.map((year) => year.activityYear)).toEqual([2101, 2100, 2099, 2098]);
		expect(body.every((year) => year.asOf === '2099-06-15')).toBe(true);
		expect(body.map((year) => year.thresholds === null)).toEqual([false, true, false, true]);
		expect(body[1].totals).toMatchObject({
			flown: { pqp: 0, flights: 0 },
			booked: { pqp: 300, flights: 1 }
		});
		expect(body[3].totals).toMatchObject({ activity: { pqp: 12.5, rows: 1 } });
	});

	it('lists only the years with an entry when there is no data', async () => {
		const response = await GET(apiEvent(yearsPath()) as unknown as Event);
		const body = await response.json<{ activityYear: number }[]>();
		expect(body.map((year) => year.activityYear)).toEqual([2101, 2099]);
	});
});

describe(`Other methods on ${yearsPath()}`, () => {
	it.each(['POST', 'PUT', 'PATCH', 'DELETE'])('answers %s with 405 and Allow', async (method) => {
		const response = await fallback(apiEvent(yearsPath(), { method }) as unknown as Event);
		await expectProblem(response, 405);
		expect(response.headers.get('allow')).toBe('GET, HEAD');
	});
});
