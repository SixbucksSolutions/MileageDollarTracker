import { describe, expect, it } from 'vitest';
import { validateQualificationYears, type QualificationYear } from './qualification-years.ts';
import type { EstimateLine } from './estimate.ts';
import { reportFlightRows, type TierToBook } from './pace-display.ts';
import {
	asOfText,
	countMarginText,
	countRows,
	flightCostsTable,
	flightsText,
	flownSection,
	formatCount,
	formatDollars,
	formatDollarsPerMile,
	formatPqpPerDollar,
	hasCombinedPath,
	noteText,
	pqpMarginText,
	pqpProjection,
	pqpSum,
	requestedYear,
	shownYear,
	tierHeadline,
	tierLists,
	toBookList,
	yearHeading,
	yearOptions,
	type NumberList
} from './years-display.ts';
import { costed, costFlight } from './years-reads.fixtures.ts';
import {
	yearReport,
	type StandingActivity,
	type StandingFlight,
	type TierStanding,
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

/** A number list as the page reads: its heading, then each row with the words after its number. */
function read({ heading, rows }: NumberList): string[] {
	return [
		heading,
		...rows.map(({ label, value, note }) => {
			const words = noteText(note);
			return `${label}: ${value}${words === null ? '' : ` ${words}`}`;
		})
	];
}

/** The first of a tier's lists, its PQP and nothing else, as `read` gives it. */
function readPqp(report: YearReport, tier: TierStanding): string[] {
	return read(tierLists(report, tier)[0]);
}

function activity(date: string, pqpTenths: number, pqf = 0): StandingActivity {
	return { date, description: 'Fictional activity', pqpTenths, pqf, annualRecurring: false };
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

// Finished by the day of this report, with no combined path: Silver is met and Gold short.
const ONE_PATH: YearReport = yearReport(
	2101,
	['01', '02', '03', '04'].map((month) => flight(`2101-${month}-05`, 1875, true)),
	[],
	Y2101,
	'2102-01-01'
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

/** The year's counts as the page asks for them, beside its rows of checks. */
function counted(report: YearReport) {
	return countRows(report, reportFlightRows(report));
}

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
		expect(yearHeading(MET)).toBe('2100 Status (2099 Activity)');
	});

	it('names only the activity year when the year has no thresholds', () => {
		expect(yearHeading(NO_THRESHOLDS)).toBe('2100 Activity');
	});
});

describe('a year that met Silver', () => {
	it('shows its PQP as a sum, and its PQF because the year has a combined path', () => {
		expect(hasCombinedPath(MET)).toBe(true);
		expect(pqpSum(MET)).toEqual({
			heading: 'PQP Earned/Booked',
			aligned: true,
			rows: [
				{ label: 'Flights', value: '1,450', note: null },
				{ label: 'Activity', value: '12.5', note: null },
				{ label: 'Total', value: '1,462.5', note: null }
			]
		});
		expect(counted(MET)).toEqual([{ label: 'PQF', value: '3', note: null, computerOnly: false }]);
	});

	it('says met by PQP alone, with each tier’s PQP needed and earned', () => {
		const [silver, gold] = MET.tiers;
		expect(tierHeadline(MET, silver)).toBe('Silver: met by PQP alone');
		expect(tierLists(MET, silver)).toEqual([
			{
				heading: 'PQP alone',
				aligned: true,
				rows: [
					{ label: 'Needed', value: '1,000', note: null },
					{ label: 'Earned', value: '1,462.5', note: '(146%, 462.5 PQP over)' }
				]
			},
			{
				heading: 'PQP with PQF',
				aligned: false,
				rows: [
					{ label: 'Needed', value: '800 PQP and 10 PQF', note: null },
					{
						label: 'Earned',
						value: '1,462.5 PQP (182%, 662.5 PQP over) and 3 PQF (30%, 7 PQF low)',
						note: null
					}
				]
			}
		]);
		expect(tierHeadline(MET, gold)).toBe('Gold: not met');
	});

	it('follows the year and not the tier: Gold has no combined path here and still says alone', () => {
		const gold = MET.tiers[1];
		expect(gold.combined).toBeNull();
		expect(tierLists(MET, gold)).toHaveLength(1);
		expect(readPqp(MET, gold)).toEqual([
			'PQP alone',
			'Needed: 2,000',
			'Earned: 1,462.5 (73%, 537.5 PQP low)'
		]);
	});

	it('has no booked flights, so it gives no booked wording and no flown-alone line', () => {
		expect(flownSection(MET)).toBeNull();
		for (const { note } of [...pqpSum(MET).rows, ...counted(MET)]) expect(note).toBeNull();
	});
});

