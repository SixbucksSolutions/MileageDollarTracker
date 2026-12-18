import { describe, expect, it } from 'vitest';
import { dateOfDay } from './calendar-date.ts';
import { yearPace, type PaceRows } from './pace.ts';
import type { TypicalTrip } from './trips.ts';
import {
	validateQualificationYears,
	type QualificationYear,
	type TierThresholds
} from './qualification-years.ts';
import {
	yearReport,
	type StandingActivity,
	type StandingFlight,
	type YearReport
} from './year-standing.ts';

// Every row and threshold here is fictional: dates far in the future and made-up values. 2096 is a
// leap year, and 2097 to 2101 are common years. 2100 has no thresholds. Those of 2098 are not whole
// hundreds of PQP, so that a share and a Safe PQP have something to round there. The estimate's own
// rules are tested in `estimate.spec.ts`, and here only what the pace makes of it.

/** A tier's thresholds as the file gives them, which leaves out a combined path that a tier lacks. */
type FileTier = Omit<TierThresholds, 'combined'> & Partial<Pick<TierThresholds, 'combined'>>;

/** The entry of a fictional year with the thresholds of Silver and Gold. */
function entryWith(activityYear: number, silver: FileTier, gold: FileTier): QualificationYear {
	const check = validateQualificationYears({
		years: [
			{
				activityYear,
				statusYear: activityYear + 1,
				source: 'https://example.com/fictional-thresholds',
				checked: '2099-01-01',
				tiers: { silver, gold }
			}
		]
	});
	if (!check.ok) throw new Error(check.errors.join('\n'));
	return check.years[0];
}

const YEARS = [2096, 2098, 2099, 2101].map((year) =>
	entryWith(
		year,
		{
			pqp: year === 2098 ? 1001 : 1000,
			combined: { pqp: 800, pqf: 10 },
			unitedFlights: 2
		},
		{ pqp: year === 2098 ? 2003 : 2000, unitedFlights: 3 }
	)
);

function entryOf(year: number): QualificationYear | null {
	return YEARS.find((entry) => entry.activityYear === year) ?? null;
}

function flight(departureDate: string, pqp: number, pqf = false): StandingFlight {
	return { departureDate, pqp, pqf };
}

function activity(
	date: string,
	pqpTenths: number,
	pqf = 0,
	annualRecurring = false
): StandingActivity {
	return { date, description: 'Fictional activity', pqpTenths, pqf, annualRecurring };
}

function paceOf(
	year: number,
	today: string,
	flights: StandingFlight[],
	rows: StandingActivity[] = []
) {
	return yearReport(year, flights, rows, entryOf(year), today).pace;
}

function tiersOf(
	year: number,
	today: string,
	flights: StandingFlight[],
	rows: StandingActivity[] = []
) {
	const pace = paceOf(year, today, flights, rows);
	if (pace === null) throw new Error(`${year} has no pace.`);
	return pace.tiers;
}

/** Each tier's pace with the path that met it, which the standing gives and the pace does not. */
function withPath(report: YearReport) {
	if (report.pace === null) throw new Error(`${report.year} has no pace.`);
	return report.pace.tiers.map((tier, index) => ({ ...tier, path: report.tiers[index].path }));
}

function tiersWithPath(
	year: number,
	today: string,
	flights: StandingFlight[],
	rows: StandingActivity[] = []
) {
	return withPath(yearReport(year, flights, rows, entryOf(year), today));
}

/**
 * Silver's and Gold's pace in a year with no flight whose estimate is exactly so many tenths of a PQP,
 * because all of it is annual recurring, which is projected no further.
 */
function estimated(yearEndTenths: number, year = 2099, today = MARCH_14) {
	return tiersOf(year, today, [], [activity(`${year}-01-02`, yearEndTenths, 0, true)]);
}

const NO_ROWS: PaceRows = { flights: [], activity: [] };

const MARCH_14 = '2099-03-14';
// Day 292 of 365, so 73 days, a fifth of the year or 2.4 months, are left after it.
const OCTOBER_19 = '2099-10-19';

describe('yearPace: which years have one', () => {
	it('gives the current year a pace, with rows and with none', () => {
		expect(paceOf(2099, MARCH_14, [flight('2099-02-01', 100)])).not.toBeNull();
		const empty = paceOf(2099, MARCH_14, []);
		expect(empty?.estimate).toEqual({
			currentTenths: 0,
			flights: null,
			activity: null,
			yearEndTenths: 0
		});
		expect(empty?.tiers.map((tier) => tier.state)).toEqual(['noPqp', 'noPqp']);
	});

	it('gives a year not yet started no pace until a flight is saved in it', () => {
		const history = [flight('2099-05-01', 365)];
		expect(paceOf(2101, '2099-06-15', [])).toBeNull();
		expect(paceOf(2101, '2099-06-15', history, [activity('2101-02-01', 500)])).toBeNull();
		expect(paceOf(2101, '2099-06-15', [...history, flight('2101-04-10', 100)])).not.toBeNull();
	});

	it('gives a year a pace through its December 31, and none once it is over', () => {
		const flights = [flight('2099-06-01', 500, true)];
		expect(paceOf(2099, '2099-12-31', flights)?.estimate.yearEndTenths).toBe(5000);
		expect(paceOf(2099, '2100-01-01', flights)).toBeNull();
		expect(paceOf(2096, '2099-06-15', [flight('2096-06-01', 100)])).toBeNull();
	});

	it('gives a year with no thresholds no pace', () => {
		expect(paceOf(2100, '2100-06-01', [flight('2100-02-01', 100)])).toBeNull();
	});

	it('gives a report with no rows the pace that the report carries', () => {
		const report = yearReport(2099, [], [], entryOf(2099), MARCH_14);
		expect(yearPace(report, NO_ROWS, [], [])).toEqual(report.pace);
	});
});

