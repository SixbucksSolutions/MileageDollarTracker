import { describe, expect, it } from 'vitest';
import { validateQualificationYears, type QualificationYear } from './qualification-years.ts';
import {
	groupByYear,
	yearOf,
	yearStanding,
	yearStandings,
	yearTotals,
	type StandingActivity,
	type StandingFlight
} from './year-standing.ts';

// Every row and threshold here is fictional: dates far in the future and made-up values.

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

const [YEAR_2099] = fictionalYears();

function flight(departureDate: string, pqp: number, pqf = false): StandingFlight {
	return { departureDate, pqp, pqf };
}

function activity(date: string, pqpTenths: number, pqf = 0): StandingActivity {
	return { date, pqpTenths, pqf };
}

function silverOf(flights: StandingFlight[], rows: StandingActivity[] = []) {
	return yearStanding(2099, flights, rows, YEAR_2099).tiers[0];
}

describe('yearTotals', () => {
	it('adds PQP in tenths, PQF and United-operated flights from both sources', () => {
		const totals = yearTotals(
			[
				flight('2099-01-05', 300, true),
				flight('2099-02-05', 0, true),
				flight('2099-03-05', 150, false),
				flight('2099-04-05', 0, false)
			],
			[activity('2099-05-01', 125), activity('2099-05-02', 1, 1), activity('2099-05-03', -40)]
		);
		expect(totals).toEqual({
			flightPqpTenths: 4500,
			activityPqpTenths: 86,
			pqpTenths: 4586,
			flightPqf: 2,
			activityPqf: 1,
			pqf: 3,
			flights: 4,
			unitedFlights: 3
		});
	});

	it('adds tenths exactly, where adding decimals would not', () => {
		expect(0.1 + 0.2).not.toBe(0.3);
		const totals = yearTotals([], [activity('2099-01-01', 1), activity('2099-01-02', 2)]);
		expect(totals.pqpTenths).toBe(3);
	});

	it('gives zeros for a year with no rows', () => {
		expect(yearTotals([], [])).toEqual({
			flightPqpTenths: 0,
			activityPqpTenths: 0,
			pqpTenths: 0,
			flightPqf: 0,
			activityPqf: 0,
			pqf: 0,
			flights: 0,
			unitedFlights: 0
		});
	});

	it.each([
		[[flight('2099-01-01', 12.5)], []],
		[[], [activity('2099-01-01', 12.5)]],
		[[], [activity('2099-01-01', 10, 0.5)]]
	])('refuses a value that is not a whole number', (flights, rows) => {
		expect(() => yearTotals(flights, rows)).toThrow(RangeError);
	});
});