describe('a year that fell short', () => {
	it('says not met, and by how much each threshold is short', () => {
		const [silver] = SHORT.tiers;
		expect(tierHeadline(SHORT, silver)).toBe('Silver: not met');
		expect(readPqp(SHORT, silver)).toEqual([
			'PQP alone',
			'Needed: 1,000',
			'Earned: 500.5 (50%, 499.5 PQP low)'
		]);
		expect(read(tierLists(SHORT, silver)[1])).toEqual([
			'PQP with PQF',
			'Needed: 800 PQP and 10 PQF',
			'Earned: 500.5 PQP (62%, 299.5 PQP low) and 1 PQF (10%, 9 PQF low)'
		]);
		expect(read(pqpSum(SHORT))).toEqual([
			'PQP Earned/Booked',
			'Flights: 500',
			'Activity: 0.5',
			'Total: 500.5'
		]);
	});
});

describe('a year that met both paths', () => {
	it('still says met by PQP alone, with both paths in its lists (card #144)', () => {
		const both = yearReport(
			2099,
			[flight('2099-01-05', 600, true), flight('2099-02-05', 650, true)],
			[activity('2099-04-01', 0, 8)],
			Y2099,
			'2100-01-01'
		);
		const [silver] = both.tiers;
		expect(tierHeadline(both, silver)).toBe('Silver: met by PQP alone');
		expect(tierLists(both, silver).map(read)).toEqual([
			['PQP alone', 'Needed: 1,000', 'Earned: 1,250 (125%, 250 PQP over)'],
			[
				'PQP with PQF',
				'Needed: 800 PQP and 10 PQF',
				'Earned: 1,250 PQP (156%, 450 PQP over) and 10 PQF (100%, exactly met)'
			]
		]);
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
		expect(tierHeadline(combined, silver)).toBe('Silver: met by PQP and PQF');
		expect(read(tierLists(combined, silver)[1])[2]).toBe(
			'Earned: 850 PQP (106%, 50 PQP over) and 10 PQF (100%, exactly met)'
		);
		expect(readPqp(combined, silver)).toEqual([
			'PQP alone',
			'Needed: 1,000',
			'Earned: 850 (85%, 150 PQP low)'
		]);
	});
});

describe('a year with no combined path', () => {
	it('leaves out PQF and the combined path, and says nothing of alone', () => {
		expect(hasCombinedPath(ONE_PATH)).toBe(false);
		expect(counted(ONE_PATH)).toEqual([]);
		const [silver, gold] = ONE_PATH.tiers;
		expect(tierHeadline(ONE_PATH, silver)).toBe('Silver: met');
		expect(tierHeadline(ONE_PATH, gold)).toBe('Gold: not met');
		expect(readPqp(ONE_PATH, silver)).toEqual([
			'PQP',
			'Needed: 6,000',
			'Earned: 7,500 (125%, 1,500 PQP over)'
		]);
		expect(readPqp(ONE_PATH, gold)).toEqual([
			'PQP',
			'Needed: 12,000',
			'Earned: 7,500 (62%, 4,500 PQP low)'
		]);
		expect(ONE_PATH.tiers.map((tier) => tierLists(ONE_PATH, tier).length)).toEqual([1, 1]);
	});

	it('says nothing of alone without its booked flights either', () => {
		const year = yearReport(
			2101,
			[
				...['01', '02', '03', '04'].map((month) => flight(`2101-${month}-05`, 1600)),
				flight('2101-09-01', 100)
			],
			[],
			Y2101,
			'2101-06-15'
		);
		expect(flownSection(year)?.lines).toEqual([
			'Silver: met',
			'Gold: not met (PQP short by 5,600)'
		]);
	});
});

describe('a year with no thresholds', () => {
	it('shows its totals without PQF, and has no tier to show', () => {
		expect(NO_THRESHOLDS.tiers).toEqual([]);
		expect(read(pqpSum(NO_THRESHOLDS))).toEqual([
			'PQP Earned/Booked',
			'Flights: 1,234',
			'Activity: 1,240',
			'Total: 2,474'
		]);
		expect(counted(NO_THRESHOLDS)).toEqual([
			{ label: 'United-operated flights', value: '1', note: null, computerOnly: true }
		]);
		expect(flownSection(NO_THRESHOLDS)).toBeNull();
	});
});

describe('a year whose activity takes PQP away', () => {
	it('writes every PQP below zero with the minus sign U+2212, in the sum and in each tier', () => {
		const year = yearReport(
			2099,
			[flight('2099-01-05', 300), flight('2099-09-01', 50)],
			[activity('2099-04-01', -8505)],
			Y2099,
			TODAY
		);
		const [silver] = year.tiers;
		expect(read(pqpSum(year))).toEqual([
			'PQP Earned/Booked',
			'Flights: 350 of which 50 is booked',
			'Activity: \u2212850.5',
			'Total: \u2212500.5'
		]);
		// A PQP below zero has no share of the threshold.
		expect(readPqp(year, silver)[2]).toBe('Earned: \u2212500.5 (1,500.5 PQP low)');
		expect(read(tierLists(year, silver)[1])[2]).toBe(
			'Earned: \u2212500.5 PQP (1,300.5 PQP low) and 0 PQF (0%, 10 PQF low)'
		);
		expect(flownSection(year)?.heading).toBe('Without booked flights: \u2212550.5 PQP');
	});
});