describe('yearPace: the estimate', () => {
	it('adds what the last 12 months project for flights and for activity to the current total', () => {
		const pace = paceOf(
			2099,
			OCTOBER_19,
			[flight('2099-02-01', 600), flight('2099-08-02', 400)],
			[activity('2099-03-05', 2000), activity('2099-06-05', 505)]
		);
		// A fifth of 1,000 PQP, and a fifth of 250.5 rounded down.
		expect(pace?.estimate).toEqual({
			currentTenths: 12_505,
			flights: { pqpTenths: 2000, monthsTenths: 24 },
			activity: { pqpTenths: 500, monthsTenths: 24 },
			yearEndTenths: 15_005
		});
	});

	it('counts rows of the year before in the rates and not in the year', () => {
		// 2099-01-01 leaves 364 of 365 days. Each row is one PQP a day of the year before.
		const flights = [flight('2098-06-01', 365, true)];
		const rows = [activity('2098-07-01', 3650, 1)];
		const pace = paceOf(2099, '2099-01-01', flights, rows);
		expect(pace?.estimate).toEqual({
			currentTenths: 0,
			flights: { pqpTenths: 3640, monthsTenths: 119 },
			activity: { pqpTenths: 3640, monthsTenths: 119 },
			yearEndTenths: 7280
		});
		// A year just begun with no PQP of its own is projected.
		expect(pace?.tiers).toMatchObject([
			{ state: 'projected', projection: { rateHundredths: 72 }, marginPercent: -28 },
			{ state: 'projected', projection: { rateHundredths: 36 }, marginPercent: -64 }
		]);
		const report = yearReport(2099, flights, rows, entryOf(2099), '2099-01-01');
		expect(report.totals.all).toEqual({ pqpTenths: 0, pqf: 0, unitedFlights: 0 });
		expect(report.totals.activity.rows).toBe(0);
	});

	it('leaves annual recurring PQP out of the rates, and counts it in the year', () => {
		const pace = paceOf(
			2099,
			OCTOBER_19,
			[],
			[activity('2099-01-02', 5000, 0, true), activity('2099-02-02', 1000)]
		);
		expect(pace?.estimate).toEqual({
			currentTenths: 6000,
			flights: null,
			activity: { pqpTenths: 200, monthsTenths: 24 },
			yearEndTenths: 6200
		});
		const recurring = paceOf(2099, '2099-01-01', [], [activity('2098-06-01', 5000, 0, true)]);
		expect(recurring?.tiers.map((tier) => tier.state)).toEqual(['noPqp', 'noPqp']);
	});

	it('projects a year not yet started from its own January 1, at the rates of the year before', () => {
		// 2101-04-10 is day 100, which leaves 265 days for flights, and activity has the whole year.
		const pace = paceOf(
			2101,
			'2099-06-15',
			[flight('2099-05-01', 365), flight('2101-04-10', 100)],
			[activity('2099-05-01', 7300)]
		);
		expect(pace?.estimate).toEqual({
			currentTenths: 1000,
			flights: { pqpTenths: 2650, monthsTenths: 87 },
			activity: { pqpTenths: 7300, monthsTenths: 120 },
			yearEndTenths: 10_950
		});
		expect(pace?.tiers[0]).toMatchObject({
			state: 'projected',
			projection: { rateHundredths: 109, onPace: false }
		});
	});

	it('counts a booked flight in the current total, and projects flights from a large one’s date', () => {
		// 2099-11-30 is day 334, which leaves 31 days. The booked flight itself is after today, so it
		// takes no part in the rate.
		const pace = paceOf(
			2099,
			OCTOBER_19,
			[flight('2099-05-01', 365, true), flight('2099-11-30', 300, true)],
			[]
		);
		expect(pace?.estimate).toEqual({
			currentTenths: 6650,
			flights: { pqpTenths: 310, monthsTenths: 10 },
			activity: null,
			yearEndTenths: 6960
		});
	});

	it('keeps a tier on pace when a small flight is booked late in the year', () => {
		// Four fifths of the year are left after 2099-03-14, so 700 PQP projects 560 more. From the booked
		// flight alone, 11 days before the year ends, it would project 21.
		const flown = flight('2099-02-01', 700, true);
		for (const flights of [[flown], [flown, flight('2099-12-20', 10, true)]]) {
			const pace = paceOf(2099, MARCH_14, flights);
			expect(pace?.estimate.yearEndTenths).toBe(12_600);
			expect(pace?.tiers[0].projection).toEqual({ rateHundredths: 126, onPace: true });
		}
	});
});

describe('yearPace: each tier', () => {
	it('says a tier met by PQP is met, and does not project it', () => {
		const flights = [flight('2099-01-10', 600, true), flight('2099-02-10', 500, true)];
		const [silver, gold] = tiersOf(2099, OCTOBER_19, flights);
		expect(silver).toEqual({
			tier: 'silver',
			name: 'Silver',
			state: 'met',
			metDate: '2099-02-10',
			marginPercent: 10,
			projection: null,
			bar: {
				thresholdTenths: 10_000,
				safeTenths: 12_000,
				flownOrBookedPercent: 110,
				projectedPercent: 132
			},
			toBook: null,
			chancePercent: null
		});
		expect(gold).toEqual({
			tier: 'gold',
			name: 'Gold',
			state: 'projected',
			metDate: null,
			marginPercent: -34,
			// 1,100 and a fifth of it is 1,320 of 2,000.
			projection: { rateHundredths: 66, onPace: false },
			bar: {
				thresholdTenths: 20_000,
				safeTenths: 24_000,
				flownOrBookedPercent: 55,
				projectedPercent: 66
			},
			// No trips are given here, so there is no cabin to list.
			toBook: null,
			// `yearPace` does not simulate.
			chancePercent: null
		});
	});

	it('says a tier met by the combined path is met, and paces the next on PQP alone', () => {
		// 850 PQP is short of Silver's 1,000 alone but meets its combined 800 PQP and 10 PQF.
		const flights = [flight('2099-01-10', 450, true), flight('2099-02-10', 400, true)];
		const [silver, gold] = tiersOf(2099, MARCH_14, flights, [activity('2099-03-01', 0, 8)]);
		expect(silver).toMatchObject({ state: 'met', projection: null });
		expect(gold).toMatchObject({ state: 'projected', bar: { thresholdTenths: 20_000 } });
	});

	it('says PQP is reached when the United-operated flights are short', () => {
		const [silver, gold] = tiersOf(2099, MARCH_14, [flight('2099-01-10', 1000, true)]);
		expect(silver).toMatchObject({ state: 'pqpReached', metDate: null, projection: null });
		expect(gold.state).toBe('projected');
	});

	it('does not call a tier met or reached that only the estimate reaches', () => {
		// 900 PQP and a fifth of it is 1,080.
		const flights = ['01', '02', '03'].map((month) => flight(`2099-${month}-10`, 300, true));
		expect(tiersOf(2099, OCTOBER_19, flights)[0]).toMatchObject({
			state: 'projected',
			metDate: null,
			projection: { rateHundredths: 108, onPace: false }
		});
	});

	it('has no PQP only when the estimate is 0 or less', () => {
		/** A year whose own PQP is -100, with so many tenths of activity in the 12 months before it. */
		const silverAfter = (historyTenths: number) =>
			tiersOf(
				2099,
				OCTOBER_19,
				[],
				[activity('2099-01-02', -1000, 0, true), activity('2098-12-01', historyTenths)]
			)[0];
		const none = { state: 'noPqp', marginPercent: null, projection: null, metDate: null };
		// A fifth of each is 99, 100 and 101 PQP.
		expect(silverAfter(4950)).toMatchObject(none);
		expect(silverAfter(5000)).toMatchObject(none);
		expect(silverAfter(5050)).toMatchObject({
			state: 'projected',
			marginPercent: -100,
			projection: { rateHundredths: 0, onPace: false }
		});
		expect(estimated(0)[0]).toMatchObject(none);
		expect(estimated(-15)[0]).toMatchObject(none);
		expect(estimated(1)[0].state).toBe('projected');
	});

	it.each([
		[2099, MARCH_14, [10_000, 20_000]],
		[2098, '2098-03-14', [10_010, 20_030]]
	])(
		'has the estimate over the threshold as its rate, rounded down, and is on pace from 1.20 in %i',
		(year, today, thresholds) => {
			const seen = { onPace: 0, behind: 0, short: 0 };
			thresholds.forEach((threshold, index) => {
				for (const percent of [1, 50, 99, 100, 119, 120, 121]) {
					// The fewest tenths that are at least this percent of the threshold.
					const edge = Math.ceil((threshold * percent) / 100);
					for (const yearEndTenths of [edge - 1, edge, edge + 1]) {
						const tier = estimated(yearEndTenths, year, today)[index];
						// At or over the threshold the PQP itself is reached, so nothing is projected.
						if (yearEndTenths >= threshold || yearEndTenths === 0) {
							expect(tier.projection).toBeNull();
							continue;
						}
						const at = `${yearEndTenths} tenths of ${threshold}`;
						const rate = tier.projection?.rateHundredths ?? NaN;
						expect(rate * threshold, at).toBeLessThanOrEqual(yearEndTenths * 100);
						expect((rate + 1) * threshold, at).toBeGreaterThan(yearEndTenths * 100);
						expect(tier.projection?.onPace, at).toBe(false);
						expect(tier.marginPercent, at).toBe(rate - 100);
						seen.short += 1;
					}
				}
			});
			// Over the threshold by the estimate alone: history in the year before adds whole PQP to it.
			const history = (pqpTenths: number, base: number) =>
				tiersOf(
					year,
					`${year}-10-19`,
					[],
					[activity(`${year}-01-02`, base, 0, true), activity(`${year - 1}-12-01`, pqpTenths * 5)]
				);
			thresholds.forEach((threshold, index) => {
				const base = threshold - 10;
				for (const percent of [100, 119, 120, 121]) {
					const edge = Math.ceil((threshold * percent) / 1000) * 10;
					for (const yearEndTenths of [edge - 10, edge, edge + 10]) {
						const added = yearEndTenths - base;
						if (added <= 0) continue;
						const tier = history(added, base)[index];
						const at = `${yearEndTenths} tenths of ${threshold}`;
						const onPace = yearEndTenths * 100 >= threshold * 120;
						expect(tier.projection, at).toEqual({
							rateHundredths: Math.floor((yearEndTenths * 100) / threshold),
							onPace
						});
						seen[onPace ? 'onPace' : 'behind'] += 1;
					}
				}
			});
			expect(Math.min(seen.onPace, seen.behind, seen.short)).toBeGreaterThan(5);
		}
	);
});

