import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Cabin } from '#lib/flight-format.ts';
import { validateQualificationYears, type QualificationYear } from '#lib/qualification-years.ts';
import { typicalTrips } from '#lib/trips.ts';
import { createFlight, type FlightInput } from './flights.ts';
import { createPqpActivity, type PqpActivityInput } from './pqp-activity.ts';
import { startTestDb, type TestDb } from './test-support/miniflare-d1.ts';
import { getYearReport, listYearReports, readRows, todayUtc, yearReportJson } from './years.ts';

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

function activity(
	activityDate: string,
	pqpTenths: number,
	annualRecurring = false,
	description = 'Fictional seat purchase'
): PqpActivityInput {
	return {
		activityDate,
		description,
		pqpTenths,
		pqf: false,
		annualRecurring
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

	it('leaves annual recurring activity out of the projection, and counts it everywhere else', async () => {
		await seed();
		const options = { today: TODAY, years: YEARS };
		const before = await getYearReport(db, 2099, options);
		expect(before?.pace?.estimate.activity).toEqual({ pqpTenths: 50, monthsTenths: 65 });
		const marked = await db.prepare('UPDATE pqp_activity SET annual_recurring = 1').run();
		expect(marked.meta.changes).toBeGreaterThan(0);

		const after = await getYearReport(db, 2099, options);
		expect(after?.pace?.estimate).toEqual({
			...before?.pace?.estimate,
			activity: null,
			yearEndTenths: (before?.pace?.estimate.yearEndTenths ?? 0) - 50
		});
		expect({ ...after, pace: null }).toEqual({ ...before, pace: null });
		expect(await listYearReports(db, options)).toContainEqual(after);
	});

	it('projects from the last 12 months, the year before among them', async () => {
		const today = '2099-01-20';
		// A year of 365 days ends today, so its first day is 2098-01-21, and the day before is out.
		await createFlight(db, flight('2098-01-20', 5000, true));
		await createFlight(db, flight('2098-01-21', 365, true));
		await createPqpActivity(db, activity('2098-01-20', 90_000));
		await createPqpActivity(db, activity('2098-12-31', 3650));
		const options = { today, years: YEARS };
		const report = await getYearReport(db, 2099, options);
		// 345 of 365 days are left, at 1 PQP a day of each.
		expect(report?.pace?.estimate).toEqual({
			currentTenths: 0,
			flights: { pqpTenths: 3450, monthsTenths: 113 },
			activity: { pqpTenths: 3450, monthsTenths: 113 },
			yearEndTenths: 6900
		});
		expect(report?.pace?.tiers.map((tier) => tier.state)).toEqual(['projected', 'projected']);
		expect(report?.totals.all.pqpTenths).toBe(0);
		expect(await listYearReports(db, options)).toContainEqual(report);
	});

	describe('with Economy Plus seat purchases', () => {
		/** Every year's report from the list, each checked to be the one that its own read gives. */
		async function reportsOn(today: string) {
			const options = { today, years: YEARS };
			const listed = await listYearReports(db, options);
			for (const report of listed) {
				expect(await getYearReport(db, report.year, options), `${report.year}`).toEqual(report);
			}
			return new Map(listed.map((report) => [report.year, report]));
		}

		/**
		 * The reports of a day before and after a row of `date` is named as the subscription. Nothing else
		 * of the row changes, so only the rule can change a report.
		 */
		async function beforeAndAfter(date: string, today: string) {
			await createPqpActivity(db, activity(date, 700, true, 'Fictional words'));
			const before = await reportsOn(today);
			const named = await db
				.prepare('UPDATE pqp_activity SET description = ? WHERE description = ?')
				.bind('Fictional words, Economy Plus Subscription', 'Fictional words')
				.run();
			expect(named.meta.changes).toBe(1);
			return { before, after: await reportsOn(today) };
		}

		beforeEach(async () => {
			await createFlight(db, flight('2099-03-01', 600, true));
			await createFlight(db, flight('2099-09-01', 700, true));
			await createFlight(db, flight('2101-04-10', 100, true));
			// Both are in the 12 months through `TODAY`, one of them in the year before.
			await createPqpActivity(db, activity('2099-06-01', 3650, false, 'Economy Plus'));
			await createPqpActivity(db, activity('2098-08-01', 3650, false, 'Economy Plus'));
		});

		it('projects none of them in a year with the subscription, and counts them everywhere else', async () => {
			// After today, so only a read of the whole year finds it.
			const { before, after } = await beforeAndAfter('2099-12-31', TODAY);
			const [was, is] = [before.get(2099), after.get(2099)];
			// 199 of 365 days are left, at 2 PQP a day.
			expect(was?.pace?.estimate.activity).toEqual({ pqpTenths: 3980, monthsTenths: 65 });
			expect(is?.pace?.estimate).toEqual({
				...was?.pace?.estimate,
				activity: null,
				yearEndTenths: (was?.pace?.estimate.yearEndTenths ?? 0) - 3980
			});
			expect({ ...is, pace: null }).toEqual({ ...was, pace: null });
			const shares = (report = is) =>
				report?.pace?.tiers.map((tier) => [tier.metDate, tier.bar?.flownOrBookedPercent]);
			expect(shares()).toEqual(shares(was));
			expect(shares()).toHaveLength(2);

			// The same day and the same 12 months, in a year without the subscription.
			expect(before.get(2101)?.pace?.estimate.activity?.pqpTenths).toBe(7300);
			expect(after.get(2101)).toEqual(before.get(2101));
		});

		it('projects them in a year whose last 12 months hold another year’s subscription', async () => {
			const { before, after } = await beforeAndAfter('2098-12-31', TODAY);
			expect(after.get(2099)?.pace?.estimate.activity?.pqpTenths).toBe(3980);
			expect(after).toEqual(before);
		});

		it('leaves a finished year as it was', async () => {
			const { before, after } = await beforeAndAfter('2099-02-01', '2100-01-01');
			expect(after.get(2099)?.pace).toBeNull();
			expect(after).toEqual(before);
		});

		it('gives no description in the API’s answer', async () => {
			const { after } = await beforeAndAfter('2099-02-01', TODAY);
			const answer = JSON.stringify([...after.values()].map(yearReportJson));
			expect(answer).toContain('"activity":null');
			expect(answer).not.toMatch(/description|economy|fictional words/i);
		});
	});

	it('gives the list’s report of every year, on days all through the years it has', async () => {
		await seed();
		await createFlight(db, flight('2101-04-10', 100, true));
		await createFlight(db, flight('2098-08-20', 333, true));
		await createPqpActivity(db, activity('2098-07-07', 4321));
		await createPqpActivity(db, activity('2100-07-07', 999, true));
		let paced = 0;
		for (const today of [
			'2098-12-31',
			'2099-01-01',
			'2099-02-28',
			TODAY,
			'2099-12-31',
			'2100-01-01',
			'2100-08-08',
			'2101-01-01',
			'2101-12-31',
			'2102-01-01'
		]) {
			const options = { today, years: YEARS };
			const listed = await listYearReports(db, options);
			expect(listed.map((report) => report.year)).toEqual([2101, 2100, 2099, 2098]);
			for (const report of listed) {
				expect(await getYearReport(db, report.year, options), `${report.year}, ${today}`).toEqual(
					report
				);
				if (report.pace !== null) paced += 1;
			}
		}
		// 2099 on the five days through its end, and 2101 on every day but the last.
		expect(paced).toBe(14);
	});

	it('reads every flight of the year for its projection, however far after today', async () => {
		// One PQP a day in the last 12 months. 2099-06-15 leaves 199 of 365 days, and 2099-12-11 leaves 20.
		await createFlight(db, flight('2099-03-01', 365, true));
		const options = { today: TODAY, years: YEARS };
		/** The estimate of a year, the same from the list and from the year's own read. */
		const estimateOf = async (year: number) => {
			const report = await getYearReport(db, year, options);
			expect(await listYearReports(db, options)).toContainEqual(report);
			return report?.pace?.estimate;
		};
		expect(await estimateOf(2099)).toEqual({
			currentTenths: 3650,
			flights: { pqpTenths: 1990, monthsTenths: 65 },
			activity: null,
			yearEndTenths: 5640
		});

		// Two small flights, one near and one late, take nothing off the estimate.
		await createFlight(db, flight('2099-07-01', 5, true));
		await createFlight(db, flight('2099-12-11', 20, true));
		expect(await estimateOf(2099)).toEqual({
			currentTenths: 3900,
			flights: { pqpTenths: 1740, monthsTenths: 65 },
			activity: null,
			yearEndTenths: 5640
		});

		// 2101 begins more than a year after the last 12 months, and its flights are read all the same.
		await createFlight(db, flight('2101-01-31', 1, true));
		await createFlight(db, flight('2101-12-31', 4, true));
		expect(await estimateOf(2101)).toEqual({
			currentTenths: 50,
			flights: { pqpTenths: 3600, monthsTenths: 120 },
			activity: null,
			yearEndTenths: 3650
		});
	});

	describe('with trips to book', () => {
		/** A flight from its route, such as `NRT-CDG`, in a cabin. */
		function leg(
			departureDate: string,
			route: string,
			pqp: number,
			cabin: Cabin | null = null
		): FlightInput {
			const [origin, destination] = route.split('-');
			return { ...flight(departureDate, pqp, true), origin, destination, cabin };
		}

		// Trips of 710 PQP in first, 1,450 in business and 90 in economy, long before any 12 months that
		// a test below projects from, and one in first that is booked.
		const TRIPS = [
			leg('2091-02-03', 'NRT-CDG', 400, 'first'),
			leg('2091-02-09', 'CDG-NRT', 310, 'economy'),
			leg('2092-05-04', 'NRT-SYD', 700, 'business'),
			leg('2092-05-17', 'SYD-NRT', 750, 'business'),
			leg('2093-07-07', 'NRT-GRU', 45, 'economy'),
			leg('2093-07-21', 'GRU-NRT', 45, 'economy'),
			leg('2099-08-08', 'NRT-JNB', 100, 'first'),
			leg('2099-08-28', 'JNB-NRT', 110, 'first')
		];

		beforeEach(async () => {
			for (const each of TRIPS) await createFlight(db, each);
			await createPqpActivity(db, activity('2099-02-01', 125));
		});

		it('finds them in every flight of every year, in the list and in a year’s own read', async () => {
			const options = { today: TODAY, years: YEARS };
			const report = await getYearReport(db, 2099, options);
			// 222.5 PQP so far, and 199 of 365 days of 12.5 is 6, rounded down. So 1,200 - 222.5 - 6 is
			// 971.5, and 2,400 less the same is 2,171.5.
			expect(report?.pace?.estimate).toMatchObject({
				currentTenths: 2225,
				activity: { pqpTenths: 60 }
			});
			// No flight has a typed price, so each has its PQP as an estimate, and the trips cost their
			// PQP in dollars.
			expect(report?.pace?.tiers.map((tier) => tier.toBook)).toEqual([
				{
					pqpTenths: 9720,
					cabins: [
						{ cabin: 'first', trips: 2, typicalPqp: 710, cost: 1420 },
						{ cabin: 'business', trips: 1, typicalPqp: 1450, cost: 1450 }
					]
				},
				{
					pqpTenths: 21_720,
					cabins: [
						{ cabin: 'first', trips: 4, typicalPqp: 710, cost: 2840 },
						{ cabin: 'business', trips: 2, typicalPqp: 1450, cost: 2900 }
					]
				}
			]);
			expect(await listYearReports(db, options)).toContainEqual(report);
		});

		it('gives the same from both reads on every kind of day, and for every year', async () => {
			await createFlight(db, leg('2101-04-10', 'NRT-MEL', 50, 'premium_economy'));
			const seen = new Set<string>();
			for (const today of [
				'2091-02-05',
				'2092-12-31',
				'2099-01-01',
				TODAY,
				// The last day before the booked trip is past, and the day it is.
				'2099-08-27',
				'2099-08-28',
				'2100-06-01',
				'2101-04-10'
			]) {
				const options = { today, years: YEARS };
				const listed = await listYearReports(db, options);
				expect(listed).toHaveLength(5);
				for (const report of listed) {
					const at = `${report.year}, ${today}`;
					expect(await getYearReport(db, report.year, options), at).toEqual(report);
					for (const tier of report.pace?.tiers ?? []) {
						if (tier.state !== 'noPqp' && tier.projection?.onPace !== false) continue;
						const typical = tier.toBook?.cabins.map((each) => each.typicalPqp).join() ?? 'none';
						seen.add(`${today} ${typical}`);
					}
				}
			}
			// The trips follow the day, and not the year: none is past on the first, and the booked ones
			// count from their last flight.
			expect([...seen]).toEqual([
				'2091-02-05 none',
				'2092-12-31 710,1450',
				'2099-01-01 710,1450',
				'2099-06-15 710,1450',
				'2099-08-27 710,1450',
				'2099-08-28 460,1450',
				'2100-06-01 460,1450',
				'2101-04-10 50,460,1450'
			]);
		});

		it('gives the same chances, range and what-ifs from both reads, in the same JSON', async () => {
			let simulated = 0;
			for (const today of ['2099-01-01', TODAY, '2099-08-28', '2099-12-31']) {
				const options = { today, years: YEARS };
				for (const listed of await listYearReports(db, options)) {
					const one = await getYearReport(db, listed.year, options);
					expect(one, `${listed.year}, ${today}`).toEqual(listed);
					expect(one && yearReportJson(one)).toEqual(yearReportJson(listed));
					if (listed.pace?.range) simulated += 1;
				}
			}
			// 2099 on each of the four days. What it gives is below.
			expect(simulated).toBe(4);
			const report = await getYearReport(db, 2099, { today: TODAY, years: YEARS });
			const pace = report && yearReportJson(report).pace;
			expect(pace?.tiers.map(({ chancePercent }) => chancePercent)).toEqual([
				expect.any(Number),
				expect.any(Number)
			]);
			expect(pace?.range).toEqual({
				low: expect.any(Number) as number,
				high: expect.any(Number) as number
			});
			expect(pace?.whatIfs).toEqual([
				{ cabin: 'first', tiers: expect.any(Array) as unknown[] },
				{ cabin: 'business', tiers: expect.any(Array) as unknown[] }
			]);
		});

		it('gives a range and no chance or what-if on December 31, and nothing once it is over', async () => {
			const last = await getYearReport(db, 2099, { today: '2099-12-31', years: YEARS });
			const pace = last && yearReportJson(last).pace;
			expect([pace?.estimate.flights, pace?.estimate.activity]).toEqual([null, null]);
			expect(pace?.tiers.map(({ chancePercent }) => chancePercent)).toEqual([null, null]);
			// 2099's trip of 210 PQP and its 12.5 of activity, 222.5, rounded down to a whole 100.
			expect(pace?.range).toEqual({ low: 200, high: 200 });
			expect(pace?.whatIfs).toBeNull();
			const over = await getYearReport(db, 2099, { today: '2100-01-01', years: YEARS });
			expect(over && yearReportJson(over).pace).toBeNull();
		});

		it('gives the PQP and the trips by cabin in the JSON, and no trip, airport or date', async () => {
			const options = { today: TODAY, years: YEARS };
			const reports = await listYearReports(db, options);
			const bodies = reports.map(yearReportJson);
			const body = bodies.find((each) => each.activityYear === 2099);
			expect(body?.pace?.tiers[0]).toEqual({
				tier: 'silver',
				name: 'Silver',
				state: 'projected',
				metDate: null,
				marginPercent: expect.any(Number) as number,
				projection: expect.objectContaining({ onPace: false }) as object,
				bar: expect.objectContaining({ threshold: 1000, safe: 1200 }) as object,
				toBook: {
					pqp: 972,
					cabins: [
						{ cabin: 'first', trips: 2, typicalPqp: 710, cost: 1420 },
						{ cabin: 'business', trips: 1, typicalPqp: 1450, cost: 1450 }
					]
				},
				chancePercent: expect.any(Number) as number
			});
			expect(body?.pace?.range).toEqual({
				low: expect.any(Number) as number,
				high: expect.any(Number) as number
			});
			expect(body?.pace?.whatIfs?.map(({ cabin }) => cabin)).toEqual(['first', 'business']);
			// What the rest of this test rests on: the trips are of these rows.
			expect(typicalTrips(TODAY, TRIPS)).toHaveLength(2);
			const text = JSON.stringify(bodies);
			for (const { origin, destination, departureDate } of TRIPS) {
				for (const secret of [origin, destination, departureDate]) {
					expect(text, secret).not.toContain(secret);
				}
			}
			expect(text).not.toMatch(/economy|origin|destination|departure|flightNumber/i);
		});
	});

	it('gives a year with nothing null, though the last 12 months have rows', async () => {
		await seed();
		// 2100-06-15 has rows of 2099 and 2100 behind it, and 2097 and 2102 have none.
		for (const year of [2097, 2102]) {
			expect(await getYearReport(db, year, { today: '2100-06-15', years: YEARS })).toBeNull();
		}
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
		expect(later?.pace?.estimate.currentTenths).toBe(1000);
		const over = await getYearReport(db, 2099, { today: '2100-01-01', years: YEARS });
		expect(over?.pace).toBeNull();
	});

	it('gives null for a year with nothing', async () => {
		await seed();
		expect(await getYearReport(db, 2097, { today: TODAY, years: YEARS })).toBeNull();
		expect(await getYearReport(db, 2102, { today: TODAY, years: YEARS })).toBeNull();
	});
});