describe('a year with booked flights', () => {
	it('counts them in the headline and says how much of the PQP and the PQF is booked', () => {
		expect(pqpSum(BOOKED).rows).toEqual([
			{ label: 'Flights', value: '1,500', note: 'of which 700 is booked' },
			{ label: 'Activity', value: '12.5', note: null },
			{ label: 'Total', value: '1,512.5', note: null }
		]);
		expect(counted(BOOKED)).toEqual([
			{ label: 'PQF', value: '2', note: 'of which 1 is booked', computerOnly: false }
		]);
		expect(tierHeadline(BOOKED, BOOKED.tiers[0])).toBe('Silver: met by PQP alone');
		expect(readPqp(BOOKED, BOOKED.tiers[0])[2]).toBe('Earned: 1,512.5 (151%, 512.5 PQP over)');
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
		const booked = (entry: QualificationYear | null, ...dates: string[]) =>
			yearReport(
				2099,
				dates.map((date) => flight(date, 100, true)),
				[],
				entry,
				TODAY
			);
		// The PQF of a year with a combined path, and the flights of one with no thresholds.
		const counts = (...dates: string[]) =>
			[Y2099, null]
				.flatMap((entry) => counted(booked(entry, ...dates)))
				.map(({ value, note }) => `${value} ${noteText(note) ?? ''}`);
		expect(counts('2099-01-05', '2099-07-01')).toEqual([
			'2 of which 1 is booked',
			'2 of which 1 is booked'
		]);
		expect(counts('2099-01-05', '2099-07-01', '2099-08-01')).toEqual([
			'3 of which 2 are booked',
			'3 of which 2 are booked'
		]);
		expect(counts('2099-07-01', '2099-08-01', '2099-09-01')).toEqual([
			'3 of which 3 are booked',
			'3 of which 3 are booked'
		]);
		expect(read(pqpSum(booked(Y2099, '2099-07-01', '2099-08-01')))[1]).toBe(
			'Flights: 200 of which 200 is booked'
		);
	});
});

describe('a tier whose PQP is met but whose United-operated flights are too few', () => {
	const year = yearReport(2099, [flight('2099-01-05', 1500)], [], Y2099, '2100-01-01');

	it('is not met, with the PQP over', () => {
		const [silver] = year.tiers;
		expect(tierHeadline(year, silver)).toBe('Silver: not met');
		expect(readPqp(year, silver)).toEqual([
			'PQP alone',
			'Needed: 1,000',
			'Earned: 1,500 (150%, 500 PQP over)'
		]);
		expect(read(tierLists(year, silver)[1])[2]).toBe(
			'Earned: 1,500 PQP (187%, 700 PQP over) and 0 PQF (0%, 10 PQF low)'
		);
	});
});

describe('what follows the PQP earned toward a threshold', () => {
	/** The earned row of a tier with made-up tenths of PQP, against a threshold in tenths. */
	const earned = (earnedTenths: number, requiredTenths = 60000) => {
		const differenceTenths = earnedTenths - requiredTenths;
		const pqp = { requiredTenths, differenceTenths, met: differenceTenths >= 0 };
		return readPqp(ONE_PATH, { ...ONE_PATH.tiers[0], pqp })[2];
	};

	it('is the share and how far it is, over, under and exactly at the threshold', () => {
		expect(earned(75000)).toBe('Earned: 7,500 (125%, 1,500 PQP over)');
		expect(earned(75000, 120000)).toBe('Earned: 7,500 (62%, 4,500 PQP low)');
		expect(earned(60000)).toBe('Earned: 6,000 (100%, exactly met)');
		expect(earned(0)).toBe('Earned: 0 (0%, 6,000 PQP low)');
	});

	it('rounds the share down, so that a tenth short is 99% and a tenth over is 100%', () => {
		expect(earned(59999)).toBe('Earned: 5,999.9 (99%, 0.1 PQP low)');
		expect(earned(59995)).toBe('Earned: 5,999.5 (99%, 0.5 PQP low)');
		expect(earned(60001)).toBe('Earned: 6,000.1 (100%, 0.1 PQP over)');
		expect(earned(60005)).toBe('Earned: 6,000.5 (100%, 0.5 PQP over)');
		// Exact shares, which a float would round down to the percent under: 29%, 57% and 58%.
		expect([17400, 34200, 34800].map((tenths) => earned(tenths))).toEqual([
			'Earned: 1,740 (29%, 4,260 PQP low)',
			'Earned: 3,420 (57%, 2,580 PQP low)',
			'Earned: 3,480 (58%, 2,520 PQP low)'
		]);
	});

	it('puts commas in a large share', () => {
		expect(earned(120000, 100)).toBe('Earned: 12,000 (120,000%, 11,990 PQP over)');
	});

	it('has no share over a threshold of zero, or for a PQP below zero', () => {
		expect(earned(5000, 0)).toBe('Earned: 500 (500 PQP over)');
		expect(earned(0, 0)).toBe('Earned: 0 (exactly met)');
		expect(earned(-5000, 0)).toBe('Earned: \u2212500 (500 PQP low)');
		expect(earned(-5000)).toBe('Earned: \u2212500 (6,500 PQP low)');
	});
});

