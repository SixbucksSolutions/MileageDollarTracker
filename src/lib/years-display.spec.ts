import { describe, expect, it } from 'vitest';
import { validateQualificationYears, type QualificationYear } from './qualification-years.ts';
import {
	asOfText,
	countMarginText,
	flownSection,
	formatCount,
	hasCombinedPath,
	pqpMarginText,
	tierHeadline,
	tierLines,
	totalRows,
	yearHeading
} from './years-display.ts';
import {
	yearReport,
	type StandingActivity,
	type StandingFlight,
	type YearReport
} from './year-standing.ts';

// Every row and threshold here is fictional: dates far in the future and made-up values.

function fictionalYears(): QualificationYear[] {
	const check = validateQualificationYears({
		years: [
			{
				activityYear: 2099,
				statusYear: 2100,
				source: 'https://example.com/fictional-thresholds',
				checked: '2099-01-01',
				tiers: {
					silver: { pqp: 1000, combined: { pqp: 800, pqf: 10 }, unitedFlights: 2 },
					gold: { pqp: 2000, unitedFlights: 3 }
				}
			},
			{
				// A year with no combined path in either tier.
				activityYear: 2101,
				statusYear: 2102,
				source: 'https://example.com/fictional-thresholds',
				checked: '2099-01-01',
				tiers: {
					silver: { pqp: 6000, unitedFlights: 4 },
					gold: { pqp: 12000, unitedFlights: 4 }
				}
			}
		]
	});
	if (!check.ok) throw new Error(check.errors.join('\n'));
	return check.years;
}

const [Y2099, Y2101] = fictionalYears();

function flight(departureDate: string, pqp: number, pqf = false): StandingFlight {
	return { departureDate, pqp, pqf };
}

function activity(date: string, pqpTenths: number, pqf = 0): StandingActivity {
	return { date, pqpTenths, pqf };
}

const TODAY = '2099-06-15';

// Everything in 2099 is flown by the day of this report, and Silver is met on PQP alone.
const MET: YearReport = yearReport(
	2099,
	[
		flight('2099-01-05', 600, true),
		flight('2099-02-05', 450, true),
		flight('2099-03-05', 400, true)
	],
	[activity('2099-04-01', 125)],
	Y2099,
	'2100-01-01'
);

// Short of Silver on PQP, and of the PQF for the combined path.
const SHORT: YearReport = yearReport(
	2099,
	[flight('2099-01-05', 300, true), flight('2099-02-05', 200)],
	[activity('2099-04-01', 5)],
	Y2099,
	'2100-01-01'
);

// The same year with a flight booked after TODAY, so Silver is met only with it counted.
const BOOKED: YearReport = yearReport(
	2099,
	[flight('2099-03-01', 600, true), flight('2099-06-15', 200), flight('2099-09-01', 700, true)],
	[activity('2099-04-01', 125)],
	Y2099,
	TODAY
);

const NO_THRESHOLDS: YearReport = yearReport(
	2100,
	[flight('2100-01-05', 1234, true)],
	[activity('2100-02-01', 12505), activity('2100-02-02', -105)],
	null,
	'2100-06-01'
);

describe('formatCount', () => {
	it('puts a comma between each group of three digits', () => {
		expect([0, 7, 999, 1000, 1234567, -2500].map(formatCount)).toEqual([
			'0',
			'7',
			'999',
			'1,000',
			'1,234,567',
			'-2,500'
		]);
	});

	it('refuses a number that is not a whole number', () => {
		expect(() => formatCount(1.5)).toThrow(RangeError);
	});
});

describe('the margins', () => {
	it('say over, exactly met or short, with the distance and never a sign', () => {
		const pqp = (differenceTenths: number) =>
			pqpMarginText({ requiredTenths: 10000, differenceTenths, met: differenceTenths >= 0 });
		expect(pqp(12345)).toBe('1,234.5 over');
		expect(pqp(0)).toBe('exactly met');
		expect(pqp(-8000)).toBe('short by 800');
		expect(pqp(-5)).toBe('short by 0.5');
		const count = (difference: number) =>
			countMarginText({ required: 4, difference, met: difference >= 0 });
		expect(count(3)).toBe('3 over');
		expect(count(0)).toBe('exactly met');
		expect(count(-1)).toBe('short by 1');
	});
});