describe('yearStanding against a tier', () => {
	it('meets it on PQP alone, and says so when the combined path is met too', () => {
		const silver = silverOf(
			[flight('2099-01-01', 600, true), flight('2099-02-01', 600, true)],
			[activity('2099-03-01', 0, 8)]
		);
		expect(silver).toEqual({
			tier: 'silver',
			name: 'Silver',
			met: true,
			path: 'pqp',
			pqp: { requiredTenths: 10000, differenceTenths: 2000, met: true },
			combined: {
				pqp: { requiredTenths: 8000, differenceTenths: 4000, met: true },
				pqf: { required: 10, difference: 0, met: true }
			},
			unitedFlights: { required: 2, difference: 0, met: true }
		});
	});

	it('meets it on the combined path when PQP alone is short', () => {
		const silver = silverOf(
			[flight('2099-01-01', 450, true), flight('2099-02-01', 400, true)],
			[activity('2099-03-01', 5, 9)]
		);
		expect(silver.met).toBe(true);
		expect(silver.path).toBe('combined');
		expect(silver.pqp).toEqual({ requiredTenths: 10000, differenceTenths: -1495, met: false });
		expect(silver.combined).toEqual({
			pqp: { requiredTenths: 8000, differenceTenths: 505, met: true },
			pqf: { required: 10, difference: 1, met: true }
		});
	});

	it('is short when the combined path has the PQP and not the PQF', () => {
		const silver = silverOf([flight('2099-01-01', 450, true), flight('2099-02-01', 400, true)]);
		expect(silver.met).toBe(false);
		expect(silver.path).toBeNull();
		expect(silver.combined?.pqp.met).toBe(true);
		expect(silver.combined?.pqf).toEqual({ required: 10, difference: -8, met: false });
	});

	it('is short when either path is met but the United-operated flights are not', () => {
		const silver = silverOf([flight('2099-01-01', 1500, true)], [activity('2099-03-01', 0, 20)]);
		expect(silver.pqp.met).toBe(true);
		expect(silver.unitedFlights).toEqual({ required: 2, difference: -1, met: false });
		expect(silver.met).toBe(false);
		expect(silver.path).toBeNull();
	});

	it('does not count a flight that earned nothing toward the United-operated flights', () => {
		const silver = silverOf([flight('2099-01-01', 1500), flight('2099-02-01', 0)]);
		expect(silver.unitedFlights.difference).toBe(-1);
		expect(silver.met).toBe(false);
	});

	it('is short on both paths', () => {
		const silver = silverOf([flight('2099-01-01', 100, true), flight('2099-02-01', 100, true)]);
		expect(silver).toMatchObject({
			met: false,
			path: null,
			pqp: { differenceTenths: -8000, met: false },
			combined: {
				pqp: { differenceTenths: -6000, met: false },
				pqf: { difference: -8, met: false }
			},
			unitedFlights: { difference: 0, met: true }
		});
	});

	it('meets a threshold reached exactly, and misses one short by a tenth', () => {
		const exact = silverOf(
			[flight('2099-01-01', 999), flight('2099-02-01', 0, true)],
			[activity('2099-03-01', 4), activity('2099-03-02', 6)]
		);
		expect(exact.pqp).toEqual({ requiredTenths: 10000, differenceTenths: 0, met: true });
		expect(exact.met).toBe(true);

		const short = silverOf(
			[flight('2099-01-01', 999), flight('2099-02-01', 0, true)],
			[activity('2099-03-01', 4), activity('2099-03-02', 5)]
		);
		expect(short.pqp).toEqual({ requiredTenths: 10000, differenceTenths: -1, met: false });
		expect(short.met).toBe(false);
	});

	it('takes a negative activity row off the year’s PQP', () => {
		const flights = [flight('2099-01-01', 600, true), flight('2099-02-01', 400, true)];
		expect(silverOf(flights).met).toBe(true);
		const silver = silverOf(flights, [activity('2099-06-01', -15)]);
		expect(silver.pqp.differenceTenths).toBe(-15);
		expect(silver.met).toBe(false);
	});

	it('gives a tier with no combined path no combined margins', () => {
		const gold = yearStanding(
			2099,
			[flight('2099-01-01', 900, true), flight('2099-02-01', 900, true)],
			[activity('2099-03-01', 2000, 0)],
			YEAR_2099
		).tiers[1];
		expect(gold).toEqual({
			tier: 'gold',
			name: 'Gold',
			met: false,
			path: null,
			pqp: { requiredTenths: 20000, differenceTenths: 0, met: true },
			combined: null,
			unitedFlights: { required: 3, difference: -1, met: false }
		});
	});

	it('gives the year its thresholds’ source and every tier in order', () => {
		const standing = yearStanding(2099, [], [], YEAR_2099);
		expect(standing.year).toBe(2099);
		expect(standing.thresholds).toEqual({
			statusYear: 2100,
			source: 'https://example.com/fictional-thresholds',
			checked: '2099-01-01'
		});
		expect(standing.tiers.map((tier) => tier.tier)).toEqual(['silver', 'gold']);
	});

	it('gives a year with no entry its totals and no tiers', () => {
		const standing = yearStanding(2150, [flight('2150-07-04', 250, true)], [], null);
		expect(standing).toMatchObject({
			year: 2150,
			totals: { pqpTenths: 2500, pqf: 1, unitedFlights: 1 },
			thresholds: null,
			tiers: []
		});
	});

	it('survives a JSON round trip unchanged', () => {
		const standing = yearStanding(
			2099,
			[flight('2099-01-01', 450, true)],
			[activity('2099-03-01', -5, 1)],
			YEAR_2099
		);
		expect(JSON.parse(JSON.stringify(standing))).toEqual(standing);
	});

	it('refuses a row from another year, and another year’s entry', () => {
		expect(() => yearStanding(2099, [flight('2100-01-01', 1)], [], YEAR_2099)).toThrow(RangeError);
		expect(() => yearStanding(2099, [], [activity('2098-12-31', 1)], YEAR_2099)).toThrow(
			RangeError
		);
		expect(() => yearStanding(2100, [], [], YEAR_2099)).toThrow(RangeError);
	});
});

describe('yearOf', () => {
	it('reads the year of a date', () => {
		expect(yearOf('2099-12-31')).toBe(2099);
	});

	it.each([
		'2099',
		'99-01-01',
		'',
		'2099-1-1',
		'2099-13-01',
		'2099-00-10',
		'2099-12-32',
		'2099-13-99'
	])('refuses %j', (date) => {
		expect(() => yearOf(date)).toThrow(RangeError);
	});
});

describe('groupByYear', () => {
	it('puts a flight in the year of its departure date and a row in the year of its date', () => {
		const lastFlight = flight('2099-12-31', 100);
		const firstFlight = flight('2100-01-01', 200);
		const lastRow = activity('2099-12-31', 10);
		const firstRow = activity('2100-01-01', 20);
		expect(groupByYear([firstFlight, lastFlight], [firstRow, lastRow])).toEqual([
			{ year: 2099, flights: [lastFlight], activity: [lastRow] },
			{ year: 2100, flights: [firstFlight], activity: [firstRow] }
		]);
	});

	it('keeps a year with only activity', () => {
		expect(groupByYear([], [activity('2120-06-01', 10)])).toEqual([
			{ year: 2120, flights: [], activity: [activity('2120-06-01', 10)] }
		]);
	});

	it('keeps each row’s other fields', () => {
		const row = { ...flight('2099-05-05', 100), origin: 'SFO', destination: 'ORD' };
		expect(groupByYear([row], [])[0].flights[0]).toBe(row);
	});
});

describe('yearStandings', () => {
	it('gives every year with rows or an entry, sorted, each with its own entry', () => {
		const standings = yearStandings(
			[flight('2100-03-01', 500, true), flight('2099-03-01', 700, true)],
			[activity('2098-11-01', 15)],
			fictionalYears()
		);
		expect(standings.map((standing) => standing.year)).toEqual([2098, 2099, 2100, 2101]);
		expect(standings.map((standing) => standing.tiers.length)).toEqual([0, 2, 0, 2]);
		expect(standings.map((standing) => standing.totals.pqpTenths)).toEqual([15, 7000, 5000, 0]);
		expect(standings[3].thresholds?.statusYear).toBe(2102);
	});

	it('gives nothing for no rows and no entries', () => {
		expect(yearStandings([], [], [])).toEqual([]);
	});
});