describe('asOfText', () => {
	it('names the day that counted as today', () => {
		const { text, computerOnly, end } = asOfText('2099-06-15');
		expect(text + computerOnly + end).toBe(
			'Booked: flights dated after 2099-06-15, which is today in UTC. ' +
				'Booked flights count in every total and standing below, except under the heading ' +
				'that says without them.'
		);
	});

	it('is a whole sentence without the words about the heading that only a computer shows', () => {
		const { text, end } = asOfText('2099-06-15');
		expect(text + end).toBe(
			'Booked: flights dated after 2099-06-15, which is today in UTC. ' +
				'Booked flights count in every total and standing below.'
		);
	});
});

describe('what a combined path needs and has earned', () => {
	/** The earned row of the combined path, from made-up tenths of PQP and a made-up count of PQF. */
	const earned = (pqpTenths: number, pqf: number, [needTenths, needPqf] = [50000, 15]) => {
		const combined = {
			pqp: {
				requiredTenths: needTenths,
				differenceTenths: pqpTenths - needTenths,
				met: pqpTenths >= needTenths
			},
			pqf: { required: needPqf, difference: pqf - needPqf, met: pqf >= needPqf }
		};
		return read(tierLists(MET, { ...MET.tiers[0], combined })[1]);
	};

	it('says the share and how far it is for the PQP and then the PQF, over, at and under', () => {
		expect(earned(45000, 12)).toEqual([
			'PQP with PQF',
			'Needed: 5,000 PQP and 15 PQF',
			'Earned: 4,500 PQP (90%, 500 PQP low) and 12 PQF (80%, 3 PQF low)'
		]);
		expect(earned(62500, 15)[2]).toBe(
			'Earned: 6,250 PQP (125%, 1,250 PQP over) and 15 PQF (100%, exactly met)'
		);
		expect(earned(50000, 18)[2]).toBe(
			'Earned: 5,000 PQP (100%, exactly met) and 18 PQF (120%, 3 PQF over)'
		);
	});

	it('never says 100% for a part that is short', () => {
		expect(earned(49999, 299, [50000, 300])[2]).toBe(
			'Earned: 4,999.9 PQP (99%, 0.1 PQP low) and 299 PQF (99%, 1 PQF low)'
		);
	});

	it('has no share over a threshold of zero, or for a PQP below zero', () => {
		expect(earned(5, 2, [0, 0])).toEqual([
			'PQP with PQF',
			'Needed: 0 PQP and 0 PQF',
			'Earned: 0.5 PQP (0.5 PQP over) and 2 PQF (2 PQF over)'
		]);
		expect(earned(-5000, 0)[2]).toBe(
			'Earned: \u2212500 PQP (5,500 PQP low) and 0 PQF (0%, 15 PQF low)'
		);
	});

	it('has no signed difference and no percentage below zero in any list of any year', () => {
		for (const report of [MET, SHORT, BOOKED, ONE_PATH]) {
			for (const tier of report.tiers) {
				const words = tierLists(report, tier).flatMap(read).join(' ');
				expect(words).not.toMatch(/delta|[+\u2212-]/);
			}
		}
	});
});