describe('yearPace: the bar', () => {
	it('has the Safe PQP, 120% of the threshold, rounded up to a whole PQP', () => {
		const safe = (year: number, today: string) =>
			estimated(500, year, today).map((tier) => [tier.bar?.thresholdTenths, tier.bar?.safeTenths]);
		expect(safe(2099, MARCH_14)).toEqual([
			[10_000, 12_000],
			[20_000, 24_000]
		]);
		// 120% of 1,001 is 1,201.2, and of 2,003 it is 2,403.6.
		expect(safe(2098, '2098-03-14')).toEqual([
			[10_010, 12_020],
			[20_030, 24_040]
		]);
	});

	it('has both shares of the threshold rounded down, the projected one being the whole estimate', () => {
		// 499.9 PQP is 49.99% of Silver, and the fifth of its 99.9 rounds down to 19, so 518.9 is 51.89%.
		const [silver, gold] = tiersOf(
			2099,
			OCTOBER_19,
			[],
			[activity('2099-01-02', 4000, 0, true), activity('2099-02-02', 999)]
		);
		expect(silver.bar).toMatchObject({ flownOrBookedPercent: 49, projectedPercent: 51 });
		expect(gold.bar).toMatchObject({ flownOrBookedPercent: 24, projectedPercent: 25 });
		expect(silver.projection?.rateHundredths).toBe(51);
	});

	it('has no projected share when nothing is projected, and the projection still has its rate', () => {
		const [silver] = estimated(8500);
		expect(silver.bar).toMatchObject({ flownOrBookedPercent: 85, projectedPercent: null });
		expect(silver.projection).toEqual({ rateHundredths: 85, onPace: false });
	});

	it('has a projected share when only flights or only activity are projected', () => {
		const flights = tiersOf(2099, OCTOBER_19, [flight('2099-02-01', 500)]);
		const rows = tiersOf(2099, OCTOBER_19, [], [activity('2099-02-01', 5000)]);
		expect(flights[0].bar?.projectedPercent).toBe(60);
		expect(rows[0].bar?.projectedPercent).toBe(60);
	});

	it('rounds a share below zero away from zero', () => {
		const [silver] = estimated(-5);
		expect(silver).toMatchObject({ state: 'noPqp', bar: { flownOrBookedPercent: -1 } });
	});

	it('is over the threshold that the margin is over, for a tier met or reached by both paths', () => {
		const silverOf = (flights: number, pqf: number) =>
			tiersOf(
				2099,
				OCTOBER_19,
				Array.from({ length: flights }, () => flight('2099-01-02', 0, true)),
				[activity('2099-01-03', 12_000, pqf - flights)]
			)[0];
		// 1,200 PQP, and 1,440 with a fifth of it: 150% and 180% of the combined path's 800.
		const combined = {
			thresholdTenths: 8000,
			safeTenths: 9600,
			flownOrBookedPercent: 150,
			projectedPercent: 180
		};
		expect(silverOf(2, 10)).toMatchObject({ state: 'met', marginPercent: 50, bar: combined });
		expect(silverOf(1, 10)).toMatchObject({
			state: 'pqpReached',
			marginPercent: 80,
			bar: combined
		});
		const alone = { thresholdTenths: 10_000, flownOrBookedPercent: 120, projectedPercent: 144 };
		expect(silverOf(2, 9)).toMatchObject({ state: 'met', marginPercent: 20, bar: alone });
		expect(silverOf(1, 9)).toMatchObject({ state: 'pqpReached', marginPercent: 44, bar: alone });
	});

	it('is over the PQP-only threshold for a tier that is projected, though the year has the PQF', () => {
		// 900 PQP and 10 PQF reach the combined path, with a flight short and the PQP under 1,000.
		const tier = tiersOf(
			2099,
			MARCH_14,
			[flight('2099-01-02', 0, true)],
			[activity('2099-01-03', 9000, 9, true)]
		)[0];
		expect(tier).toMatchObject({
			state: 'projected',
			marginPercent: -10,
			bar: { thresholdTenths: 10_000, flownOrBookedPercent: 90 }
		});
	});
});

