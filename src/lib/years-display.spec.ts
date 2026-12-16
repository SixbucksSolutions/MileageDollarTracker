import { describe, expect, it } from 'vitest';
import { validateQualificationYears, type QualificationYear } from './qualification-years.ts';
import {
	asOfText,
	combinedLine,
	countDeltaText,
	countMarginText,
	countRows,
	flownSection,
	formatCount,
	hasCombinedPath,
	MINUS_SIGN,
	pqpDeltaText,
	pqpMarginText,
	pqpSum,
	requestedYear,
	sharePercentText,
	shownYear,
	tierHeadline,
	tierPqp,
	yearHeading,
	yearOptions,
	type NumberList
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

/** A number list as the page reads: its heading, then each row with the words after its number. */
function read({ heading, rows }: NumberList): string[] {
	return [
		heading,
		...rows.map(({ label, value, note }) => `${label}: ${value}${note === null ? '' : ` ${note}`}`)
	];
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
			heading: 'PQP',
			rows: [
				{ label: 'Flights', value: '1,450', note: null },
				{ label: 'Activity', value: '12.5', note: null },
				{ label: 'Total', value: '1,462.5', note: null }
			]
		});
		expect(countRows(MET)).toEqual([
			{ label: 'PQF', value: '3', note: null, computerOnly: false },
			{ label: 'United-operated flights', value: '3', note: null, computerOnly: true }
		]);
	});

	it('says met by PQP alone, with each tier’s PQP needed and earned', () => {
		const [silver, gold] = MET.tiers;
		expect(tierHeadline(MET, silver)).toBe('Silver: met by PQP alone');
		expect(tierPqp(MET, silver)).toEqual({
			heading: 'PQP alone',
			rows: [
				{ label: 'Needed', value: '1,000', note: null },
				{ label: 'Earned', value: '1,462.5', note: '(146%, 462.5 PQP over)' }
			]
		});
		expect(combinedLine(silver)).toBe(
			'PQP with PQF: 1,462.5 earned / 800 PQP needed (delta: +662.5, +82.8%); ' +
				'3 earned / 10 PQF needed (delta: \u22127, \u221270.0%)'
		);
		expect(tierHeadline(MET, gold)).toBe('Gold: not met');
	});

	it('follows the year and not the tier: Gold has no combined path here and still says alone', () => {
		const gold = MET.tiers[1];
		expect(gold.combined).toBeNull();
		expect(combinedLine(gold)).toBeNull();
		expect(read(tierPqp(MET, gold))).toEqual([
			'PQP alone',
			'Needed: 2,000',
			'Earned: 1,462.5 (73%, 537.5 PQP low)'
		]);
	});

	it('has no booked flights, so it gives no booked wording and no flown-alone line', () => {
		expect(flownSection(MET)).toBeNull();
		for (const { note } of [...pqpSum(MET).rows, ...countRows(MET)]) expect(note).toBeNull();
	});
});

describe('a year that fell short', () => {
	it('says not met, and by how much each threshold is short', () => {
		const [silver] = SHORT.tiers;
		expect(tierHeadline(SHORT, silver)).toBe('Silver: not met');
		expect(read(tierPqp(SHORT, silver))).toEqual([
			'PQP alone',
			'Needed: 1,000',
			'Earned: 500.5 (50%, 499.5 PQP low)'
		]);
		expect(combinedLine(silver)).toBe(
			'PQP with PQF: 500.5 earned / 800 PQP needed (delta: \u2212299.5, \u221237.4%); ' +
				'1 earned / 10 PQF needed (delta: \u22129, \u221290.0%)'
		);
		expect(read(pqpSum(SHORT))).toEqual(['PQP', 'Flights: 500', 'Activity: 0.5', 'Total: 500.5']);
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
		expect(combinedLine(silver)).toBe(
			'PQP with PQF: 850 earned / 800 PQP needed (delta: +50, +6.3%); ' +
				'10 earned / 10 PQF needed (delta: 0, 0.0%)'
		);
		expect(read(tierPqp(combined, silver))).toEqual([
			'PQP alone',
			'Needed: 1,000',
			'Earned: 850 (85%, 150 PQP low)'
		]);
	});
});

describe('a year with no combined path', () => {
	it('leaves out PQF and the combined line, and says nothing of alone', () => {
		expect(hasCombinedPath(ONE_PATH)).toBe(false);
		expect(countRows(ONE_PATH).map((row) => row.label)).toEqual(['United-operated flights']);
		const [silver, gold] = ONE_PATH.tiers;
		expect(tierHeadline(ONE_PATH, silver)).toBe('Silver: met');
		expect(tierHeadline(ONE_PATH, gold)).toBe('Gold: not met');
		expect(read(tierPqp(ONE_PATH, silver))).toEqual([
			'PQP',
			'Needed: 6,000',
			'Earned: 7,500 (125%, 1,500 PQP over)'
		]);
		expect(read(tierPqp(ONE_PATH, gold))).toEqual([
			'PQP',
			'Needed: 12,000',
			'Earned: 7,500 (62%, 4,500 PQP low)'
		]);
		expect([combinedLine(silver), combinedLine(gold)]).toEqual([null, null]);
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
			'PQP',
			'Flights: 1,234',
			'Activity: 1,240',
			'Total: 2,474'
		]);
		expect(countRows(NO_THRESHOLDS)).toEqual([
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
			'PQP',
			'Flights: 350 of which 50 is booked',
			'Activity: \u2212850.5',
			'Total: \u2212500.5'
		]);
		// A PQP below zero has no share of the threshold.
		expect(read(tierPqp(year, silver))[2]).toBe('Earned: \u2212500.5 (1,500.5 PQP low)');
		expect(combinedLine(silver)).toContain('PQP with PQF: \u2212500.5 earned / 800 PQP needed');
		expect(flownSection(year)?.heading).toBe('Without booked flights: \u2212550.5 PQP');
	});
});

