import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { validateQualificationYears, type QualificationYear } from '#lib/qualification-years.ts';
import { createFlight, type FlightInput } from './flights.ts';
import { createPqpActivity, type PqpActivityInput } from './pqp-activity.ts';
import { startTestDb, type TestDb } from './test-support/miniflare-d1.ts';
import { getYearReport, listYearReports, todayUtc, yearReportJson } from './years.ts';

// Every row and threshold here is fictional: real airport codes, which the flights table needs, on
// dates far in the future, and made-up values.

function fictionalYears(): QualificationYear[] {
	const check = validateQualificationYears({
		years: [2099, 2101].map((activityYear) => ({
			activityYear,
			statusYear: activityYear + 1,
			source: 'https://example.com/fictional-thresholds',
			checked: '2099-01-01',
			tiers: {
				silver: { pqp: 1000, combined: { pqp: 800, pqf: 10 }, unitedFlights: 2 },
				gold: { pqp: 2000, unitedFlights: 3 }
			}
		}))
	});
	if (!check.ok) throw new Error(check.errors.join('\n'));
	return check.years;
}

const YEARS = fictionalYears();
const TODAY = '2099-06-15';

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

function activity(activityDate: string, pqpTenths: number): PqpActivityInput {
	return {
		activityDate,
		description: 'Fictional seat purchase',
		pqpTenths,
		pqf: false,
		annualRecurring: false
	};
}

let testDb: TestDb | undefined;
let db: D1Database;

beforeAll(async () => {
	testDb = await startTestDb();
	db = testDb.db;
});

beforeEach(async () => {
	await testDb?.reset();
});

afterAll(async () => {
	await testDb?.dispose();
});

async function seed() {
	await createFlight(db, flight('2099-03-01', 600, true));
	// Today: flown.
	await createFlight(db, flight('2099-06-15', 200, false));
	await createFlight(db, flight('2099-09-01', 700, true));
	await createFlight(db, flight('2100-02-01', 300, true));
	await createPqpActivity(db, activity('2099-02-01', 125));
	// After today, and counted as it is.
	await createPqpActivity(db, activity('2099-11-01', 50));
	await createPqpActivity(db, activity('2098-12-31', -15));
	// The first day of 2100 and the last of 2099, to check the year's bounds.
	await createPqpActivity(db, activity('2100-01-01', 10));
}

describe('todayUtc', () => {
	it('gives the date in UTC', () => {
		expect(todayUtc(new Date('2099-06-15T23:59:59.999Z'))).toBe('2099-06-15');
		expect(todayUtc(new Date('2099-06-16T00:00:00Z'))).toBe('2099-06-16');
		expect(todayUtc(new Date('2099-06-15T20:00:00-05:00'))).toBe('2099-06-16');
	});
});

describe('listYearReports', () => {
	it('lists every year with a flight, an activity row or an entry, newest first', async () => {
		await seed();
		const reports = await listYearReports(db, { today: TODAY, years: YEARS });
		expect(reports.map((report) => report.year)).toEqual([2101, 2100, 2099, 2098]);
		expect(reports.map((report) => report.tiers.length)).toEqual([2, 0, 2, 0]);
		expect(reports.map((report) => report.totals.all.pqpTenths)).toEqual([0, 3010, 15175, -15]);
		expect(reports.every((report) => report.asOf === TODAY)).toBe(true);
	});

	it('lists only the years with an entry when there is no data', async () => {
		const reports = await listYearReports(db, { today: TODAY, years: YEARS });
		expect(reports.map((report) => report.year)).toEqual([2101, 2099]);
		expect(reports.map((report) => report.totals.all.pqpTenths)).toEqual([0, 0]);
	});

	it('gives nothing for an empty database and no entries', async () => {
		expect(await listYearReports(db, { today: TODAY, years: [] })).toEqual([]);
	});
});