describe('yearPace: what is still to book to reach Safe', () => {
	const TYPICAL: TypicalTrip[] = [
		{ cabin: 'premium_economy', typicalPqp: 300 },
		{ cabin: 'first', typicalPqp: 710 },
		{ cabin: 'business', typicalPqp: 1450 }
	];

	/** What Silver and Gold have still to book. */
	function toBookOf(
		year: number,
		today: string,
		flights: StandingFlight[],
		rows: StandingActivity[],
		typical: readonly TypicalTrip[] = TYPICAL,
		entry = entryOf(year)
	) {
		const { pace } = yearReport(year, flights, rows, entry, today, typical);
		return pace?.tiers.map((tier) => tier.toBook);
	}

	/** What is still to book in a year whose only PQP is so many tenths that come once a year. */
	const after = (pqpTenths: number, typical?: readonly TypicalTrip[]) =>
		toBookOf(2099, MARCH_14, [], [activity('2099-01-02', pqpTenths, 0, true)], typical);

	it('is Safe less the current total and the projected activity, and not the projected flights', () => {
		// 400 flown, 100 booked and 100 of activity. A fifth of each rate is 80 from flights, which takes
		// no part, and 20 from activity. So 1,200 - 600 - 20 is 580, and 2,400 - 600 - 20 is 1,780.
		const flights = [flight('2099-02-01', 400, true), flight('2099-10-20', 100, true)];
		const rows = [activity('2099-03-05', 1000)];
		const pace = yearReport(2099, flights, rows, entryOf(2099), OCTOBER_19, TYPICAL).pace;
		expect(pace?.estimate).toMatchObject({
			currentTenths: 6000,
			activity: { pqpTenths: 200 }
		});
		expect(pace?.estimate.flights?.pqpTenths).toBeGreaterThan(0);
		expect(pace?.tiers.map((tier) => tier.toBook)).toEqual([
			{
				pqpTenths: 5800,
				cabins: [
					{ cabin: 'premium_economy', trips: 2, typicalPqp: 300, cost: null },
					{ cabin: 'first', trips: 1, typicalPqp: 710, cost: null },
					{ cabin: 'business', trips: 1, typicalPqp: 1450, cost: null }
				]
			},
			{
				pqpTenths: 17_800,
				cabins: [
					{ cabin: 'premium_economy', trips: 6, typicalPqp: 300, cost: null },
					{ cabin: 'first', trips: 3, typicalPqp: 710, cost: null },
					{ cabin: 'business', trips: 2, typicalPqp: 1450, cost: null }
				]
			}
		]);
	});

	it('rounds the trips up, where they divide evenly and a tenth of a PQP to either side', () => {
		const first = [{ cabin: 'first', typicalPqp: 300 }] as const;
		/** Silver's PQP in tenths and its trips, with a gap of so many tenths. */
		const silver = (gapTenths: number) => {
			const toBook = after(12_000 - gapTenths, first)?.[0];
			return [toBook?.pqpTenths, toBook?.cabins[0].trips];
		};
		expect(silver(5999)).toEqual([6000, 2]);
		expect(silver(6000)).toEqual([6000, 2]);
		expect(silver(6001)).toEqual([6010, 3]);
		// The PQP to show is whole, and any tenth over it is one more.
		expect(silver(5991)).toEqual([6000, 2]);
		expect(silver(5990)).toEqual([5990, 2]);
		expect(silver(3000)).toEqual([3000, 1]);
		expect(silver(3001)).toEqual([3010, 2]);
	});

	it('gives the trips that the PQP to show would give, because a typical PQP is whole', () => {
		for (const typicalPqp of [1, 2, 3, 7, 10, 299, 300]) {
			for (let gapTenths = 2001; gapTenths <= 12_001; gapTenths += 1) {
				const toBook = after(12_000 - gapTenths, [{ cabin: 'first', typicalPqp }])?.[0];
				const wholePqp = (toBook?.pqpTenths ?? NaN) / 10;
				// Added up in whole numbers, with no code of `pace.ts`: enough trips, and not one too many.
				const trips = toBook?.cabins[0].trips ?? NaN;
				const at = `${gapTenths} tenths in trips of ${typicalPqp}`;
				expect(wholePqp * 10 - gapTenths >= 0 && wholePqp * 10 - gapTenths < 10, at).toBe(true);
				for (const neededTenths of [gapTenths, wholePqp * 10]) {
					expect(trips * typicalPqp * 10 >= neededTenths, at).toBe(true);
					expect((trips - 1) * typicalPqp * 10 < neededTenths, at).toBe(true);
				}
			}
		}
	});

	it('is to the Safe PQP as it is rounded up, 1,202 and 2,404 in 2098', () => {
		const rows = [activity('2098-01-02', 5, 0, true)];
		expect(toBookOf(2098, '2098-03-14', [], rows)?.map((each) => each?.pqpTenths)).toEqual([
			12_020, 24_040
		]);
	});

	it('leaves out a cabin with no past trip, and is null with none at all', () => {
		const cabins = (typical: TypicalTrip[]) =>
			after(500, typical)?.map((each) => each?.cabins.map(({ cabin }) => cabin));
		expect(cabins(TYPICAL)?.[0]).toEqual(['premium_economy', 'first', 'business']);
		expect(cabins(TYPICAL.slice(1))?.[0]).toEqual(['first', 'business']);
		expect(cabins(TYPICAL.slice(0, 1))?.[0]).toEqual(['premium_economy']);
		expect(after(500, [])).toEqual([null, null]);
	});

	it('is given for a tier with no PQP and none projected, and a total below zero adds to it', () => {
		expect(after(0)?.map((each) => each?.pqpTenths)).toEqual([12_000, 24_000]);
		// 1,200 and 1.5 more is 1,201.5, which shows as 1,202.
		expect(after(-15)?.[0]).toEqual({
			pqpTenths: 12_020,
			cabins: [
				{ cabin: 'premium_economy', trips: 5, typicalPqp: 300, cost: null },
				{ cabin: 'first', trips: 2, typicalPqp: 710, cost: null },
				{ cabin: 'business', trips: 1, typicalPqp: 1450, cost: null }
			]
		});
	});

	it('is null for a tier that is met, has its PQP reached or is covered, and given for Gold then', () => {
		const tiers = (flights: StandingFlight[], rows: StandingActivity[]) =>
			yearReport(2099, flights, rows, entryOf(2099), OCTOBER_19, TYPICAL).pace?.tiers.map(
				({ state, projection, toBook }) => [state, projection?.onPace, toBook?.pqpTenths]
			);
		const two = [flight('2099-02-01', 500, true), flight('2099-02-02', 500, true)];
		expect(tiers(two, [])).toEqual([
			['met', undefined, undefined],
			['projected', false, 14_000]
		]);
		expect(tiers([flight('2099-02-01', 1000, true)], [])).toEqual([
			['pqpReached', undefined, undefined],
			['projected', false, 14_000]
		]);
		// 999 and a fifth of 1,005 from the year before is exactly 1,200, and of 1,000 it is a PQP under.
		const at = (history: number) =>
			tiers([], [activity('2099-01-02', 9990, 0, true), activity('2098-12-01', history * 10)]);
		expect(at(1005)?.[0]).toEqual(['projected', true, undefined]);
		expect(at(1000)?.[0]).toEqual(['projected', false, 10]);
	});

	it('is given for a tier on pace until what is booked and the projected activity cover Safe', () => {
		// Silver has so many tenths of its own, and a fifth of so much activity and of so many flights'
		// PQP from the year before.
		const silver = (ownTenths: number, activityPqp: number, flightPqp: number) => {
			const rows = [
				activity('2099-01-02', ownTenths, 0, true),
				...(activityPqp > 0 ? [activity('2098-12-01', activityPqp * 10)] : [])
			];
			const flights = [flight('2098-12-02', flightPqp, true)];
			const tier = yearReport(2099, flights, rows, entryOf(2099), OCTOBER_19, TYPICAL).pace
				?.tiers[0];
			expect([tier?.state, tier?.projection?.onPace]).toEqual(['projected', true]);
			return tier?.toBook ?? null;
		};
		// 400 and 1,000 projected from flights is 1,400, so most of Safe is still to book.
		expect(silver(4000, 0, 5000)).toEqual({
			pqpTenths: 8000,
			cabins: [
				{ cabin: 'premium_economy', trips: 3, typicalPqp: 300, cost: null },
				{ cabin: 'first', trips: 2, typicalPqp: 710, cost: null },
				{ cabin: 'business', trips: 1, typicalPqp: 1450, cost: null }
			]
		});
		// The projected activity comes off, as it does for a tier that is not on pace.
		expect(silver(4000, 500, 5000)?.pqpTenths).toBe(7000);
		// 999.9 and 200 is a tenth of a PQP short of 1,200, and 999 and 201 is exactly on it.
		expect(silver(9999, 1000, 500)).toMatchObject({
			pqpTenths: 10,
			cabins: [{ trips: 1 }, { trips: 1 }, { trips: 1 }]
		});
		expect(silver(9990, 1005, 500)).toBeNull();
		expect(silver(9999, 1005, 500)).toBeNull();
	});

	it('is null over a threshold of zero, with no PQP too', () => {
		const zero = entryWith(2099, { pqp: 0, unitedFlights: 1 }, { pqp: 1000, unitedFlights: 1 });
		const below = activity('2099-01-02', -10, 0, true);
		expect(toBookOf(2099, MARCH_14, [], [below], TYPICAL, zero)).toEqual([
			null,
			expect.objectContaining({ pqpTenths: 12_010 })
		]);
		const history = activity('2098-12-01', 100);
		expect(toBookOf(2099, MARCH_14, [], [below, history], TYPICAL, zero)?.[0]).toBeNull();
	});

	it('takes off a whole year of activity in a year not yet started', () => {
		// 2101 has 100 booked, and all 365 days of 730 PQP of activity still to come.
		const toBook = toBookOf(
			2101,
			'2099-06-15',
			[flight('2099-05-01', 365), flight('2101-04-10', 100)],
			[activity('2099-05-01', 7300)]
		);
		expect(toBook?.map((each) => each?.pqpTenths)).toEqual([3700, 15_700]);
		expect(toBook?.[0]?.cabins.map(({ trips }) => trips)).toEqual([2, 1, 1]);
	});

	it('covers Safe, and so leaves nothing to book, when that PQP, or that many trips, is booked', () => {
		// A generator of fractions from 0 up to 1, the same on every run (mulberry32).
		let state = 163;
		const random = () => {
			state = (state + 0x6d2b79f5) | 0;
			let t = Math.imul(state ^ (state >>> 15), 1 | state);
			t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
			return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
		};
		const whole = (below: number) => Math.floor(random() * below);

		/** Splits so much PQP over one to four flights on any dates of the year. */
		function bookings(year: number, pqp: number): StandingFlight[] {
			const dates = Array.from({ length: 1 + whole(4) }, () => dateOfDay(year, 1 + whole(365)));
			let left = pqp;
			return dates.map((date, index) => {
				const part = index === dates.length - 1 ? left : whole(left + 1);
				left -= part;
				return flight(date, part, random() < 0.5);
			});
		}

		const seen = {
			...{ onPace: 0, met: 0, pqpReached: 0, noPqp: 0, notBegun: 0, exact: 0, past: 0 },
			// Already on pace before anything more is booked, with something to book and with nothing.
			...{ staying: 0, covered: 0 }
		};
		for (let turn = 0; turn < 3000; turn += 1) {
			const year = [2096, 2098, 2099][turn % 3];
			const entry = entryOf(year);
			const inYear = () => dateOfDay(year, 1 + whole(365));
			const yearBefore = () => dateOfDay(year - 1, 1 + whole(365));
			const today = random() < 0.2 ? yearBefore() : inYear();
			const flights = [
				// A year not yet started has a pace only with a flight in it.
				flight(inYear(), whole(200), true),
				...Array.from({ length: whole(4) }, () => flight(inYear(), whole(300), true)),
				...Array.from({ length: whole(4) }, () => flight(yearBefore(), whole(500)))
			];
			const rows = [
				...Array.from({ length: whole(5) }, () =>
					activity(random() < 0.5 ? inYear() : yearBefore(), whole(6000) - 2500, 0, random() < 0.3)
				),
				// Now and then enough activity is projected to cover Safe.
				...(random() < 0.2 ? [activity(yearBefore(), whole(40_000))] : [])
			];
			const typical = TYPICAL.map(({ cabin }) => ({ cabin, typicalPqp: 1 + whole(900) }));
			const paceWith = (booked: StandingFlight[]) =>
				yearReport(year, [...flights, ...booked], rows, entry, today, typical).pace;

			const before = paceWith([]);
			if (before === null) throw new Error(`${year} has no pace on ${today}.`);
			for (const [index, tier] of before.tiers.entries()) {
				const { toBook } = tier;
				const current = before.estimate.currentTenths + (before.estimate.activity?.pqpTenths ?? 0);
				const safe = tier.bar?.safeTenths ?? NaN;
				const isShort = (tier.state === 'noPqp' || tier.state === 'projected') && current < safe;
				expect(toBook !== null, `turn ${turn}, ${tier.name}`).toBe(isShort);
				if (tier.projection?.onPace) seen[toBook === null ? 'covered' : 'staying'] += 1;
				if (toBook === null) continue;
				if (tier.state === 'noPqp') seen.noPqp += 1;
				if (today < `${year}-01-01`) seen.notBegun += 1;

				const pqp = toBook.pqpTenths / 10;
				const choices = [
					bookings(year, pqp),
					bookings(year, pqp),
					...toBook.cabins.map(({ trips, typicalPqp }) =>
						Array.from({ length: trips }, () => flight(inYear(), typicalPqp))
					)
				];
				for (const booked of choices) {
					const then = paceWith(booked);
					const at = `turn ${turn}, ${tier.name} of ${year} on ${today}, ${JSON.stringify(booked)}`;
					const result = then?.tiers[index];
					if (booked.some((each) => each.departureDate <= today)) seen.past += 1;
					if (result?.state === 'projected') {
						expect(result.projection?.onPace, at).toBe(true);
						seen.onPace += 1;
					} else {
						expect(['met', 'pqpReached'], at).toContain(result?.state);
						if (result?.state === 'met') seen.met += 1;
						else seen.pqpReached += 1;
					}
					expect(result?.toBook, at).toBeNull();
				}

				// The PQP is no more than it has to be: one less, with the projected flights left out, is
				// short of Safe.
				expect(current + toBook.pqpTenths, `turn ${turn}`).toBeGreaterThanOrEqual(safe);
				expect(current + toBook.pqpTenths - 10, `turn ${turn}`).toBeLessThan(safe);
				if (current + toBook.pqpTenths === safe) seen.exact += 1;
			}
		}
		// What the test rests on: every kind of year and of outcome came up often.
		for (const [kind, count] of Object.entries(seen)) expect(count, kind).toBeGreaterThan(20);
	});
});