describe('pqpProjection', () => {
	const estimate = (
		currentTenths: number,
		flights: EstimateLine | null,
		activity: EstimateLine | null
	): YearReport => ({
		...MET,
		asOf: TODAY,
		pace: {
			tiers: [],
			estimate: {
				currentTenths,
				flights,
				activity,
				yearEndTenths: currentTenths + (flights?.pqpTenths ?? 0) + (activity?.pqpTenths ?? 0)
			},
			range: null,
			whatIfs: null
		}
	});
	const FLIGHTS = { pqpTenths: 14500, monthsTenths: 35 };
	const ACTIVITY = { pqpTenths: 6500, monthsTenths: 65 };
	const rows = (report: YearReport) => {
		const list = pqpProjection(report);
		return list === null ? null : read(list);
	};

	/** Requires the list's numbers, as they are shown, to add up to the last of them. */
	function expectSum(report: YearReport): void {
		const tenths = (pqpProjection(report)?.rows ?? []).map(({ value }) =>
			Math.round(Number(value.replaceAll(',', '').replace('\u2212', '-')) * 10)
		);
		expect(tenths.length).toBeGreaterThan(2);
		expect(tenths.slice(0, -1).reduce((sum, each) => sum + each, 0)).toBe(tenths.at(-1));
	}

	it('gives the current total, both projected lines and the estimate, under a rule', () => {
		const report = estimate(45000, FLIGHTS, ACTIVITY);
		expect(rows(report)).toEqual([
			'Projected PQP',
			'Current total as of 2099-06-15: 4,500',
			'Projected flight PQP with 3.5 months remaining: 1,450',
			'Projected activity PQP with 6.5 months remaining: 650',
			'Estimated PQP by Dec 31: 6,600'
		]);
		expect(pqpProjection(report)).toMatchObject({ aligned: true, ruled: true });
		expectSum(report);
	});

	it('leaves out the line that has nothing to project, and still adds up', () => {
		const activity = estimate(45000, null, ACTIVITY);
		expect(rows(activity)).toEqual([
			'Projected PQP',
			'Current total as of 2099-06-15: 4,500',
			'Projected activity PQP with 6.5 months remaining: 650',
			'Estimated PQP by Dec 31: 5,150'
		]);
		expectSum(activity);
		const flights = estimate(45000, FLIGHTS, null);
		expect(rows(flights)).toEqual([
			'Projected PQP',
			'Current total as of 2099-06-15: 4,500',
			'Projected flight PQP with 3.5 months remaining: 1,450',
			'Estimated PQP by Dec 31: 5,950'
		]);
		expectSum(flights);
	});

	it('is null with nothing to project, in a finished year and in one with no thresholds', () => {
		expect(rows(estimate(45000, null, null))).toBeNull();
		const finished = yearReport(2099, [flight('2099-03-01', 700)], [], Y2099, '2100-01-01');
		for (const report of [finished, NO_THRESHOLDS]) {
			expect(report.pace).toBeNull();
			expect(rows(report)).toBeNull();
		}
	});

	it('always gives the months one decimal place, and always calls them months', () => {
		for (const [monthsTenths, text] of [
			[1, '0.1'],
			[10, '1.0'],
			[30, '3.0'],
			[120, '12.0']
		] as const) {
			expect(rows(estimate(0, { pqpTenths: 10, monthsTenths }, null))?.[2]).toBe(
				`Projected flight PQP with ${text} months remaining: 1`
			);
		}
	});

	it('shows a tenth, a total below zero and a total of seven figures', () => {
		const negative = estimate(-45005, FLIGHTS, ACTIVITY);
		expect(rows(negative)).toEqual([
			'Projected PQP',
			'Current total as of 2099-06-15: \u22124,500.5',
			'Projected flight PQP with 3.5 months remaining: 1,450',
			'Projected activity PQP with 6.5 months remaining: 650',
			'Estimated PQP by Dec 31: \u22122,400.5'
		]);
		expectSum(negative);
		const large = estimate(12_345_675, FLIGHTS, null);
		expect(rows(large)?.at(-1)).toBe('Estimated PQP by Dec 31: 1,236,017.5');
		expectSum(large);
	});

	it('takes every figure from the pace, and works none out', () => {
		const report = estimate(45000, FLIGHTS, ACTIVITY);
		// A sum that does not add up, which no pace has, so that a figure worked out here would differ.
		report.pace!.estimate.yearEndTenths = 99990;
		expect(report.totals.all.pqpTenths).not.toBe(45000);
		expect(
			rows(report)
				?.slice(1)
				.map((row) => row.split(': ')[1])
		).toEqual(['4,500', '1,450', '650', '9,999']);
	});
	it('gives the likely range after the estimate, apart from the sum (card #173)', () => {
		const report = estimate(45000, FLIGHTS, ACTIVITY);
		report.pace!.range = { lowTenths: 69000, highTenths: 88000 };
		const list = pqpProjection(report);
		expect(list?.rows.at(-1)?.label).toBe('Estimated PQP by Dec 31');
		expect(list?.tail).toEqual({
			label: 'Likely PQP by Dec 31, 8 years in 10',
			value: '6,900 to 8,800',
			note: null
		});
		expectSum(report);
	});

	it('leaves the range out where it is null, and with the list where nothing is projected', () => {
		expect(pqpProjection(estimate(45000, FLIGHTS, ACTIVITY))).not.toHaveProperty('tail');
		const nothing = estimate(45000, null, null);
		nothing.pace!.range = { lowTenths: 45000, highTenths: 45000 };
		expect(pqpProjection(nothing)).toBeNull();
	});

	/** The range's value as the page shows it, or null where it is left out, over a current total. */
	const rangeOver = (currentTenths: number, lowTenths: number, highTenths: number) => {
		const report = estimate(currentTenths, FLIGHTS, null);
		report.pace!.range = { lowTenths, highTenths };
		return pqpProjection(report)?.tail?.value ?? null;
	};

	it('raises a low end below the current total to it, as the current total reads (card #175)', () => {
		const report = estimate(47235, FLIGHTS, null);
		report.pace!.range = { lowTenths: 47000, highTenths: 52000 };
		const list = pqpProjection(report);
		expect(list?.rows[0].value).toBe('4,723.5');
		expect(list?.tail?.value).toBe('4,723.5 to 5,200');
		expect(report.pace!.range).toEqual({ lowTenths: 47000, highTenths: 52000 });
	});

	it('raises both ends below the current total, and then leaves the range out as the same', () => {
		expect(rangeOver(47235, 46000, 47000)).toBeNull();
		expect(rangeOver(47000, 46000, 47000)).toBeNull();
	});

	it('leaves out a range whose two ends are the same, from the simulation or after the rule', () => {
		expect(rangeOver(45000, 52000, 52000)).toBeNull();
		expect(rangeOver(47000, 47000, 48000)).toBe('4,700 to 4,800');
	});

	it('leaves a range wholly above the current total as it is', () => {
		expect(rangeOver(45000, 46000, 52000)).toBe('4,600 to 5,200');
		expect(rangeOver(-5000, 0, 1000)).toBe('0 to 100');
	});
});

