import { describe, expect, it } from 'vitest';
import { dateOfDay, dayOfYear, daysInYear, yearPace } from './pace.ts';
import { validateQualificationYears, type QualificationYear } from './qualification-years.ts';
import { yearReport, type StandingActivity, type StandingFlight } from './year-standing.ts';

// Every row and threshold here is fictional: dates far in the future and made-up values. 2096 is a
// leap year, and 2098 to 2101 are common years. 2100 has no thresholds. Those of 2098 are not whole
// hundreds of PQP, so that a rate worked out from a rounded year-end total differs there.

function fictionalYears(): QualificationYear[] {
	const check = validateQualificationYears({
		years: [2096, 2098, 2099, 2101].map((activityYear) => ({
			activityYear,
			statusYear: activityYear + 1,
			source: 'https://example.com/fictional-thresholds',
			checked: '2099-01-01',
			tiers: {
				silver: {
					pqp: activityYear === 2098 ? 1001 : 1000,
					combined: { pqp: 800, pqf: 10 },
					unitedFlights: 2
				},
				gold: { pqp: activityYear === 2098 ? 2003 : 2000, unitedFlights: 3 }
			}
		}))
	});
	if (!check.ok) throw new Error(check.errors.join('\n'));
	return check.years;
}

const YEARS = fictionalYears();

function entryOf(year: number): QualificationYear | null {
	return YEARS.find((entry) => entry.activityYear === year) ?? null;
}

function flight(departureDate: string, pqp: number, pqf = false): StandingFlight {
	return { departureDate, pqp, pqf };
}