describe('yearPace: a threshold of zero, which the file allows', () => {
	const ZERO = entryWith(2099, { pqp: 0, unitedFlights: 1 }, { pqp: 1000, unitedFlights: 1 });

	it('leaves a tier with no bar, no margin and no rate, whatever its state', () => {
		const silverOf = (flights: StandingFlight[], rows: StandingActivity[]) =>
			yearReport(2099, flights, rows, ZERO, OCTOBER_19).pace?.tiers[0];
		const bare = { marginPercent: null, bar: null };
		expect(silverOf([flight('2099-01-02', 10)], [])).toMatchObject({ ...bare, state: 'met' });
		expect(silverOf([], [])).toMatchObject({ ...bare, state: 'pqpReached', projection: null });
		const below = activity('2099-01-02', -10, 0, true);
		expect(silverOf([], [below])).toMatchObject({ ...bare, state: 'noPqp', projection: null });
		// A fifth of 10 PQP is 2, which puts the estimate above zero, and so above 120% of zero.
		expect(silverOf([], [below, activity('2099-01-03', 100, 0, false)])).toMatchObject({
			...bare,
			state: 'pqpReached'
		});
		expect(silverOf([], [below, activity('2098-12-01', 100, 0, false)])).toMatchObject({
			...bare,
			state: 'projected',
			projection: { rateHundredths: null, onPace: true }
		});
	});
});