describe('toBookList', () => {
	const FIRST = { cabin: 'first', trips: 4, typicalPqp: 710, cost: null } as const;
	const POLARIS = { cabin: 'business', trips: 2, typicalPqp: 1450, cost: null } as const;
	const ECONOMY_PLUS = { cabin: 'premium_economy', trips: 5, typicalPqp: 520, cost: null } as const;
	const PREMIUM_PLUS = { cabin: 'premium_plus', trips: 3, typicalPqp: 900, cost: null } as const;

	it('gives the PQP to book, and the trips of each cabin under its name, as it gets them', () => {
		const list = toBookList({
			verb: 'reach',
			pqpTenths: 25380,
			cabins: [ECONOMY_PLUS, PREMIUM_PLUS, FIRST, POLARIS]
		});
		expect(read(list)).toEqual([
			'Book 2,538 PQP more to reach Safe, any one of:',
			'Economy Plus: 5 trips, typically 520 PQP each',
			'Premium Plus: 3 trips, typically 900 PQP each',
			'First: 4 trips, typically 710 PQP each',
			'Polaris: 2 trips, typically 1,450 PQP each'
		]);
		expect(list.aligned).toBe(true);
		expect(list.ruled).toBeUndefined();
	});

	it('gives each typical PQP as a figure of its own, between the words before and after it', () => {
		const list = toBookList({
			verb: 'reach',
			pqpTenths: 5000,
			cabins: [{ ...FIRST, trips: 1 }, POLARIS]
		});
		expect(list.rows.map(({ note }) => note)).toEqual([
			{ before: 'trip, typically', figure: '710', after: 'PQP' },
			{ before: 'trips, typically', figure: '1,450', after: 'PQP each' }
		]);
	});

	it('reads a note as its words, with a figure between them one space apart', () => {
		expect(noteText(null)).toBeNull();
		expect(noteText('of which 1 is booked')).toBe('of which 1 is booked');
		expect(noteText({ before: 'trips, typically', figure: '7', after: 'PQP each' })).toBe(
			'trips, typically 7 PQP each'
		);
	});

	it('ends a cabin’s line with what its trips cost, `about` and the amount each a part of its own', () => {
		const list = toBookList({
			verb: 'reach',
			pqpTenths: 25380,
			cabins: [
				{ ...ECONOMY_PLUS, cost: 3000 },
				{ ...FIRST, cost: 12_340 },
				{ ...POLARIS, cost: 90 }
			]
		});
		expect(read(list)).toEqual([
			'Book 2,538 PQP more to reach Safe, any one of:',
			'Economy Plus: 5 trips, typically 520 PQP each about $3,000',
			'First: 4 trips, typically 710 PQP each about $12,340',
			'Polaris: 2 trips, typically 1,450 PQP each about $90'
		]);
		expect(list.rows.map(({ note }) => (typeof note === 'object' ? note?.cost : null))).toEqual([
			{ words: 'about', figure: '$3,000' },
			{ words: 'about', figure: '$12,340' },
			{ words: 'about', figure: '$90' }
		]);
	});

	it('leaves out the words and the amount of a cabin whose cost is null, with no placeholder', () => {
		const list = toBookList({
			verb: 'reach',
			pqpTenths: 25380,
			cabins: [{ ...ECONOMY_PLUS, cost: 3000 }, FIRST]
		});
		expect(read(list)).toEqual([
			'Book 2,538 PQP more to reach Safe, any one of:',
			'Economy Plus: 5 trips, typically 520 PQP each about $3,000',
			'First: 4 trips, typically 710 PQP each'
		]);
		const note = list.rows[1].note;
		expect(note !== null && typeof note === 'object' && 'cost' in note).toBe(false);
	});

	it('offers a choice only with two cabins or more', () => {
		const heading = (verb: TierToBook['verb'], ...cabins: TierToBook['cabins']) =>
			toBookList({ verb, pqpTenths: 25380, cabins }).heading;
		expect(heading('reach', FIRST)).toBe('Book 2,538 PQP more to reach Safe:');
		expect(heading('reach', FIRST, POLARIS)).toBe('Book 2,538 PQP more to reach Safe, any one of:');
		expect(heading('stay', FIRST)).toBe('Book 2,538 PQP more to stay Safe:');
		expect(heading('stay', FIRST, POLARIS)).toBe('Book 2,538 PQP more to stay Safe, any one of:');
	});

	it('changes nothing but the heading for a tier that is to stay Safe', () => {
		const toBook = { pqpTenths: 25380, cabins: [ECONOMY_PLUS, FIRST] };
		const { heading, ...rest } = toBookList({ verb: 'stay', ...toBook });
		expect(toBookList({ verb: 'reach', ...toBook })).toEqual({
			heading: heading.replace('stay', 'reach'),
			...rest
		});
	});

	it('says trip for one, with no each, and trips for any other number', () => {
		expect(
			read(
				toBookList({
					verb: 'reach',
					pqpTenths: 5000,
					cabins: [
						{ ...FIRST, trips: 1 },
						{ ...POLARIS, trips: 2 }
					]
				})
			).slice(1)
		).toEqual(['First: 1 trip, typically 710 PQP', 'Polaris: 2 trips, typically 1,450 PQP each']);
	});

	it('puts commas in a large PQP and a large count, and works no figure out', () => {
		// Figures that do not agree, which no pace has, so that one worked out here would differ.
		const cabins = [{ ...FIRST, trips: 12345, typicalPqp: 1 }];
		expect(read(toBookList({ verb: 'reach', pqpTenths: 72000, cabins }))).toEqual([
			'Book 7,200 PQP more to reach Safe:',
			'First: 12,345 trips, typically 1 PQP each'
		]);
	});
});