describe('getYearReport', () => {
	it('gives a year with an entry its totals, flown and booked apart, and both standings', async () => {
		await seed();
		const report = await getYearReport(db, 2099, { today: TODAY, years: YEARS });
		expect(report?.thresholds).toEqual({
			statusYear: 2100,
			source: 'https://example.com/fictional-thresholds',
			checked: '2099-01-01'
		});
		expect(report?.totals).toEqual({
			flown: { pqpTenths: 8000, pqf: 1, flights: 2, unitedFlights: 2 },
			booked: { pqpTenths: 7000, pqf: 1, flights: 1, unitedFlights: 1 },
			flights: { pqpTenths: 15000, pqf: 2, flights: 3, unitedFlights: 3 },
			activity: { pqpTenths: 175, pqf: 0, rows: 2 },
			flownAndActivity: { pqpTenths: 8175, pqf: 1, unitedFlights: 2 },
			all: { pqpTenths: 15175, pqf: 2, unitedFlights: 3 }
		});
		expect(report?.tiers.map((tier) => tier.met)).toEqual([true, false]);
		expect(report?.flownTiers.map((tier) => tier.met)).toEqual([false, false]);
	});

	it('gives the same report as the list', async () => {
		await seed();
		// The last year a date can have, whose next year's first day would sort before it as text.
		await createPqpActivity(db, activity('9999-06-01', 20));
		await createFlight(db, flight('9999-12-31', 100, true));
		const listed = await listYearReports(db, { today: TODAY, years: YEARS });
		expect(listed[0].year).toBe(9999);
		expect(listed[0].totals.all.pqpTenths).toBe(1020);
		for (const year of [2098, 2099, 2100, 2101, 9999]) {
			expect(await getYearReport(db, year, { today: TODAY, years: YEARS })).toEqual(
				listed.find((report) => report.year === year)
			);
		}
	});

	it('gives a year with no entry its totals and no tiers', async () => {
		await seed();
		const report = await getYearReport(db, 2100, { today: TODAY, years: YEARS });
		expect(report?.thresholds).toBeNull();
		expect(report?.tiers).toEqual([]);
		expect(report?.flownTiers).toEqual([]);
		expect(report?.totals.booked.pqpTenths).toBe(3000);
		expect(report?.totals.activity).toEqual({ pqpTenths: 10, pqf: 0, rows: 1 });
	});

	it('gives a year with only activity', async () => {
		await seed();
		const report = await getYearReport(db, 2098, { today: TODAY, years: YEARS });
		expect(report?.totals.flights.flights).toBe(0);
		expect(report?.totals.all).toEqual({ pqpTenths: -15, pqf: 0, unitedFlights: 0 });
	});

	it('gives a year with an entry and no rows totals of zero', async () => {
		const report = await getYearReport(db, 2101, { today: TODAY, years: YEARS });
		expect(report?.totals.all).toEqual({ pqpTenths: 0, pqf: 0, unitedFlights: 0 });
		expect(report?.tiers.map((tier) => tier.pqp.differenceTenths)).toEqual([-10000, -20000]);
	});

	it('counts an activity row’s PQF in both standings’ totals', async () => {
		await createFlight(db, flight('2099-03-01', 600, true));
		await createFlight(db, flight('2099-09-01', 700, true));
		await createPqpActivity(db, {
			activityDate: '2099-04-01',
			description: 'Fictional partner flight GRU-JNB',
			pqpTenths: 333,
			pqf: true,
			annualRecurring: false
		});
		const report = await getYearReport(db, 2099, { today: TODAY, years: YEARS });
		expect(report?.totals.activity).toEqual({ pqpTenths: 333, pqf: 1, rows: 1 });
		expect(report?.totals.flownAndActivity.pqf).toBe(2);
		expect(report?.totals.all.pqf).toBe(3);
		expect(report?.flownTiers[0].combined?.pqf.difference).toBe(-8);
		expect(report?.tiers[0].combined?.pqf.difference).toBe(-7);
	});

	it('gives the same totals, standings and pace whether or not a row is annual recurring', async () => {
		await seed();
		const options = { today: TODAY, years: YEARS };
		const before = [await getYearReport(db, 2099, options), await listYearReports(db, options)];
		const marked = await db.prepare('UPDATE pqp_activity SET annual_recurring = 1').run();
		expect(marked.meta.changes).toBeGreaterThan(0);
		expect([await getYearReport(db, 2099, options), await listYearReports(db, options)]).toEqual(
			before
		);
	});

	it('dates the pace by the latest flight of the year, a booked one included', async () => {
		await seed();
		const report = await getYearReport(db, 2099, { today: TODAY, years: YEARS });
		// 2099-09-01, booked, is day 244 of 365.
		expect(report?.pace).toMatchObject({
			date: '2099-09-01',
			basis: 'latestFlight',
			dayOfYear: 244,
			daysInYear: 365,
			percentOfYear: 67
		});
		expect(report?.pace?.tiers.map((tier) => tier.state)).toEqual(['met', 'projected']);
	});

	it('gives a pace only to a year that is not over and has thresholds', async () => {
		await seed();
		const reports = await listYearReports(db, { today: TODAY, years: YEARS });
		expect(reports.map((report) => [report.year, report.pace === null])).toEqual([
			// Not started, and no flight in it.
			[2101, true],
			// No thresholds.
			[2100, true],
			[2099, false],
			// Over, and no thresholds.
			[2098, true]
		]);
		await createFlight(db, flight('2101-04-10', 100, true));
		const later = await getYearReport(db, 2101, { today: TODAY, years: YEARS });
		expect(later?.pace).toMatchObject({ date: '2101-04-10', basis: 'latestFlight' });
		const over = await getYearReport(db, 2099, { today: '2100-01-01', years: YEARS });
		expect(over?.pace).toBeNull();
	});

	it('gives null for a year with nothing', async () => {
		await seed();
		expect(await getYearReport(db, 2097, { today: TODAY, years: YEARS })).toBeNull();
		expect(await getYearReport(db, 2102, { today: TODAY, years: YEARS })).toBeNull();
	});
});