describe('yearPace: the date a tier is met', () => {
	/** Silver's state, path and date, and then Gold's. */
	function datesOf(flights: StandingFlight[], rows: StandingActivity[] = [], today = MARCH_14) {
		return tiersWithPath(2099, today, flights, rows).map((tier) => [
			tier.state,
			tier.path,
			tier.metDate
		]);
	}

	it('is the date of the flight that meets it, and null for a tier that is not met', () => {
		// Silver needs 1,000 PQP and two flights: 600 on January 10, 1,100 on February 10.
		const flights = [
			flight('2099-03-01', 50, true),
			flight('2099-01-10', 600, true),
			flight('2099-02-10', 500, true)
		];
		expect(datesOf(flights)).toEqual([
			['met', 'pqp', '2099-02-10'],
			['projected', null, null]
		]);
	});

	it('is the date of an activity row when that is what meets it', () => {
		const flights = [flight('2099-01-10', 400, true), flight('2099-02-10', 400, true)];
		expect(datesOf(flights, [activity('2099-03-05', 2000)])[0]).toEqual([
			'met',
			'pqp',
			'2099-03-05'
		]);
	});

	it('waits for the United-operated flights when the PQP comes first', () => {
		const flights = [flight('2099-01-10', 1500, true), flight('2099-02-20', 0, true)];
		expect(datesOf(flights)[0]).toEqual(['met', 'pqp', '2099-02-20']);
	});

	it('is the date from which the tier stays met, when negative activity undoes it', () => {
		const flights = [flight('2099-01-10', 600, true), flight('2099-01-20', 500, true)];
		// Met on January 20, undone on February 1 at 900, and met again on February 15 at 1,000.
		const undone = [activity('2099-02-01', -2000), activity('2099-02-15', 1000)];
		expect(datesOf(flights, undone)[0]).toEqual(['met', 'pqp', '2099-02-15']);
		// Without the last row the year ends at 900, so the tier is not met and has no date.
		expect(datesOf(flights, undone.slice(0, 1))[0]).toEqual(['projected', null, null]);
	});

	it('counts every row of one date together, so a date is not met part of the way through', () => {
		const flights = [flight('2099-01-10', 600, true), flight('2099-01-20', 500, true)];
		// January 20 meets it only before its own negative row is counted: 1,100 less 200.
		const rows = [activity('2099-01-20', -2000), activity('2099-02-15', 1000)];
		expect(datesOf(flights, rows)[0]).toEqual(['met', 'pqp', '2099-02-15']);
	});

	it('is the date the combined path meets it, when that path met it', () => {
		// Silver's combined path is 800 PQP and 10 PQF: 850 PQP by February 10, and the tenth PQF in
		// a row of March 1.
		const flights = [flight('2099-01-10', 450, true), flight('2099-02-10', 400, true)];
		expect(datesOf(flights, [activity('2099-03-01', 0, 8)])[0]).toEqual([
			'met',
			'combined',
			'2099-03-01'
		]);
	});

	it('is the first date that any path met it, when the PQP alone comes later', () => {
		// Met by PQP and PQF on February 10, and by PQP alone from March 1. The tier never stops
		// being met, so its date is the first, though the standing names the path PQP alone.
		const flights = [
			flight('2099-01-10', 450, true),
			flight('2099-02-10', 400, true),
			flight('2099-03-01', 300, true)
		];
		expect(datesOf(flights, [activity('2099-01-02', 0, 8)])[0]).toEqual([
			'met',
			'pqp',
			'2099-02-10'
		]);
	});

	it('is after today when the flight that meets it is booked', () => {
		const flights = [flight('2099-01-10', 600, true), flight('2099-11-20', 500, true)];
		expect(datesOf(flights)[0]).toEqual(['met', 'pqp', '2099-11-20']);
	});

	it('is null for a tier whose PQP is reached and whose flights are short, or with no PQP', () => {
		expect(datesOf([flight('2099-01-10', 1000, true)])[0]).toEqual(['pqpReached', null, null]);
		expect(datesOf([])).toEqual([
			['noPqp', null, null],
			['noPqp', null, null]
		]);
	});

	it('refuses dates whose last one does not meet a tier that the year meets', () => {
		const flights = [flight('2099-01-10', 600, true), flight('2099-02-10', 500, true)];
		const report = yearReport(2099, flights, [], entryOf(2099), MARCH_14);
		expect(() => yearPace(report, NO_ROWS, [{ date: '2099-01-10', tiers: [] }], [])).toThrow(
			RangeError
		);
	});
});

