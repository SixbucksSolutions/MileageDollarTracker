import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setWorkerEnv } from '#lib/server/test-support/platform.ts';
import { createFlight } from '#lib/server/flights.ts';
import { startTestDb, type TestDb } from '#lib/server/test-support/miniflare-d1.ts';
import type { YearReport } from '#lib/year-standing.ts';

// The route is imported after the platform module, which puts the adapter's platform in place.
const page = await import('./+page.server.ts');

// The load reads the app's own thresholds file, which another spec MAY replace, so these tests
// check only what does not depend on it: what the load hands the page. Which years are paced, from
// fictional thresholds and today, is checked in `src/lib/server/pace-years.spec.ts`, and the
// wording in `pace-display.spec.ts` and `page-render.spec.ts`. No spec here mocks the thresholds
// module. Every row is fictional, on a date far in the future.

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
	const event = { params: {}, url: new URL('https://app.example.test/pace') };
	const data = (await page.load(event as unknown as Parameters<typeof page.load>[0])) as {
		years: YearReport[];
	};
	return data.years;
}

describe('the pace page load', () => {
	it('is not prerendered, and exports no actions, so a POST to it is answered with 405', () => {
		expect(page.prerender).toBe(false);
		expect(Object.keys(page).sort()).toEqual(['load', 'prerender']);
		expect('actions' in page).toBe(false);
	});

	it('gives only years that have a pace, earliest first', async () => {
		const years = await loadAt('2099-06-15T12:00:00Z');
		expect(years.every((report) => report.pace !== null)).toBe(true);
		expect(years.map((report) => report.year)).toEqual(
			[...years.map((report) => report.year)].sort((a, b) => a - b)
		);
	});

	it('gives no year when every year with thresholds is over', async () => {
		expect(await loadAt('2199-01-01T00:00:00Z')).toEqual([]);
	});

	it('does not give a year with no thresholds, however many flights it has', async () => {
		await createFlight(db, {
			departureDate: '2198-03-01',
			origin: 'SFO',
			destination: 'ORD',
			flightNumber: 1234,
			cabin: null,
			fareClass: null,
			priceCents: null,
			pqp: 600,
			pqf: true,
			flownMiles: null
		});
		const years = await loadAt('2198-06-15T12:00:00Z');
		expect(years.map((report) => report.year)).not.toContain(2198);
	});

	it('hands the page plain data, so that SvelteKit can serialize it', async () => {
		const years = await loadAt('2099-06-15T00:00:00Z');
		expect(JSON.parse(JSON.stringify(years))).toEqual(years);
	});
});
