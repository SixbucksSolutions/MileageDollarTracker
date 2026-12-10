import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setWorkerEnv } from '#lib/server/test-support/platform.ts';
import { createFlight, type FlightInput } from '#lib/server/flights.ts';
import { createPqpActivity } from '#lib/server/pqp-activity.ts';
import { startTestDb, type TestDb } from '#lib/server/test-support/miniflare-d1.ts';
import type { YearReport } from '#lib/year-standing.ts';

// The route is imported after the platform module, which puts the adapter's platform in place.
const page = await import('./+page.server.ts');

// Every row is fictional: real airport codes, which the flights table needs, on dates far in the
// future. The thresholds file is the app's own, and has no entry for 2099, 2100 or 2101, so the
// years below have totals and no standing; the rendering of a standing is tested with injected
// thresholds in `page-render.spec.ts` and `years-display.spec.ts`.

function flight(departureDate: string, pqp: number, pqf: boolean): FlightInput {
	return {
		departureDate,
		origin: 'SFO',
		destination: 'ORD',
		flightNumber: 1234,
		cabin: null,
		fareClass: null,
		priceCents: null,
		pqp,
		pqf,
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
});

afterEach(() => {
	vi.useRealTimers();
});

afterAll(async () => {
	setWorkerEnv({});
	await testDb?.dispose();
});

/** Runs the load with the clock at `now`, which is the day the load counts as today. */
async function loadAt(now: string): Promise<YearReport[]> {
	vi.useFakeTimers({ toFake: ['Date'] });
	vi.setSystemTime(new Date(now));
	const event = { params: {}, url: new URL('https://app.example.test/years') };
	const data = (await page.load(event as unknown as Parameters<typeof page.load>[0])) as {
		years: YearReport[];
	};
	return data.years;
}

describe('the years page load', () => {
	it('is not prerendered, and exports no actions, so a POST to it is answered with 405', () => {
		expect(page.prerender).toBe(false);
		expect(Object.keys(page).sort()).toEqual(['load', 'prerender']);
		expect('actions' in page).toBe(false);
	});

	it('gives only the years of the thresholds file from an empty database', async () => {
		const years = await loadAt('2099-06-15T12:00:00Z');
		expect(years.every((report) => report.totals.flights.flights === 0)).toBe(true);
		expect(years.every((report) => report.totals.activity.rows === 0)).toBe(true);
		expect(years.map((report) => report.year)).toEqual(
			[...years.map((report) => report.year)].sort((a, b) => b - a)
		);
		expect(years.every((report) => report.thresholds !== null)).toBe(true);
	});

	it('lists each year with a flight or activity row, newest first, beside the file’s own', async () => {
		await createFlight(db, flight('2099-03-01', 600, true));
		await createFlight(db, flight('2101-01-05', 300, false));
		await createPqpActivity(db, {
			activityDate: '2100-02-01',
			description: 'Fictional seat purchase',
			pqpTenths: 125,
			pqf: false
		});
		const years = await loadAt('2102-01-01T00:00:00Z');
		const listed = years.map((report) => report.year);
		expect(listed.slice(0, 3)).toEqual([2101, 2100, 2099]);
		expect(listed).toEqual([...listed].sort((a, b) => b - a));
	});

	it('gives each year’s totals in tenths, with no standing for a year with no thresholds', async () => {
		await createFlight(db, flight('2099-03-01', 600, true));
		await createPqpActivity(db, {
			activityDate: '2099-04-01',
			description: 'Fictional seat purchase',
			pqpTenths: 125,
			pqf: false
		});
		const report = (await loadAt('2100-01-01T00:00:00Z')).find((each) => each.year === 2099);
		expect(report?.thresholds).toBeNull();
		expect(report?.tiers).toEqual([]);
		expect(report?.totals.flights.pqpTenths).toBe(6000);
		expect(report?.totals.activity.pqpTenths).toBe(125);
		expect(report?.totals.all.pqpTenths).toBe(6125);
		expect(report?.totals.all.unitedFlights).toBe(1);
	});

	it('counts today in UTC, so that a flight dated after it is booked and one dated today is flown', async () => {
		await createFlight(db, flight('2099-06-15', 200, false));
		await createFlight(db, flight('2099-06-16', 700, true));
		const report = (await loadAt('2099-06-15T23:59:00Z')).find((each) => each.year === 2099);
		expect(report?.asOf).toBe('2099-06-15');
		expect(report?.totals.flown.pqpTenths).toBe(2000);
		expect(report?.totals.booked.pqpTenths).toBe(7000);
		expect(report?.totals.flights.pqpTenths).toBe(9000);

		const next = (await loadAt('2099-06-16T00:00:00Z')).find((each) => each.year === 2099);
		expect(next?.asOf).toBe('2099-06-16');
		expect(next?.totals.booked.flights).toBe(0);
	});

	it('hands the page plain data, so that SvelteKit can serialize it', async () => {
		await createFlight(db, flight('2099-03-01', 600, true));
		const years = await loadAt('2099-06-15T00:00:00Z');
		expect(JSON.parse(JSON.stringify(years))).toEqual(years);
	});
});