describe('yearHeading', () => {
	it('names the activity year and the status year', () => {
		expect(yearHeading(MET)).toBe('2099 activity, for 2100 status');
	});

	it('names only the activity year when the year has no thresholds', () => {
		expect(yearHeading(NO_THRESHOLDS)).toBe('2100 activity');
	});
});

describe('a year that met Silver', () => {
	it('shows its totals, with PQF because the year has a combined path', () => {
		expect(hasCombinedPath(MET)).toBe(true);
		expect(totalRows(MET)).toEqual([
			{ label: 'PQP from flights', value: '1,450' },
			{ label: 'PQP from activity', value: '12.5' },
			{ label: 'PQP in all', value: '1,462.5' },
			{ label: 'PQF', value: '3' },
			{ label: 'United-operated flights', value: '3' }
		]);
	});

	it('says met by PQP alone, and by how much each threshold is exceeded or short', () => {
		const [silver, gold] = MET.tiers;
		expect(tierHeadline(silver)).toBe('Silver: met by PQP alone');
		expect(tierLines(silver)).toEqual([
			'PQP alone: 1,000 needed, 462.5 over',
			'PQP with PQF: 800 PQP, 662.5 over; 10 PQF, short by 7',
			'United-operated flights: 2 needed, 1 over'
		]);
		expect(tierHeadline(gold)).toBe('Gold: not met');
		expect(tierLines(gold)).toEqual([
			'PQP alone: 2,000 needed, short by 537.5',
			'United-operated flights: 3 needed, exactly met'
		]);
	});

	it('has no booked flights, so it gives no booked wording and no flown-alone line', () => {
		expect(flownSection(MET)).toBeNull();
		for (const row of totalRows(MET)) expect(row.value).not.toContain('booked');
	});
});

describe('a year that fell short', () => {
	it('says not met, and by how much each threshold is short', () => {
		const [silver] = SHORT.tiers;
		expect(tierHeadline(silver)).toBe('Silver: not met');
		expect(tierLines(silver)).toEqual([
			'PQP alone: 1,000 needed, short by 499.5',
			'PQP with PQF: 800 PQP, short by 299.5; 10 PQF, short by 9',
			'United-operated flights: 2 needed, exactly met'
		]);
		expect(totalRows(SHORT)[2]).toEqual({ label: 'PQP in all', value: '500.5' });
	});
});

describe('a year met by the combined path', () => {
	it('says met by PQP and PQF', () => {
		const combined = yearReport(
			2099,
			[
				...Array.from({ length: 10 }, (_, index) => flight(`2099-01-${10 + index}`, 85, true)),
				flight('2099-02-01', 0)
			],
			[],
			Y2099,
			'2100-01-01'
		);
		const [silver] = combined.tiers;
		expect(tierHeadline(silver)).toBe('Silver: met by PQP and PQF');
		expect(tierLines(silver)[1]).toBe('PQP with PQF: 800 PQP, 50 over; 10 PQF, exactly met');
		expect(tierLines(silver)[0]).toBe('PQP alone: 1,000 needed, short by 150');
	});
});

describe('a year with no combined path', () => {
	it('leaves out PQF, and the combined line', () => {
		const year = yearReport(2101, [flight('2101-01-05', 7000, true)], [], Y2101, '2102-01-01');
		expect(hasCombinedPath(year)).toBe(false);
		expect(totalRows(year).map((row) => row.label)).toEqual([
			'PQP from flights',
			'PQP from activity',
			'PQP in all',
			'United-operated flights'
		]);
		expect(tierLines(year.tiers[0])).toEqual([
			'PQP alone: 6,000 needed, 1,000 over',
			'United-operated flights: 4 needed, short by 3'
		]);
		expect(tierHeadline(year.tiers[0])).toBe('Silver: not met');
	});
});

describe('a year with no thresholds', () => {
	it('shows its totals without PQF, and has no tier to show', () => {
		expect(NO_THRESHOLDS.tiers).toEqual([]);
		expect(totalRows(NO_THRESHOLDS)).toEqual([
			{ label: 'PQP from flights', value: '1,234' },
			{ label: 'PQP from activity', value: '1,240' },
			{ label: 'PQP in all', value: '2,474' },
			{ label: 'United-operated flights', value: '1' }
		]);
		expect(flownSection(NO_THRESHOLDS)).toBeNull();
	});
});