describe('yearPace: the date a tier is met, against a count day by day', () => {
	/** A generator of fractions from 0 up to 1, the same on every run (mulberry32). */
	function generator(seed: number): () => number {
		let state = seed;
		return () => {
			state = (state + 0x6d2b79f5) | 0;
			let t = Math.imul(state ^ (state >>> 15), 1 | state);
			t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
			return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
		};
	}

	/**
	 * The first day from which every day to December 31 meets the thresholds, worked out with no
	 * code of `pace.ts` or `year-standing.ts`: each day is added up from nothing, and judged here.
	 */
	function bruteForce(
		year: number,
		flights: StandingFlight[],
		rows: StandingActivity[],
		needs: { pqp: number; combined?: { pqp: number; pqf: number } | null; unitedFlights: number }
	): string | null {
		let from: string | null = null;
		for (let month = 1; month <= 12; month += 1) {
			for (let day = 1; day <= 31; day += 1) {
				const date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
				let [tenths, pqf, united] = [0, 0, 0];
				for (const each of flights) {
					if (each.departureDate > date) continue;
					tenths += each.pqp * 10;
					if (each.pqf) pqf += 1;
					if (each.pqf || each.pqp > 0) united += 1;
				}
				for (const each of rows) {
					if (each.date > date) continue;
					tenths += each.pqpTenths;
					pqf += each.pqf;
				}
				const alone = tenths >= needs.pqp * 10;
				const both =
					!!needs.combined && tenths >= needs.combined.pqp * 10 && pqf >= needs.combined.pqf;
				const met = united >= needs.unitedFlights && (alone || both);
				if (!met) from = null;
				else from ??= date;
			}
		}
		return from;
	}

	it('agrees for both tiers over generated years, and only a met tier has a date', () => {
		const random = generator(141);
		const whole = (below: number) => Math.floor(random() * below);
		const seen = { met: 0, combined: 0, undone: 0, afterToday: 0, sameDate: 0, flightsLast: 0 };
		const others = { pqpReached: 0, noPqp: 0, projected: 0 };
		for (let turn = 0; turn < 3000; turn += 1) {
			const year = [2096, 2098, 2099][turn % 3];
			const entry = entryOf(year);
			if (entry === null) throw new Error(`${year} has no thresholds.`);
			// Few dates, so that rows often share one.
			const date = () => dateOfDay(year, 1 + 12 * whole(30));
			const flights = Array.from({ length: whole(7) }, () =>
				flight(date(), random() < 0.2 ? 0 : whole(700), random() < 0.7)
			);
			const rows = Array.from({ length: whole(7) }, () =>
				activity(date(), whole(9000) - 3500, random() < 0.5 ? whole(6) : 0)
			);
			const today = dateOfDay(year, 1 + whole(365));
			for (const tier of tiersWithPath(year, today, flights, rows)) {
				const needs = entry.tiers[tier.tier];
				const expected = bruteForce(year, flights, rows, needs);
				const at = `turn ${turn}, ${tier.name}`;
				expect(tier.metDate, at).toBe(expected);
				expect(tier.state === 'met', at).toBe(expected !== null);
				if (expected === null) {
					if (tier.state !== 'met') others[tier.state] += 1;
					continue;
				}
				const dates = [...flights.map((each) => each.departureDate), ...rows.map((r) => r.date)];
				expect(dates, at).toContain(expected);
				seen.met += 1;
				if (tier.path === 'combined') seen.combined += 1;
				if (expected > today) seen.afterToday += 1;
				if (dates.filter((each) => each === expected).length > 1) seen.sameDate += 1;
				// Met on an earlier date and undone before this one.
				const before = dates.filter((each) => each < expected).sort();
				if (
					before.some(
						(end) =>
							bruteForce(
								year,
								flights.filter((each) => each.departureDate <= end),
								rows.filter((each) => each.date <= end),
								needs
							) !== null
					)
				) {
					seen.undone += 1;
				}
				// The PQP alone was there the day before, so the flights are what it waited for.
				if (
					bruteForce(
						year,
						flights.filter((each) => each.departureDate < expected),
						rows.filter((each) => each.date < expected),
						{ ...needs, unitedFlights: 0 }
					) !== null
				) {
					seen.flightsLast += 1;
				}
			}
		}
		// What the test rests on: every kind of year came up often.
		for (const [kind, count] of Object.entries({ ...seen, ...others })) {
			expect(count, kind).toBeGreaterThan(20);
		}
	});
});