describe('yearReportJson', () => {
	it('gives PQP as numbers of PQP, and every field by name', async () => {
		await seed();
		const report = await getYearReport(db, 2099, { today: TODAY, years: YEARS });
		if (report === null) throw new Error('2099 has no report.');
		const body = yearReportJson(report);
		expect(Object.keys(body)).toEqual([
			'activityYear',
			'asOf',
			'thresholds',
			'totals',
			'tiers',
			'flownTiers',
			'pace'
		]);
		expect(body.activityYear).toBe(2099);
		expect(body.asOf).toBe(TODAY);
		expect(body.totals).toEqual({
			flown: { pqp: 800, pqf: 1, flights: 2, unitedFlights: 2 },
			booked: { pqp: 700, pqf: 1, flights: 1, unitedFlights: 1 },
			flights: { pqp: 1500, pqf: 2, flights: 3, unitedFlights: 3 },
			activity: { pqp: 17.5, pqf: 0, rows: 2 },
			flownAndActivity: { pqp: 817.5, pqf: 1, unitedFlights: 2 },
			all: { pqp: 1517.5, pqf: 2, unitedFlights: 3 }
		});
		expect(body.tiers[0]).toEqual({
			tier: 'silver',
			name: 'Silver',
			met: true,
			path: 'pqp',
			pqp: { required: 1000, difference: 517.5, met: true },
			combined: {
				pqp: { required: 800, difference: 717.5, met: true },
				pqf: { required: 10, difference: -8, met: false }
			},
			unitedFlights: { required: 2, difference: 1, met: true }
		});
		expect(body.tiers[1].combined).toBeNull();
		expect(body.flownTiers[0]).toMatchObject({
			met: false,
			path: null,
			pqp: { required: 1000, difference: -182.5, met: false }
		});
	});

	it('gives the pace with PQP as numbers of PQP', async () => {
		await seed();
		const report = await getYearReport(db, 2099, { today: TODAY, years: YEARS });
		if (report === null) throw new Error('2099 has no report.');
		expect(yearReportJson(report).pace).toEqual({
			date: '2099-09-01',
			basis: 'latestFlight',
			dayOfYear: 244,
			daysInYear: 365,
			percentOfYear: 67,
			tiers: [
				{
					tier: 'silver',
					name: 'Silver',
					state: 'met',
					path: 'pqp',
					// The rows before September 1 add up to 812.5, and that day’s flight of 700 meets it. It
					// is booked, so the date is after today.
					metDate: '2099-09-01',
					marginPercent: 51,
					pqp: 1517.5,
					threshold: 1000,
					unitedFlights: { count: 3, required: 2, needed: 0 },
					projection: null
				},
				{
					tier: 'gold',
					name: 'Gold',
					state: 'projected',
					path: null,
					metDate: null,
					marginPercent: 13,
					pqp: 1517.5,
					threshold: 2000,
					unitedFlights: { count: 3, required: 3, needed: 0 },
					// 1,517.5 x 365 / 244 is 2,270.03, behind 120% of 2,000. It reaches 2,000 on day
					// 2,000 x 244 / 1,517.5 = 321.6, rounded up to 322: November 18. The rate is
					// 2,270.03 / 2,000 = 1.135, rounded down.
					projection: {
						rate: 1.13,
						percentOfThreshold: 75,
						yearEnd: 2270,
						onPace: false,
						reachDate: '2099-11-18',
						reachMonth: 11,
						shortfall: null
					}
				}
			]
		});
	});

	it('gives a shortfall as a number of PQP, and the rate of a year not yet started', async () => {
		await createFlight(db, flight('2101-04-10', 100, true));
		const report = await getYearReport(db, 2101, { today: TODAY, years: YEARS });
		if (report === null) throw new Error('2101 has no report.');
		// 2101-04-10 is day 100 of 365, so 100 PQP is 365 at December 31: a rate of 0.365 for
		// Silver and 0.1825 for Gold, each rounded down.
		expect(yearReportJson(report).pace?.tiers.map((tier) => tier.projection)).toEqual([
			{
				rate: 0.36,
				percentOfThreshold: 10,
				yearEnd: 365,
				onPace: false,
				reachDate: null,
				reachMonth: null,
				shortfall: 635
			},
			{
				rate: 0.18,
				percentOfThreshold: 5,
				yearEnd: 365,
				onPace: false,
				reachDate: null,
				reachMonth: null,
				shortfall: 1635
			}
		]);
	});

	it('gives a year with no entry null thresholds', async () => {
		await seed();
		const report = await getYearReport(db, 2100, { today: TODAY, years: YEARS });
		if (report === null) throw new Error('2100 has no report.');
		expect(yearReportJson(report)).toMatchObject({
			thresholds: null,
			tiers: [],
			flownTiers: [],
			pace: null
		});
	});
});