describe('a year with booked flights', () => {
	it('counts them in the headline and says how much of the PQP and the flights is booked', () => {
		expect(pqpSum(BOOKED).rows).toEqual([
			{ label: 'Flights', value: '1,500', note: 'of which 700 is booked' },
			{ label: 'Activity', value: '12.5', note: null },
			{ label: 'Total', value: '1,512.5', note: null }
		]);
		expect(countRows(BOOKED)).toEqual([
			{ label: 'PQF', value: '2', note: 'of which 1 is booked', computerOnly: false },
			{
				label: 'United-operated flights',
				value: '3',
				note: 'of which 1 is booked',
				computerOnly: true
			}
		]);
		expect(tierHeadline(BOOKED, BOOKED.tiers[0])).toBe('Silver: met by PQP alone');
		expect(read(tierPqp(BOOKED, BOOKED.tiers[0]))[2]).toBe(
			'Earned: 1,512.5 (151%, 512.5 PQP over)'
		);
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
			yearReport(
				2099,
				dates.map((date) => flight(date, 100, true)),
				[],
				Y2099,
				TODAY
			);
		const counts = (...dates: string[]) =>
			countRows(booked(...dates)).map(({ value, note }) => `${value} ${note}`);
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
		expect(read(pqpSum(booked('2099-07-01', '2099-08-01')))[1]).toBe(
			'Flights: 200 of which 200 is booked'
		);
	});
});

describe('a tier whose PQP is met but whose United-operated flights are too few', () => {
	const year = yearReport(2099, [flight('2099-01-05', 1500)], [], Y2099, '2100-01-01');

	it('is not met, with the PQP over', () => {
		const [silver] = year.tiers;
		expect(tierHeadline(year, silver)).toBe('Silver: not met');
		expect(read(tierPqp(year, silver))).toEqual([
			'PQP alone',
			'Needed: 1,000',
			'Earned: 1,500 (150%, 500 PQP over)'
		]);
		expect(combinedLine(silver)).toBe(
			'PQP with PQF: 1,500 earned / 800 PQP needed (delta: +700, +87.5%); ' +
				'0 earned / 10 PQF needed (delta: \u221210, \u2212100.0%)'
		);
	});
});