describe('the year shown and the Year select', () => {
	// Fictional years on a fixed today, 2101-06-15: 2101 is today's year, and 2103 the newest.
	const ON = '2101-06-15';
	const of = (year: number, today = ON) =>
		yearReport(year, [flight(`${year}-01-05`, 100, true)], [], null, today);
	const years = [of(2103), of(2101), of(2100), of(2099)];

	it('lists every year, newest first, under its heading, whatever order they come in', () => {
		const withThresholds = yearReport(2099, [], [], Y2099, ON);
		expect(yearOptions([of(2100), withThresholds, of(2103), of(2101)])).toEqual([
			{ year: 2103, label: '2103 Activity' },
			{ year: 2101, label: '2101 Activity' },
			{ year: 2100, label: '2100 Activity' },
			{ year: 2099, label: '2100 Status (2099 Activity)' }
		]);
	});

	it('shows the year of today by default, when the page has it, though a newer one exists', () => {
		expect(shownYear(years, null)?.year).toBe(2101);
	});

	it('shows the newest year by default when the page does not have the year of today', () => {
		const later = [of(2103, '2102-03-01'), of(2101, '2102-03-01'), of(2099, '2102-03-01')];
		expect(shownYear(later, null)?.year).toBe(2103);
		// The order the reports come in does not matter.
		expect(shownYear([...later].reverse(), null)?.year).toBe(2103);
	});

	it('shows the year that the address names, when the page has it', () => {
		expect(shownYear(years, '2099')?.year).toBe(2099);
		expect(shownYear(years, '2103')?.year).toBe(2103);
	});

	it('falls back to the default, without an error, for a year it lacks or any other text', () => {
		for (const text of ['2102', '1999', '', 'abc', ' 2099', '2099 ', '2099.0', '02099', '2099x']) {
			expect(shownYear(years, text)?.year, JSON.stringify(text)).toBe(2101);
		}
	});

	it('reads only four digits from the address', () => {
		expect(requestedYear('2099')).toBe(2099);
		expect(requestedYear(null)).toBeNull();
		expect(requestedYear('-2099')).toBeNull();
		expect(requestedYear('2e3')).toBeNull();
	});

	it('shows one year when the page has only one, and none when it has none', () => {
		expect(shownYear([of(2099)], null)?.year).toBe(2099);
		expect(shownYear([of(2099)], '2101')?.year).toBe(2099);
		expect(yearOptions([of(2099)])).toEqual([{ year: 2099, label: '2099 Activity' }]);
		expect(shownYear([], '2099')).toBeNull();
		expect(yearOptions([])).toEqual([]);
	});
});