describe('a year with booked flights', () => {
	it('counts them in the headline and says how much of the PQP and the flights is booked', () => {
		expect(totalRows(BOOKED)).toEqual([
			{ label: 'PQP from flights', value: '1,500, of which 700 is booked' },
			{ label: 'PQP from activity', value: '12.5' },
			{ label: 'PQP in all', value: '1,512.5' },
			{ label: 'PQF', value: '2, of which 1 is booked' },
			{ label: 'United-operated flights', value: '3, of which 1 is booked' }
		]);
		expect(tierHeadline(BOOKED.tiers[0])).toBe('Silver: met by PQP alone');
		expect(tierLines(BOOKED.tiers[0])[0]).toBe('PQP alone: 1,000 needed, 512.5 over');
	});

	it('gives the standing without the booked flights as a heading and a line for each tier', () => {
		expect(flownSection(BOOKED)).toEqual({
			heading: 'Without booked flights: 812.5 PQP',
			lines: [
				'Silver: not met (PQP alone short by 187.5; PQP with PQF: PQF short by 9)',
				'Gold: not met (PQP alone short by 1,187.5; United-operated flights short by 1)'
			]
		});
	});

	it('says met without the booked flights when the flown flights are enough', () => {
		const year = yearReport(
			2099,
			[flight('2099-01-05', 1100), flight('2099-02-05', 100), flight('2099-09-01', 50)],
			[],
			Y2099,
			TODAY
		);
		expect(flownSection(year)).toEqual({
			heading: 'Without booked flights: 1,200 PQP',
			lines: [
				'Silver: met by PQP alone',
				'Gold: not met (PQP alone short by 800; United-operated flights short by 1)'
			]
		});
	});

	it('names the PQP and the PQF of the combined path when both are short', () => {
		const year = yearReport(
			2099,
			[flight('2099-01-05', 300, true), flight('2099-09-01', 50)],
			[],
			Y2099,
			TODAY
		);
		expect(flownSection(year)?.lines[0]).toBe(
			'Silver: not met (PQP alone short by 700; PQP with PQF: PQP short by 500, PQF short by 9; ' +
				'United-operated flights short by 1)'
		);
	});

	it('says only the flights when the PQP is met and the flights are too few', () => {
		const year = yearReport(
			2099,
			[flight('2099-01-05', 1500), flight('2099-09-01', 50)],
			[],
			Y2099,
			TODAY
		);
		expect(flownSection(year)?.lines[0]).toBe(
			'Silver: not met (United-operated flights short by 1)'
		);
	});

	it('says is for one booked and are for any other count, and is for a PQP amount', () => {
		const booked = (...dates: string[]) =>
			totalRows(
				yearReport(
					2099,
					dates.map((date) => flight(date, 100, true)),
					[],
					Y2099,
					TODAY
				)
			);
		const lastTwo = (rows: ReturnType<typeof totalRows>) => rows.slice(-2).map((row) => row.value);
		expect(lastTwo(booked('2099-01-05', '2099-07-01'))).toEqual([
			'2, of which 1 is booked',
			'2, of which 1 is booked'
		]);
		expect(lastTwo(booked('2099-01-05', '2099-07-01', '2099-08-01'))).toEqual([
			'3, of which 2 are booked',
			'3, of which 2 are booked'
		]);
		expect(lastTwo(booked('2099-07-01', '2099-08-01', '2099-09-01'))).toEqual([
			'3, of which 3 are booked',
			'3, of which 3 are booked'
		]);
		expect(booked('2099-07-01', '2099-08-01')[0].value).toBe('200, of which 200 is booked');
	});
});

describe('a tier whose PQP is met but whose United-operated flights are too few', () => {
	const year = yearReport(2099, [flight('2099-01-05', 1500)], [], Y2099, '2100-01-01');

	it('is not met, with the PQP over and the flights short', () => {
		const [silver] = year.tiers;
		expect(tierHeadline(silver)).toBe('Silver: not met');
		expect(tierLines(silver)).toEqual([
			'PQP alone: 1,000 needed, 500 over',
			'PQP with PQF: 800 PQP, 700 over; 10 PQF, short by 10',
			'United-operated flights: 2 needed, short by 1'
		]);
	});
});

describe('asOfText', () => {
	it('names the day that counted as today', () => {
		expect(asOfText('2099-06-15')).toBe(
			'Booked: flights dated after 2099-06-15, which is today in UTC. ' +
				'Booked flights count in every total and standing below, except under the heading ' +
				'that says without them.'
		);
	});
});