describe('what follows the PQP earned toward a threshold', () => {
	/** The earned row of a tier with made-up tenths of PQP, against a threshold in tenths. */
	const earned = (earnedTenths: number, requiredTenths = 60000) => {
		const differenceTenths = earnedTenths - requiredTenths;
		const pqp = { requiredTenths, differenceTenths, met: differenceTenths >= 0 };
		return read(tierPqp(ONE_PATH, { ...ONE_PATH.tiers[0], pqp }))[2];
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

describe('the combined path’s line, over, exactly at and under each threshold', () => {
	// Silver of 2099 needs 800 PQP with 10 PQF.
	const silver = (...flights: StandingFlight[]) =>
		yearReport(2099, flights, [], Y2099, '2100-01-01').tiers[0];
	// Ten flights of 80 PQP with PQF, and two more of 0 PQP with PQF: 800 PQP and 12 PQF.
	const atCombinedPqp = silver(
		...Array.from({ length: 10 }, (_, index) => flight(`2099-01-${10 + index}`, 80, true)),
		flight('2099-03-01', 0, true),
		flight('2099-03-02', 0, true)
	);

	it('gives both parts, its PQP over, at and under, its PQF over, at and under', () => {
		// PQP over and PQF under.
		expect(combinedLine(MET.tiers[0])).toBe(
			'PQP with PQF: 1,462.5 earned / 800 PQP needed (delta: +662.5, +82.8%); ' +
				'3 earned / 10 PQF needed (delta: −7, −70.0%)'
		);
		// PQP exactly at and PQF over.
		expect(combinedLine(atCombinedPqp)).toBe(
			'PQP with PQF: 800 earned / 800 PQP needed (delta: 0, 0.0%); ' +
				'12 earned / 10 PQF needed (delta: +2, +20.0%)'
		);
		// PQP over and PQF exactly at.
		const atPqf = silver(
			...Array.from({ length: 10 }, (_, index) => flight(`2099-01-${10 + index}`, 85, true))
		);
		expect(combinedLine(atPqf)).toBe(
			'PQP with PQF: 850 earned / 800 PQP needed (delta: +50, +6.3%); ' +
				'10 earned / 10 PQF needed (delta: 0, 0.0%)'
		);
		// PQP under and PQF under.
		expect(combinedLine(SHORT.tiers[0])).toBe(
			'PQP with PQF: 500.5 earned / 800 PQP needed (delta: −299.5, −37.4%); ' +
				'1 earned / 10 PQF needed (delta: −9, −90.0%)'
		);
	});

	it('writes a negative value with the minus sign U+2212 and never a hyphen', () => {
		const line = combinedLine(SHORT.tiers[0]);
		expect(MINUS_SIGN).toBe('−');
		expect(line).toContain(MINUS_SIGN);
		expect(line).not.toContain('-');
	});

	it('keeps the tenths of PQP, and writes counts whole', () => {
		expect(pqpDeltaText({ requiredTenths: 90000, differenceTenths: 1005, met: true })).toBe(
			'+100.5, +1.1%'
		);
		expect(pqpDeltaText({ requiredTenths: 60000, differenceTenths: -8000, met: false })).toBe(
			'−800, −13.3%'
		);
		expect(pqpDeltaText({ requiredTenths: 60000, differenceTenths: 0, met: true })).toBe('0, 0.0%');
		expect(countDeltaText({ required: 18, difference: 2, met: true })).toBe('+2, +11.1%');
		expect(countDeltaText({ required: 4, difference: -1, met: false })).toBe('−1, −25.0%');
		expect(countDeltaText({ required: 4, difference: 0, met: true })).toBe('0, 0.0%');
	});

	it('gives the difference alone against a threshold of zero, which has no share', () => {
		expect(sharePercentText(3, 0)).toBeNull();
		expect(countDeltaText({ required: 0, difference: 3, met: true })).toBe('+3');
		expect(pqpDeltaText({ requiredTenths: 0, differenceTenths: 0, met: true })).toBe('0');
	});
});

describe('the share of the threshold, to one decimal place', () => {
	it('rounds a half away from zero, over and under', () => {
		// 1 of 16 is 6.25%; 1 of 2,000 is 0.05%; 5 tenths of 80,000 tenths is 0.00625%.
		expect(sharePercentText(1, 16)).toBe('+6.3%');
		expect(sharePercentText(-1, 16)).toBe('−6.3%');
		expect(sharePercentText(1, 2000)).toBe('+0.1%');
		expect(sharePercentText(-1, 2000)).toBe('−0.1%');
		expect(sharePercentText(3, 16)).toBe('+18.8%');
		expect(sharePercentText(-3, 16)).toBe('−18.8%');
	});

	it('rounds below a half down and above it up', () => {
		expect(sharePercentText(1, 3)).toBe('+33.3%');
		expect(sharePercentText(2, 3)).toBe('+66.7%');
		expect(sharePercentText(-2, 3)).toBe('−66.7%');
	});

	it('gives a share that rounds to zero the sign of its difference, and none to a zero one', () => {
		expect(sharePercentText(0, 10)).toBe('0.0%');
		expect(sharePercentText(1, 2001)).toBe('+0.0%');
		expect(sharePercentText(-1, 2001)).toBe('\u22120.0%');
		// 0.1 PQP over or under 2,000 PQP is 0.005%, which rounds to zero.
		expect(pqpDeltaText({ requiredTenths: 20000, differenceTenths: 1, met: true })).toBe(
			'+0.1, +0.0%'
		);
		expect(pqpDeltaText({ requiredTenths: 20000, differenceTenths: -1, met: false })).toBe(
			'\u22120.1, \u22120.0%'
		);
		expect(pqpDeltaText({ requiredTenths: 20000, differenceTenths: 0, met: true })).toBe('0, 0.0%');
	});

	it('puts commas in a large share, and is exact for large whole numbers', () => {
		expect(sharePercentText(99, 1)).toBe('+9,900.0%');
		expect(sharePercentText(9_999_999, 10_000_000)).toBe('+100.0%');
		// 99.95% is the half between 99.9% and 100.0%, and one less is under it.
		expect(sharePercentText(9_994_999, 10_000_000)).toBe('+99.9%');
		expect(sharePercentText(9_995_000, 10_000_000)).toBe('+100.0%');
		expect(sharePercentText(-9_995_000, 10_000_000)).toBe('\u2212100.0%');
	});

	it('refuses a value that is not a whole number, and a negative threshold', () => {
		expect(() => sharePercentText(0.5, 10)).toThrow(RangeError);
		expect(() => sharePercentText(1, -10)).toThrow(RangeError);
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

	it('shows the year that ?year= names, when the page has it', () => {
		expect(shownYear(years, '2099')?.year).toBe(2099);
		expect(shownYear(years, '2103')?.year).toBe(2103);
	});

	it('falls back to the default, without an error, for a year it lacks or any other text', () => {
		for (const text of ['2102', '1999', '', 'abc', ' 2099', '2099 ', '2099.0', '02099', '2099x']) {
			expect(shownYear(years, text)?.year, JSON.stringify(text)).toBe(2101);
		}
	});

	it('reads only four digits from ?year=', () => {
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