describe('the flight costs', () => {
	/** A year with three flights, whose prices and cabins `costs` give, in the order of the flights. */
	function costedYear(costs: ReturnType<typeof costFlight>[]): YearReport {
		const flights = costs.map(({ pqp }, index) => flight(`2101-0${index + 1}-05`, pqp));
		return costed(yearReport(2101, flights, [], Y2101, '2102-01-01'), costs);
	}

	it('writes PQP per dollar from hundredths, dollars per mile from cents, and a count with commas', () => {
		expect([103, 5, 0, 100, 123_456].map(formatPqpPerDollar)).toEqual([
			'1.03',
			'0.05',
			'0.00',
			'1.00',
			'1,234.56'
		]);
		expect([31, 1, 100, 1999].map(formatDollarsPerMile)).toEqual([
			'$0.31',
			'$0.01',
			'$1.00',
			'$19.99'
		]);
		expect([0, 90, 3000, 1_234_560].map(formatDollars)).toEqual([
			'$0',
			'$90',
			'$3,000',
			'$1,234,560'
		]);
		expect(() => formatPqpPerDollar(-1)).toThrow(RangeError);
		expect(() => formatDollarsPerMile(1.5)).toThrow(RangeError);
	});

	it('says how many flights have a price and how many an estimate, leaving out a part that is zero', () => {
		expect(flightsText(9, 5)).toBe('9 priced, 5 est.');
		expect(flightsText(3, 0)).toBe('3 priced');
		expect(flightsText(0, 2)).toBe('2 est.');
		expect(flightsText(1200, 1)).toBe('1,200 priced, 1 est.');
		expect(flightsText(0, 0)).toBeNull();
	});

	it('has a row for all flights and one for each cabin, in the API’s order, under its four columns', () => {
		const table = flightCostsTable(
			costedYear([
				costFlight(400, 'premium_economy', 31_000, 1000),
				costFlight(300, 'premium_economy', 'estimate', 1000),
				costFlight(1500, 'business', 98_000, 5000)
			])
		);
		expect(table).toEqual({
			heading: 'Flight costs',
			columns: ['PQP per $', '$ per mile', 'PQP per flight', 'Flights'],
			rows: [
				{
					label: 'All flights',
					// 1,900 PQP over $1,290 of real prices, and $1,590 over 7,000 miles with the estimate.
					pqpPerDollar: '1.47',
					dollarsPerMile: '$0.23',
					pqpPerFlight: '733',
					flights: '2 priced, 1 est.'
				},
				{
					label: 'Economy Plus',
					pqpPerDollar: '1.29',
					dollarsPerMile: '$0.31',
					pqpPerFlight: '350',
					flights: '1 priced, 1 est.'
				},
				{
					label: 'Polaris',
					pqpPerDollar: '1.53',
					dollarsPerMile: '$0.20',
					pqpPerFlight: '1,500',
					flights: '1 priced'
				}
			]
		});
	});

	it('leaves out a cabin with no price, and economy', () => {
		const table = flightCostsTable(
			costedYear([
				costFlight(400, 'first', 31_000),
				costFlight(300, 'premium_plus', null),
				costFlight(90, 'economy', 15_000)
			])
		);
		expect(table?.rows.map(({ label }) => label)).toEqual(['All flights', 'First']);
	});

	it('leaves out a figure that the API gives as null, and puts nothing in its place', () => {
		// An estimate alone has no PQP per dollar, and a flight with no miles has no dollars per mile.
		const table = flightCostsTable(
			costedYear([
				costFlight(300, 'first', 'estimate', 1000),
				costFlight(500, 'business', 40_000, null)
			])
		);
		expect(table?.rows).toEqual([
			{
				label: 'All flights',
				pqpPerDollar: '1.25',
				dollarsPerMile: '$0.30',
				pqpPerFlight: '400',
				flights: '1 priced, 1 est.'
			},
			{
				label: 'First',
				pqpPerDollar: null,
				dollarsPerMile: '$0.30',
				pqpPerFlight: '300',
				flights: '1 est.'
			},
			{
				label: 'Polaris',
				pqpPerDollar: '1.25',
				dollarsPerMile: null,
				pqpPerFlight: '500',
				flights: '1 priced'
			}
		]);
	});

	it('is null for a year with no flight that has a price, real or estimated', () => {
		expect(flightCostsTable(MET)).toBeNull();
		expect(flightCostsTable(NO_THRESHOLDS)).toBeNull();
		expect(
			flightCostsTable(costedYear([costFlight(400, 'first', null), costFlight(90, null, null)]))
		).toBeNull();
		expect(flightCostsTable(costedYear([]))).toBeNull();
	});
});