describe('a read of the years', () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	const reads = {
		list: (database: D1Database) => listYearReports(database, { years: YEARS }),
		'one year': async (database: D1Database) => [
			await getYearReport(database, 2099, { years: YEARS })
		]
	};

	it.each(Object.entries(reads))(
		'takes one batch and one today for the %s, though midnight passes while it runs',
		async (_, read) => {
			await seed();
			vi.useFakeTimers({ toFake: ['Date'], now: new Date('2099-06-15T23:59:59.999Z') });
			const before = await read(db);
			expect(before[0]?.asOf).toBe('2099-06-15');

			// The clock reaches the next day as soon as the read first touches the database.
			const batches: number[] = [];
			const slow = {
				prepare: (sql: string) => {
					vi.setSystemTime(new Date('2099-06-16T00:00:00.000Z'));
					return db.prepare(sql);
				},
				batch: (statements: D1PreparedStatement[]) => {
					batches.push(statements.length);
					return db.batch(statements);
				}
			} as unknown as D1Database;
			expect(await read(slow)).toEqual(before);
			expect(batches).toEqual([2]);
			expect((await read(db))[0]?.asOf).toBe('2099-06-16');
		}
	);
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
			'pace',
			'flightCosts'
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
			// 800 PQP flown in the last 12 months, for the 121 days after the booked flight of September 1,
			// is 265.2, and 11 of activity, for the 199 days after today, is 5.99. Each is rounded down.
			estimate: {
				current: 1517.5,
				flights: { pqp: 265, months: 3.9 },
				activity: { pqp: 5, months: 6.5 },
				yearEnd: 1787.5
			},
			tiers: [
				{
					tier: 'silver',
					name: 'Silver',
					state: 'met',
					// The rows before September 1 add up to 812.5, and that day’s flight of 700 meets it. It
					// is booked, so the date is after today.
					metDate: '2099-09-01',
					marginPercent: 51,
					projection: null,
					bar: { threshold: 1000, safe: 1200, flownOrBookedPercent: 151, projectedPercent: 178 },
					toBook: null,
					// A met tier has no chance.
					chancePercent: null
				},
				{
					tier: 'gold',
					name: 'Gold',
					state: 'projected',
					metDate: null,
					marginPercent: -11,
					// 1,787.5 of 2,000 is 0.893, rounded down.
					projection: { rate: 0.89, onPace: false },
					bar: { threshold: 2000, safe: 2400, flownOrBookedPercent: 75, projectedPercent: 89 },
					// No flight of the seed has a cabin, so there is no past trip to go by.
					toBook: null,
					// The simulation draws the rest of June and July to December from the last 12 months
					// alone, which have no flight in them and the row of -1.5 on December 31, so every run
					// ends at 1,516, short of 2,000.
					chancePercent: 0
				}
			],
			// 1,516 rounded down to a whole 100.
			range: { low: 1500, high: 1500 },
			// No past trip, so no cabin.
			whatIfs: []
		});
	});

	it('gives null for each line with nothing to project, and for the bar’s projected share', async () => {
		await createFlight(db, flight('2101-04-10', 100, true));
		const report = await getYearReport(db, 2101, { today: TODAY, years: YEARS });
		if (report === null) throw new Error('2101 has no report.');
		const { pace } = yearReportJson(report);
		expect(pace?.estimate).toEqual({ current: 100, flights: null, activity: null, yearEnd: 100 });
		// No flight is flown yet, so there is no history to simulate from either.
		expect(pace?.tiers.map(({ chancePercent }) => chancePercent)).toEqual([null, null]);
		expect([pace?.range, pace?.whatIfs]).toEqual([null, null]);
		expect(pace?.tiers.map(({ projection, bar }) => [projection, bar])).toEqual([
			[
				{ rate: 0.1, onPace: false },
				{ threshold: 1000, safe: 1200, flownOrBookedPercent: 10, projectedPercent: null }
			],
			[
				{ rate: 0.05, onPace: false },
				{ threshold: 2000, safe: 2400, flownOrBookedPercent: 5, projectedPercent: null }
			]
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

describe('the price of each flight a report reads (card #178)', () => {
	it('gives each flight its share of its ticket, its typed price or an estimate, from every flight', async () => {
		const ticket = 'bbbbbbbb-0000-4000-8000-00000000000b';
		const a = await createFlight(db, flight('2099-03-01', 300, true));
		const b = await createFlight(db, { ...flight('2101-07-01', 100, true), flightNumber: 99 });
		await createFlight(db, { ...flight('2099-04-01', 10, false), priceCents: 777 });
		await createFlight(db, flight('2099-05-01', 0, false));
		await db.batch([
			db.prepare('INSERT INTO tickets (uuid, airfare_cents) VALUES (?, ?)').bind(ticket, 1001),
			db.prepare('UPDATE flights SET ticket_id = ? WHERE uuid IN (?, ?)').bind(ticket, a, b)
		]);
		const { flights } = await readRows(db, TODAY);
		expect(
			[...flights]
				.sort((x, y) => x.departureDate.localeCompare(y.departureDate))
				.map((each) => [each.departureDate, each.price])
		).toEqual([
			['2099-03-01', { cents: 750, source: 'ticket' }],
			['2099-04-01', { cents: 777, source: 'typed' }],
			['2099-05-01', null],
			['2101-07-01', { cents: 251, source: 'ticket' }]
		]);
		// A report's JSON gives no flight's price, only the flight costs' figures and counts.
		const report = await getYearReport(db, 2099, { today: TODAY, years: YEARS });
		const text = JSON.stringify(yearReportJson(report!));
		expect(text).not.toMatch(/"price(Cents)?"|"cents"|ticket|"source":"(typed|estimate)"/i);
		for (const cents of [750, 777, 251]) expect(text).not.toContain(String(cents));
	});
});

describe('the flight costs of each year (card #183)', () => {
	/** A flight between two real airports, 1,842 miles apart, in a cabin, with a typed price or none. */
	function costed(
		departureDate: string,
		pqp: number,
		cabin: Cabin | null,
		priceCents: number | null
	): FlightInput {
		return { ...flight(departureDate, pqp, true), cabin, priceCents };
	}

	it('gives a year’s flights, flown and booked, as all flights and by cabin, and no economy', async () => {
		for (const each of [
			costed('2099-02-10', 1500, 'first', 123_400),
			// Booked after today, with no typed price, so it has an estimate of its PQP.
			costed('2099-07-20', 800, 'first', null),
			costed('2099-04-05', 600, 'premium_economy', 45_600),
			costed('2099-05-05', 200, 'economy', 20_000),
			// No price and no PQP, so no estimate either.
			costed('2099-05-06', 0, null, null),
			// Other years, which the year's costs leave out.
			costed('2098-03-03', 1000, 'first', 50_000),
			costed('2100-01-10', 300, 'first', 99_900)
		]) {
			await createFlight(db, each);
		}
		const options = { today: TODAY, years: YEARS };
		const report = await getYearReport(db, 2099, options);
		// 2,300 PQP over $1,890.00 of real prices is 1.2169; $2,690.00 of prices, the estimate's
		// included, over four flights of 1,842 miles is 36.5 cents a mile; and 3,100 PQP over five
		// flights is 620. Economy Plus: 600 over $456.00 is 1.3157, and $456.00 over 1,842 miles is
		// 24.8 cents. First: 1,500 over $1,234.00 is 1.2155, $2,034.00 over 3,684 miles is 55.2 cents,
		// and 2,300 over two flights is 1,150.
		expect(report && yearReportJson(report).flightCosts).toEqual({
			all: {
				pqpPerDollarHundredths: 121,
				centsPerMile: 37,
				pqpPerFlight: 620,
				flights: 5,
				priced: 3,
				estimated: 1
			},
			cabins: [
				{
					cabin: 'premium_economy',
					pqpPerDollarHundredths: 131,
					centsPerMile: 25,
					pqpPerFlight: 600,
					flights: 1,
					priced: 1,
					estimated: 0
				},
				{
					cabin: 'first',
					pqpPerDollarHundredths: 121,
					centsPerMile: 56,
					pqpPerFlight: 1150,
					flights: 2,
					priced: 1,
					estimated: 1
				}
			]
		});
		expect(report?.flightCosts?.all.flights).toBe(report?.totals.flights.flights);
		const listed = (await listYearReports(db, options)).find(({ year }) => year === 2099);
		expect(listed && yearReportJson(listed)).toEqual(report && yearReportJson(report));
	});

	it('costs the trips to book from every year’s flights in the cabin, estimates counted', async () => {
		// First: 2,000 PQP for $1,000.00 in 2099, an estimate of 1,000 PQP in 2100, and 600 PQP for
		// $3,000.00 in 2101, which is 3,600 PQP over $5,000.00 in all, or 0.72 PQP a dollar. The typical
		// trip is the middle one, 1,000 PQP.
		for (const each of [
			costed('2099-02-10', 2000, 'first', 100_000),
			costed('2100-02-10', 1000, 'first', null),
			costed('2101-01-10', 600, 'first', 300_000)
		]) {
			await createFlight(db, each);
		}
		const options = { today: '2101-03-01', years: YEARS };
		const report = await getYearReport(db, 2101, options);
		// Silver has 1,200 - 600 to book, one trip, and Gold 2,400 - 600, two. One trip of 1,000 PQP at
		// 0.72 PQP a dollar is $1,388.89, which rounds up to $1,390. At 2101's own 0.2 it would be $5,000,
		// and at the real prices alone, 0.65, $1,540.
		expect(report?.pace?.tiers.map(({ toBook }) => toBook?.cabins)).toEqual([
			[{ cabin: 'first', trips: 1, typicalPqp: 1000, cost: 1390 }],
			[{ cabin: 'first', trips: 2, typicalPqp: 1000, cost: 2780 }]
		]);
		expect(report && yearReportJson(report).pace?.tiers[0].toBook?.cabins).toEqual([
			{ cabin: 'first', trips: 1, typicalPqp: 1000, cost: 1390 }
		]);
		const listed = (await listYearReports(db, options)).find(({ year }) => year === 2101);
		expect(listed).toEqual(report);
	});

	it('gives a cost of null for a cabin with no flight with a price, and a year with none priced', async () => {
		// A trip home and back, from ATL, first in the alphabet of the two, whose best cabin is First, on
		// a First flight of no PQP and no price, so that First has a typical trip of 500 PQP and no price
		// to cost it at.
		await createFlight(db, {
			...costed('2099-02-10', 500, 'economy', null),
			origin: 'ATL',
			destination: 'SFO'
		});
		await createFlight(db, {
			...costed('2099-02-14', 0, 'first', null),
			origin: 'SFO',
			destination: 'ATL'
		});
		const report = await getYearReport(db, 2099, { today: TODAY, years: YEARS });
		expect(report?.pace?.tiers.map(({ toBook }) => toBook?.cabins)).toEqual([
			[{ cabin: 'first', trips: 2, typicalPqp: 500, cost: null }],
			[{ cabin: 'first', trips: 4, typicalPqp: 500, cost: null }]
		]);
		// The economy flight has an estimate, and the First one nothing, so First is not listed. $500.00
		// over 2,134 miles is 23.4 cents a mile.
		expect(report && yearReportJson(report).flightCosts).toEqual({
			all: {
				pqpPerDollarHundredths: null,
				centsPerMile: 24,
				pqpPerFlight: 250,
				flights: 2,
				priced: 0,
				estimated: 1
			},
			cabins: []
		});
	});

	it('gives every figure null for a year whose flights have no price and no PQP', async () => {
		await createFlight(db, costed('2099-02-10', 0, 'first', null));
		const report = await getYearReport(db, 2099, { today: TODAY, years: YEARS });
		expect(report && yearReportJson(report).flightCosts).toEqual({
			all: {
				pqpPerDollarHundredths: null,
				centsPerMile: null,
				pqpPerFlight: 0,
				flights: 1,
				priced: 0,
				estimated: 0
			},
			cabins: []
		});
	});
});