function activity(date: string, pqpTenths: number, pqf = 0): StandingActivity {
	return { date, pqpTenths, pqf };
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

// 2099-03-14 is day 73 of 365, a fifth of the year, so a year-end total is five times the PQP.
const MARCH_14 = '2099-03-14';

describe('dayOfYear, daysInYear and dateOfDay', () => {
	it('counts from January 1 as day 1 in a common year', () => {
		expect(daysInYear(2099)).toBe(365);
		expect(dayOfYear('2099-01-01')).toBe(1);
		expect(dayOfYear('2099-03-01')).toBe(60);
		expect(dayOfYear(MARCH_14)).toBe(73);
		expect(dayOfYear('2099-12-31')).toBe(365);
	});

	it('counts February 29 in a leap year', () => {
		expect(daysInYear(2096)).toBe(366);
		expect(daysInYear(2000)).toBe(366);
		expect(daysInYear(2100)).toBe(365);
		expect(dayOfYear('2096-02-29')).toBe(60);
		expect(dayOfYear('2096-03-01')).toBe(61);
		expect(dayOfYear('2096-12-31')).toBe(366);
	});

	it('gives the date of a day, the inverse of dayOfYear', () => {
		for (const date of ['2099-01-01', '2099-02-28', '2099-11-01', '2099-12-31', '2096-02-29']) {
			expect(dateOfDay(Number(date.slice(0, 4)), dayOfYear(date))).toBe(date);
		}
		expect(dateOfDay(2096, 366)).toBe('2096-12-31');
	});

	it('refuses a date or a day that does not exist', () => {
		expect(() => dayOfYear('2099-02-29')).toThrow(RangeError);
		expect(() => dayOfYear('2099-3-14')).toThrow(RangeError);
		expect(() => dateOfDay(2099, 366)).toThrow(RangeError);
		expect(() => dateOfDay(2099, 0)).toThrow(RangeError);
	});
});

describe('yearPace: which years have one', () => {
	it('gives the current year a pace dated today when it has no later flight', () => {
		const pace = paceOf(2099, MARCH_14, [flight('2099-02-01', 100)]);
		expect(pace).toMatchObject({
			date: MARCH_14,
			basis: 'today',
			dayOfYear: 73,
			daysInYear: 365,
			percentOfYear: 20
		});
	});

	it('gives the current year a pace with no flight at all', () => {
		const pace = paceOf(2099, MARCH_14, []);
		expect(pace?.date).toBe(MARCH_14);
		expect(pace?.tiers.map((tier) => tier.state)).toEqual(['noPqp', 'noPqp']);
	});

	it('dates the pace today when the latest flight is today', () => {
		expect(paceOf(2099, MARCH_14, [flight(MARCH_14, 100)])?.basis).toBe('today');
	});

	it('dates the pace by a booked flight later in the year, and counts its PQP', () => {
		// A leap year: 2096-03-01 is day 61 of 366.
		const flights = [flight('2096-01-15', 100, true), flight('2096-03-01', 200, true)];
		const pace = paceOf(2096, '2096-02-10', flights);
		expect(pace).toMatchObject({
			date: '2096-03-01',
			basis: 'latestFlight',
			dayOfYear: 61,
			daysInYear: 366,
			percentOfYear: 17
		});
		// 300 PQP x 366 / 61 = 1,800 at December 31.
		expect(pace?.tiers.map((tier) => [tier.pqpTenths, tier.projection?.yearEndTenths])).toEqual([
			[3000, 18000],
			[3000, 18000]
		]);
		// Silver: 1,000 x 61 / 300 = day 203.3, rounded up to 204, which is July 22 in a leap year.
		expect(pace?.tiers[0].projection).toEqual({
			rateHundredths: 180,
			percentOfThreshold: 30,
			yearEndTenths: 18000,
			onPace: true,
			reachDate: '2096-07-22',
			reachMonth: 7,
			shortfallTenths: null
		});
		expect(pace?.tiers[1].projection).toEqual({
			rateHundredths: 90,
			percentOfThreshold: 15,
			yearEndTenths: 18000,
			onPace: false,
			reachDate: null,
			reachMonth: null,
			shortfallTenths: 2000
		});
	});

	it('gives a year not yet started no pace until a flight is saved in it', () => {
		expect(paceOf(2101, '2099-06-15', [])).toBeNull();
		expect(paceOf(2101, '2099-06-15', [], [activity('2101-02-01', 500)])).toBeNull();
		const pace = paceOf(2101, '2099-06-15', [flight('2101-04-10', 100)]);
		expect(pace).toMatchObject({ date: '2101-04-10', basis: 'latestFlight', dayOfYear: 100 });
	});

	it('gives a finished year no pace', () => {
		expect(paceOf(2099, '2100-01-01', [flight('2099-12-31', 100)])).toBeNull();
		expect(paceOf(2096, '2099-06-15', [flight('2096-06-01', 100)])).toBeNull();
	});

	it('gives the last day of the year a pace, with all of the year gone', () => {
		const pace = paceOf(2099, '2099-12-31', [flight('2099-06-01', 500, true)]);
		expect(pace).toMatchObject({ dayOfYear: 365, percentOfYear: 100 });
		expect(pace?.tiers[0].projection).toMatchObject({
			yearEndTenths: 5000,
			reachDate: null,
			shortfallTenths: 5000
		});
	});

	it('gives a year with no thresholds no pace', () => {
		expect(paceOf(2100, '2100-06-01', [flight('2100-02-01', 100)])).toBeNull();
	});

	it('refuses a latest flight that is not in the year', () => {
		const report = yearReport(2099, [], [], entryOf(2099), MARCH_14);
		expect(() => yearPace(report, '2100-01-01')).toThrow(RangeError);
		expect(yearPace(report, null)).toEqual(report.pace);
	});
});

describe('yearPace: each tier', () => {
	it('says a tier met by PQP is met, and does not project it', () => {
		const flights = [flight('2099-01-10', 600, true), flight('2099-02-10', 500, true)];
		const [silver, gold] = tiersOf(2099, MARCH_14, flights);
		expect(silver).toEqual({
			tier: 'silver',
			name: 'Silver',
			state: 'met',
			path: 'pqp',
			pqpTenths: 11000,
			thresholdTenths: 10000,
			unitedFlights: { count: 2, required: 2, needed: 0 },
			projection: null
		});
		expect(gold).toMatchObject({
			state: 'projected',
			path: null,
			unitedFlights: { count: 2, required: 3, needed: 1 }
		});
	});

	it('says a tier met by the combined path is met, and paces the next on PQP alone', () => {
		// 850 PQP is short of Silver's 1,000 alone but meets its combined 800 PQP and 10 PQF.
		const flights = [flight('2099-01-10', 450, true), flight('2099-02-10', 400, true)];
		const [silver, gold] = tiersOf(2099, MARCH_14, flights, [activity('2099-03-01', 0, 8)]);
		expect(silver).toMatchObject({ state: 'met', path: 'combined', projection: null });
		expect(gold).toMatchObject({ state: 'projected', thresholdTenths: 20000 });
		expect(gold.projection?.percentOfThreshold).toBe(42);
	});

	it('says PQP is reached when the United-operated flights are short', () => {
		const [silver, gold] = tiersOf(2099, MARCH_14, [flight('2099-01-10', 1000, true)]);
		expect(silver).toMatchObject({
			state: 'pqpReached',
			path: null,
			unitedFlights: { count: 1, required: 2, needed: 1 },
			projection: null
		});
		expect(gold.state).toBe('projected');
	});

	it('says there is no PQP at 0 and below, and does not project it', () => {
		expect(tiersOf(2099, MARCH_14, [flight('2099-01-10', 0, true)])).toMatchObject([
			{ state: 'noPqp', pqpTenths: 0, projection: null },
			{ state: 'noPqp', projection: null }
		]);
		const below = tiersOf(2099, MARCH_14, [], [activity('2099-01-05', -15)]);
		expect(below.map((tier) => [tier.state, tier.pqpTenths])).toEqual([
			['noPqp', -15],
			['noPqp', -15]
		]);
	});

	it('is on pace with a projection exactly at 120% of the threshold', () => {
		// 240 PQP at a fifth of the year is 1,200 at December 31: exactly 120% of Silver.
		const [silver, gold] = tiersOf(2099, MARCH_14, [flight('2099-02-01', 240, true)]);
		expect(silver.projection).toEqual({
			rateHundredths: 120,
			percentOfThreshold: 24,
			yearEndTenths: 12000,
			onPace: true,
			// 1,000 x 73 / 240 = day 304.2, rounded up to 305: November 1.
			reachDate: '2099-11-01',
			reachMonth: 11,
			shortfallTenths: null
		});
		expect(gold.projection).toEqual({
			rateHundredths: 60,
			percentOfThreshold: 12,
			yearEndTenths: 12000,
			onPace: false,
			reachDate: null,
			reachMonth: null,
			shortfallTenths: 8000
		});
	});

	it('is behind pace just under 120%, though it would reach the threshold', () => {
		// 239.9 PQP at a fifth of the year is 1,199.5 at December 31, rounded down to 1,199.
		const [silver, gold] = tiersOf(
			2099,
			MARCH_14,
			[flight('2099-02-01', 239, true)],
			[activity('2099-02-02', 9)]
		);
		expect(silver.projection).toEqual({
			rateHundredths: 119,
			percentOfThreshold: 23,
			yearEndTenths: 11990,
			onPace: false,
			reachDate: '2099-11-01',
			reachMonth: 11,
			shortfallTenths: null
		});
		// The shortfall rounds up with the year-end total rounded down: 2,000 less 1,199.
		expect(gold.projection?.shortfallTenths).toBe(8010);
	});

	it('reaches a threshold on December 31 when the projection is exactly the threshold', () => {
		// 200 PQP at a fifth of the year is 1,000 at December 31.
		const [silver] = tiersOf(2099, MARCH_14, [flight('2099-02-01', 200, true)]);
		expect(silver.projection).toEqual({
			rateHundredths: 100,
			percentOfThreshold: 20,
			yearEndTenths: 10000,
			onPace: false,
			reachDate: '2099-12-31',
			reachMonth: 12,
			shortfallTenths: null
		});
		// A tenth of a PQP less falls short, by a whole PQP once the year-end total is rounded down.
		const [short] = tiersOf(
			2099,
			MARCH_14,
			[flight('2099-02-01', 199, true)],
			[activity('2099-02-02', 9)]
		);
		expect(short.projection).toMatchObject({
			yearEndTenths: 9990,
			reachDate: null,
			shortfallTenths: 10
		});
	});

	it('rounds the share of the threshold down and the share of the year up', () => {
		// 999.9 PQP of 1,000 is 99%, not 100%, and January 1 is 1% of the year gone.
		const [silver] = tiersOf(
			2099,
			'2099-01-01',
			[flight('2099-01-01', 999, true)],
			[activity('2099-01-01', 9)]
		);
		expect(silver.projection?.percentOfThreshold).toBe(99);
		expect(paceOf(2099, '2099-01-01', [])?.percentOfYear).toBe(1);
	});

	it('counts booked flights toward the PQP and the United-operated flights', () => {
		const flights = [flight('2099-02-01', 100, true), flight('2099-09-01', 100, true)];
		const [silver] = tiersOf(2099, MARCH_14, flights);
		expect(silver.pqpTenths).toBe(2000);
		expect(silver.unitedFlights).toEqual({ count: 2, required: 2, needed: 0 });
	});
});

describe('yearPace: the burndown rate', () => {
	/** Silver's and Gold's projections on `today`, from activity alone, in tenths of a PQP. */
	function projectionsOf(year: number, today: string, pqpTenths: number) {
		return tiersOf(year, today, [], [activity(today, pqpTenths)]).map((tier) => tier.projection);
	}

	it.each([
		// 2099-03-14 is a fifth of a common year, and 2096-07-01, day 183, half of a leap year.
		['a common year', 2099, MARCH_14, 2000, 2400],
		['a leap year', 2096, '2096-07-01', 5000, 6000]
	])('is 1.00 and 1.20 exactly on the edges in %s', (_name, year, today, reaches, onPace) => {
		const silver = (pqpTenths: number) => projectionsOf(year, today, pqpTenths)[0];
		expect(silver(reaches)).toMatchObject({
			rateHundredths: 100,
			reachDate: `${year}-12-31`,
			onPace: false
		});
		expect(silver(reaches - 1)).toMatchObject({ rateHundredths: 99, reachDate: null });
		expect(silver(onPace)).toMatchObject({ rateHundredths: 120, onPace: true });
		expect(silver(onPace - 1)).toMatchObject({ rateHundredths: 119, onPace: false });
	});

	it.each([
		[2099, [10000, 20000]],
		[2098, [10010, 20030]],
		[2096, [10000, 20000]]
	])(
		'agrees with the day reached and the verdict at every edge of every day of %i',
		(year, thresholds) => {
			const days = daysInYear(year);
			const checked = { reached: 0, short: 0, onPace: 0, behind: 0 };
			for (let day = 1; day <= days; day += 1) {
				const today = dateOfDay(year, day);
				thresholds.forEach((threshold, index) => {
					for (const percent of [100, 120]) {
						// The fewest tenths whose year-end total is at least this percent of the threshold.
						const edge = Math.ceil((threshold * percent * day) / (100 * days));
						for (const pqpTenths of [edge, edge - 1]) {
							const projection = projectionsOf(year, today, pqpTenths)[index];
							// Late in the year the edge is at or over the threshold, so nothing is projected.
							if (projection === null) continue;
							const { rateHundredths, reachDate, onPace } = projection;
							const at = `${pqpTenths} tenths of ${threshold} on ${today}`;
							expect(rateHundredths >= 100, at).toBe(reachDate !== null);
							expect(rateHundredths >= 120, at).toBe(onPace);
							expect(rateHundredths >= percent, at).toBe(pqpTenths === edge);
							checked[reachDate === null ? 'short' : 'reached'] += 1;
							checked[onPace ? 'onPace' : 'behind'] += 1;
						}
					}
				});
			}
			for (const count of Object.values(checked)) expect(count).toBeGreaterThan(500);
		}
	);

	it('is worked out from the exact year-end total, not the one rounded to a whole PQP', () => {
		// Silver is 1,001 PQP in 2098. On January 1, 3.1 PQP is 1,131.5 at December 31, a rate of
		// 1.1303, where the rounded 1,131 would give 1.1299.
		expect(projectionsOf(2098, '2098-01-01', 31)[0]).toMatchObject({
			rateHundredths: 113,
			yearEndTenths: 11310
		});
		// At a fifth of the year, 240.3 PQP is 1,201.5 at December 31, over the 1,201.2 that is 120%,
		// where the rounded 1,201 is under it. A tenth less is 1,201, which is behind pace.
		expect(projectionsOf(2098, '2098-03-14', 2403)[0]).toMatchObject({
			rateHundredths: 120,
			yearEndTenths: 12010,
			onPace: true
		});
		expect(projectionsOf(2098, '2098-03-14', 2402)[0]).toMatchObject({
			rateHundredths: 119,
			yearEndTenths: 12010,
			onPace: false
		});
	});

	it('rounds down a rate just short of a hundredth', () => {
		// At a fifth of the year, 100 PQP is 500 of Gold's 2,000, and 99.9 PQP is 499.5: 0.24975.
		expect(projectionsOf(2099, MARCH_14, 1000)[1]?.rateHundredths).toBe(25);
		expect(projectionsOf(2099, MARCH_14, 999)[1]?.rateHundredths).toBe(24);
	});

	it('is the share of the threshold on December 31', () => {
		for (const pqpTenths of [1, 5000, 7777, 9999]) {
			for (const projection of projectionsOf(2099, '2099-12-31', pqpTenths)) {
				expect(projection).not.toBeNull();
				expect(projection?.rateHundredths).toBe(projection?.percentOfThreshold);
			}
		}
		expect(projectionsOf(2099, '2099-12-31', 9999)[0]?.rateHundredths).toBe(99);
	});

	it('is given for a year not yet started that a booked flight paces', () => {
		// 2101-04-10 is day 100 of 365, so 100 PQP is 365 at December 31.
		const tiers = tiersOf(2101, '2099-06-15', [flight('2101-04-10', 100)]);
		expect(tiers.map((tier) => tier.projection?.rateHundredths)).toEqual([36, 18]);
	});

	it('is absent for a tier that is met, whose PQP is reached or that has no PQP', () => {
		const rates = (flights: StandingFlight[]) =>
			tiersOf(2099, MARCH_14, flights).map((tier) => [
				tier.state,
				tier.projection?.rateHundredths ?? null
			]);
		expect(rates([flight('2099-01-10', 600, true), flight('2099-02-10', 400, true)])).toEqual([
			['met', null],
			['projected', 250]
		]);
		expect(rates([flight('2099-01-10', 1000, true)])).toEqual([
			['pqpReached', null],
			['projected', 250]
		]);
		expect(rates([])).toEqual([
			['noPqp', null],
			['noPqp', null]
		]);
	});
});