describe('yearPace: the margin', () => {
	/**
	 * Silver's and Gold's states and margins from activity alone, after flights of no PQP. The activity is
	 * projected, unless it is annual recurring.
	 */
	function marginsOf(
		pqpTenths: number,
		flights = 3,
		year = 2099,
		today = MARCH_14,
		recurring = false
	) {
		const flown = Array.from({ length: flights }, () => flight(`${year}-01-02`, 0, true));
		const rows = [activity(`${year}-01-02`, pqpTenths, 0, recurring)];
		return tiersWithPath(year, today, flown, rows).map((tier) => [tier.state, tier.marginPercent]);
	}

	it('is the PQP over the threshold of a tier met by PQP alone, rounded down', () => {
		expect(marginsOf(10000)[0]).toEqual(['met', 0]);
		expect(marginsOf(12500)[0]).toEqual(['met', 25]);
		expect(marginsOf(12599)[0]).toEqual(['met', 25]);
		expect(marginsOf(12600)[0]).toEqual(['met', 26]);
		// Silver is 1,001 PQP in 2098, so 1,251.2 is 124.995% of it.
		expect(marginsOf(12512, 3, 2098, '2098-03-14')[0]).toEqual(['met', 24]);
		expect(marginsOf(12513, 3, 2098, '2098-03-14')[0]).toEqual(['met', 25]);
	});

	it('is over the combined path’s lower threshold when that path met the tier', () => {
		// 900 PQP is 90% of Silver's 1,000 alone, and 112.5% of the combined path's 800.
		const flights = [flight('2099-01-10', 450, true), flight('2099-02-10', 450, true)];
		const [silver] = tiersWithPath(2099, MARCH_14, flights, [activity('2099-03-01', 0, 8)]);
		expect(silver).toMatchObject({ state: 'met', path: 'combined', marginPercent: 12 });
	});

	it('is over the PQP-only threshold when the PQP is reached and the flights are short', () => {
		const silverOf = (pqpTenths: number) => marginsOf(pqpTenths, 1, 2099, MARCH_14, true)[0];
		expect(silverOf(12599)).toEqual(['pqpReached', 25]);
		expect(silverOf(10000)).toEqual(['pqpReached', 0]);
	});

	it('is from the estimate when the PQP is reached and the flights are short (card #161)', () => {
		// 1,660 PQP that comes once a year, and a fifth of 3,000 from the year before: 600.
		const year = (flights: number, history: StandingActivity[]) =>
			tiersOf(
				2099,
				OCTOBER_19,
				Array.from({ length: flights }, () => flight('2099-01-02', 0, true)),
				[activity('2099-01-02', 16_600, 0, true), ...history]
			)[0];
		const history = [activity('2098-12-01', 30_000)];
		expect(year(1, history)).toMatchObject({
			state: 'pqpReached',
			marginPercent: 126,
			bar: { flownOrBookedPercent: 166, projectedPercent: 226 }
		});
		// With nothing to project it is from what is flown or booked, as the estimate then is.
		expect(year(1, [])).toMatchObject({
			state: 'pqpReached',
			marginPercent: 66,
			bar: { flownOrBookedPercent: 166, projectedPercent: null }
		});
		// The margin of a met tier is from what is flown or booked, whatever is projected.
		for (const rows of [history, []]) {
			expect(year(2, rows)).toMatchObject({ state: 'met', marginPercent: 66 });
		}
	});

	it('rounds the estimate’s share down, when the PQP is reached and the flights are short', () => {
		// Silver is 1,001 PQP in 2098, and on December 31 no day is left to project over.
		const silverOf = (pqpTenths: number, today: string) =>
			marginsOf(pqpTenths, 1, 2098, today, false)[0];
		expect(silverOf(12512, '2098-12-31')).toEqual(['pqpReached', 24]);
		expect(silverOf(12513, '2098-12-31')).toEqual(['pqpReached', 25]);
		// Day 292: 1,042 PQP and a fifth of it, 208, is 1,250, which is 124.8% of Silver.
		expect(silverOf(10420, '2098-10-19')).toEqual(['pqpReached', 24]);
		expect(silverOf(10440, '2098-10-19')).toEqual(['pqpReached', 25]);
	});

	/** Silver with its PQP and PQF from activity alone, after so many United-operated flights. */
	function silverOf(pqpTenths: number, pqf: number, flights = 2, recurring = false) {
		const flown = Array.from({ length: flights }, () => flight('2099-01-02', 0, true));
		// Each flight earns a PQF, and activity the rest.
		const rows = [activity('2099-01-03', pqpTenths, pqf - flights, recurring)];
		return tiersWithPath(2099, MARCH_14, flown, rows)[0];
	}

	it('is over the combined path’s lower threshold when both paths met the tier (card #144)', () => {
		// 1,250 PQP is 125% of Silver's 1,000 alone, and 156.25% of the combined path's 800. The PQF
		// counts exactly at its minimum of 10, and not one short of it.
		const [short, exact, over] = [9, 10, 11].map((pqf) => silverOf(12500, pqf));
		expect(short.marginPercent).toBe(25);
		expect(exact.marginPercent).toBe(56);
		expect(over.marginPercent).toBe(56);
		// Nothing else of the tier but its bar says which path the margin is over.
		expect(exact).toEqual({ ...short, marginPercent: 56, bar: exact.bar });
		expect(exact).toMatchObject({
			state: 'met',
			path: 'pqp',
			metDate: '2099-01-03',
			bar: { thresholdTenths: 8000 }
		});
	});

	it('rounds down over the lower threshold, a tenth of a PQP under a whole percent', () => {
		// 151% of 800 is 1,208 PQP.
		expect(silverOf(12080, 10).marginPercent).toBe(51);
		expect(silverOf(12079, 10).marginPercent).toBe(50);
	});

	it('is over the lower threshold too when the flights are short, once the PQF is reached', () => {
		expect(silverOf(12500, 10, 1, true)).toMatchObject({
			state: 'pqpReached',
			path: null,
			metDate: null,
			marginPercent: 56
		});
		expect(silverOf(12500, 9, 1, true)).toMatchObject({ state: 'pqpReached', marginPercent: 25 });
		// 292 of 365 days' worth of 1,250 PQP is 1,000 more: 281.25% of 800, and 225% of 1,000.
		expect(silverOf(12500, 10, 1)).toMatchObject({ state: 'pqpReached', marginPercent: 181 });
		expect(silverOf(12500, 9, 1)).toMatchObject({ state: 'pqpReached', marginPercent: 125 });
	});

	it('is over Gold’s own lower threshold when Gold reaches both paths, met or a flight short', () => {
		const entry = entryWith(
			2099,
			{ pqp: 1000, combined: { pqp: 800, pqf: 10 }, unitedFlights: 2 },
			{ pqp: 2000, combined: { pqp: 1600, pqf: 20 }, unitedFlights: 3 }
		);
		// 2,400 PQP is 120% of Gold's 2,000 alone, and 150% of its combined path's 1,600.
		const goldOf = (pqf: number, flights: number) =>
			withPath(
				yearReport(
					2099,
					Array.from({ length: flights }, () => flight('2099-01-02', 0, true)),
					[activity('2099-01-03', 24000, pqf - flights, true)],
					entry,
					MARCH_14
				)
			)[1];
		expect(goldOf(20, 3)).toMatchObject({ state: 'met', path: 'pqp', marginPercent: 50 });
		expect(goldOf(19, 3)).toMatchObject({ state: 'met', path: 'pqp', marginPercent: 20 });
		expect(goldOf(20, 2)).toMatchObject({ state: 'pqpReached', path: null, marginPercent: 50 });
		expect(goldOf(19, 2)).toMatchObject({ state: 'pqpReached', path: null, marginPercent: 20 });
	});

	it('is null with no PQP, at 0 and below', () => {
		expect(marginsOf(0)).toEqual([
			['noPqp', null],
			['noPqp', null]
		]);
		expect(marginsOf(-15)[0]).toEqual(['noPqp', null]);
	});

	it('is the rate less 1.00 for a projected tier, and a negative one rounds away from zero', () => {
		const margins = [8490, 8500, 9999].map((tenths) => estimated(tenths)[0].marginPercent);
		expect(margins).toEqual([-16, -15, -1]);
		for (let pqpTenths = 1; pqpTenths < 10_000; pqpTenths += 7) {
			for (const tier of estimated(pqpTenths)) {
				expect(tier.state).toBe('projected');
				expect(tier.marginPercent).toBe((tier.projection?.rateHundredths ?? NaN) - 100);
			}
		}
	});

	it('is null over a threshold of zero, which the file allows, and such a tier is still dated', () => {
		const entry = entryWith(
			2099,
			{ pqp: 0, unitedFlights: 0 },
			{ pqp: 1, combined: { pqp: 0, pqf: 0 }, unitedFlights: 0 }
		);
		const tiers = withPath(yearReport(2099, [], [], entry, MARCH_14));
		expect(tiers.map((tier) => [tier.state, tier.path, tier.metDate, tier.marginPercent])).toEqual([
			['met', 'pqp', '2099-01-01', null],
			['met', 'combined', '2099-01-01', null]
		]);
	});

	it('passes over a combined threshold of zero when the PQP alone is reached too', () => {
		const entry = entryWith(
			2099,
			{ pqp: 1000, combined: { pqp: 0, pqf: 1 }, unitedFlights: 1 },
			{ pqp: 1000, combined: { pqp: 0, pqf: 1 }, unitedFlights: 2 }
		);
		const tiers = (pqp: number) =>
			withPath(
				yearReport(
					2099,
					[flight('2099-01-02', 0, true)],
					[activity('2099-01-02', pqp * 10, 0, true)],
					entry,
					MARCH_14
				)
			).map((tier) => [tier.state, tier.path, tier.marginPercent]);
		expect(tiers(1250)).toEqual([
			['met', 'pqp', 25],
			['pqpReached', null, 25]
		]);
		// The combined path alone met Silver, so there is no threshold to take a share of.
		expect(tiers(900)[0]).toEqual(['met', 'combined', null]);
	});
});
