import { describe, expect, it } from 'vitest';
import {
	BADGE_TEXT,
	PACE_ROWS,
	paceSection,
	paceSections,
	paceTierRows,
	pacedYears,
	reportFlightRows,
	reportTierBar,
	reportTierChance,
	reportTierStatus,
	reportTierToBook,
	reportTierWhatIfs,
	tierStatus
} from './pace-display.ts';
import type { PaceWhatIf } from './pace.ts';
import { TIERS, validateQualificationYears, type TierId } from './qualification-years.ts';
import { yearReport, type YearReport } from './year-standing.ts';

// Every number here is made up: fictional thresholds, flights and activity on dates far in the
// future. Every status comes through `yearReport`, so that each row of card #141's table is checked
// with the figures `pace.ts` gives, which `pace.spec.ts` checks.

// Silver is 6,000 PQP and Gold 12,000. 2095 and 2097 have a combined path for both, 2101 has no entry, and
// the others have none.
const check = validateQualificationYears({
	years: [2095, 2096, 2097, 2098, 2099, 2100].map((activityYear) => ({
		activityYear,
		statusYear: activityYear + 1,
		source: 'https://example.com/fictional-thresholds',
		checked: '2095-01-01',
		tiers: {
			silver: {
				pqp: 6000,
				...(activityYear === 2095 && { combined: { pqp: 5000, pqf: 15 } }),
				...(activityYear === 2097 && { combined: { pqp: 5000, pqf: 4 } }),
				unitedFlights: 4
			},
			gold: {
				pqp: 12000,
				...((activityYear === 2095 || activityYear === 2097) && {
					combined: { pqp: 10000, pqf: 30 }
				}),
				unitedFlights: 4
			}
		}
	}))
});
if (!check.ok) throw new Error(check.errors.join('\n'));
const entry = (year: number) => check.years.find((each) => each.activityYear === year) ?? null;

const flight = (departureDate: string, pqp: number, pqf = false) => ({ departureDate, pqp, pqf });

/**
 * 2096 on July 1, day 183 of 366, with so many tenths of a PQP from activity on February 1 and as many
 * the autumn before. Half of the two is projected, rounded down to a whole PQP, so the estimate is the
 * PQP twice, less what that rounding takes. It has so many United-operated flights of no PQP on
 * January 5.
 */
function half(pqpTenths: number, flights = 4): YearReport {
	const activity = { description: 'Fictional activity', pqpTenths, pqf: 0, annualRecurring: false };
	return yearReport(
		2096,
		Array.from({ length: flights }, () => flight('2096-01-05', 0, true)),
		[
			{ ...activity, date: '2096-02-01' },
			{ ...activity, date: '2095-10-01' }
		],
		entry(2096),
		'2096-07-01'
	);
}

/** A tier's badge as its word, what is beside it and its line, from a year's report. */
function shown(report: YearReport, tier: TierId): [string, string | null, string | null] {
	const status = reportTierStatus(report, tier);
	if (status === null) throw new Error(`${report.year} has no ${tier}.`);
	return [BADGE_TEXT[status.badge], status.asOf, status.line];
}

describe('a tier’s badge and line', () => {
	it('is Met, with its date beside it and its safety margin, for a tier met by PQP alone', () => {
		const report = half(75000);
		expect(shown(report, 'silver')).toEqual(['Met', 'as of 2096-02-01', 'Safety margin: 25%']);
		expect(shown(half(60000), 'silver')).toEqual(['Met', 'as of 2096-02-01', 'Safety margin: 0%']);
		expect(shown(half(150000), 'gold')).toEqual(['Met', 'as of 2096-02-01', 'Safety margin: 25%']);
	});

	it('is Met, with the margin over the combined path’s PQP, for a tier that path met', () => {
		const flights = ['01', '02', '03', '04'].map((month) => flight(`2097-${month}-05`, 1375, true));
		const report = yearReport(2097, flights, [], entry(2097), '2097-06-01');
		expect(report.tiers[0].path).toBe('combined');
		// 5,500 PQP is 110% of the combined path's 5,000, and short of the 6,000 alone.
		expect(shown(report, 'silver')).toEqual(['Met', 'as of 2097-04-05', 'Safety margin: 10%']);
	});

	// Card #144's table: 6,000 PQP, or 5,000 PQP and 15 PQF.
	it.each([
		['both paths', 7500, 15, 4, 'Met', 'Safety margin: 50%'],
		['PQP alone, one PQF short', 7500, 14, 4, 'Met', 'Safety margin: 25%'],
		['the combined path alone', 5500, 15, 4, 'Met', 'Safety margin: 10%'],
		['both, a flight short', 7500, 15, 3, 'On pace', 'Projected safety margin: 50%'],
		['PQP alone, a flight short', 7500, 14, 3, 'On pace', 'Projected safety margin: 25%']
	])(
		'has its margin over the lowest PQP of the paths reached: %s',
		(_name, pqp, pqf, flights, badge, line) => {
			const report = yearReport(
				2095,
				Array.from({ length: flights }, () => flight('2095-01-05', 0, true)),
				[
					{
						date: '2095-02-01',
						description: 'Fictional activity',
						pqpTenths: pqp * 10,
						pqf: pqf - flights,
						// So that nothing is projected, and each margin is over the PQP it has.
						annualRecurring: true
					}
				],
				entry(2095),
				'2095-06-01'
			);
			expect(report.totals.all).toMatchObject({ pqpTenths: pqp * 10, pqf, unitedFlights: flights });
			expect(shown(report, 'silver')).toEqual([
				badge,
				badge === 'Met' ? 'as of 2095-02-01' : null,
				line
			]);
		}
	);

	it('is Met as of a date after today when a booked flight meets it', () => {
		const flights = ['01', '02', '03', '09'].map((month) => flight(`2099-${month}-14`, 1875));
		const report = yearReport(2099, flights, [], entry(2099), '2099-04-01');
		expect(shown(report, 'silver')).toEqual(['Met', 'as of 2099-09-14', 'Safety margin: 25%']);
	});

	it('is On pace, with the projected safety margin, from a rate of 1.20', () => {
		expect(shown(half(37500), 'silver')).toEqual(['On pace', null, 'Projected safety margin: 25%']);
		expect(shown(half(36000), 'silver')).toEqual(['On pace', null, 'Projected safety margin: 20%']);
		expect(shown(half(72000), 'gold')).toEqual(['On pace', null, 'Projected safety margin: 20%']);
	});

	it('is Fly more, with the estimate’s share of the required PQP, under a rate of 1.20', () => {
		expect(shown(half(35999), 'silver')).toEqual([
			'Fly more',
			null,
			'Projected: 119% of required PQP'
		]);
		expect(shown(half(33000), 'silver')).toEqual([
			'Fly more',
			null,
			'Projected: 110% of required PQP'
		]);
		expect(shown(half(25500), 'silver')).toEqual([
			'Fly more',
			null,
			'Projected: 85% of required PQP'
		]);
		// 84.9% of the threshold rounds toward behind.
		expect(shown(half(25470), 'silver')).toEqual([
			'Fly more',
			null,
			'Projected: 84% of required PQP'
		]);
	});

	it('says 100% exactly on the target, and 99% a tenth of a PQP under it', () => {
		expect(shown(half(30000), 'silver')).toEqual([
			'Fly more',
			null,
			'Projected: 100% of required PQP'
		]);
		expect(shown(half(29999), 'silver')).toEqual([
			'Fly more',
			null,
			'Projected: 99% of required PQP'
		]);
	});

	it('says 0% for a projection under 1%, with a tenth of a PQP behind it', () => {
		const report = half(1);
		expect(report.pace?.tiers[0].state).toBe('projected');
		expect(shown(report, 'silver')).toEqual(['Fly more', null, 'Projected: 0% of required PQP']);
	});

	it('takes the share from the rate and not from the margin, and gives it no sign', () => {
		for (const pqpTenths of [1, 25500, 29999, 30000, 35999]) {
			const [silver] = half(pqpTenths).pace?.tiers ?? [];
			const { line } = tierStatus(silver);
			expect(line).toBe(`Projected: ${silver.projection?.rateHundredths}% of required PQP`);
			expect(line).not.toMatch(/[-+\u2212]/);
			// A margin that disagrees, which pace.ts never gives, changes nothing.
			expect(tierStatus({ ...silver, marginPercent: 7 }).line).toBe(line);
		}
	});

	it('takes the share from the estimate when nothing is projected, as the PQP the year has', () => {
		// 5,100 PQP that comes once a year, which is projected no further.
		const report = yearReport(
			2099,
			[],
			[
				{
					date: '2099-01-02',
					description: 'Fictional activity',
					pqpTenths: 51_000,
					pqf: 0,
					annualRecurring: true
				}
			],
			entry(2099),
			'2099-03-03'
		);
		expect(report.pace?.estimate).toMatchObject({ flights: null, activity: null });
		expect(report.pace?.tiers[0].bar?.projectedPercent).toBeNull();
		expect(shown(report, 'silver')).toEqual(['Fly more', null, 'Projected: 85% of required PQP']);
		expect(shown(report, 'gold')).toEqual(['Impossible', null, null]);
	});

	it('is projected, with no PQP of its own, in a year just begun with a history', () => {
		// 2099-01-01 leaves 364 of 365 days, at 10 and at 20 PQP a day.
		const from = (pqp: number) =>
			yearReport(2099, [flight('2098-06-01', pqp)], [], entry(2099), '2099-01-01');
		expect(shown(from(3650), 'silver')).toEqual([
			'Fly more',
			null,
			'Projected: 60% of required PQP'
		]);
		expect(shown(from(7300), 'silver')).toEqual(['On pace', null, 'Projected safety margin: 21%']);
	});

	it('is On pace, from the estimate and with no word of flights, with its PQP reached', () => {
		// The estimate is the PQP twice: 250% of Silver's 6,000, and 205% of Gold's 12,000.
		const report = half(75000, 1);
		expect(report.pace?.tiers[0].state).toBe('pqpReached');
		expect(shown(report, 'silver')).toEqual(['On pace', null, 'Projected safety margin: 150%']);
		const gold = half(123000, 3);
		expect(gold.pace?.tiers[1].state).toBe('pqpReached');
		expect(shown(gold, 'gold')).toEqual(['On pace', null, 'Projected safety margin: 105%']);
	});

	it('is On pace, from the PQP it has, with its PQP reached and nothing to project', () => {
		// A flight on December 31 leaves no day to project over.
		const flights = [flight('2099-12-31', 7500, true)];
		const report = yearReport(2099, flights, [], entry(2099), '2099-03-03');
		expect(report.pace?.tiers[0]).toMatchObject({
			state: 'pqpReached',
			bar: { projectedPercent: null }
		});
		expect(shown(report, 'silver')).toEqual(['On pace', null, 'Projected safety margin: 25%']);
	});

	it('is Fly more for Silver with no PQP and Impossible for Gold, with no line for either', () => {
		for (const tenths of [0, -15]) {
			const report = half(tenths);
			expect(shown(report, 'silver')).toEqual(['Fly more', null, null]);
			expect(shown(report, 'gold')).toEqual(['Impossible', null, null]);
		}
	});

	it('is Impossible for Gold at 0.99, and Fly more with its line at 1.00 and 1.19', () => {
		const rate = (report: YearReport) => report.pace?.tiers[1].projection?.rateHundredths;
		const at = [59999, 60000, 71999, 72000].map((tenths) => half(tenths));
		expect(at.map(rate)).toEqual([99, 100, 119, 120]);
		expect(at.map((report) => shown(report, 'gold'))).toEqual([
			['Impossible', null, null],
			['Fly more', null, 'Projected: 100% of required PQP'],
			['Fly more', null, 'Projected: 119% of required PQP'],
			['On pace', null, 'Projected safety margin: 20%']
		]);
	});

	it('turns on pace at exactly 1.20, for Silver and for Gold', () => {
		for (const [tier, threshold] of [
			['silver', 60000],
			['gold', 120000]
		] as const) {
			const edge = (threshold * 12) / 20;
			expect(shown(half(edge), tier)[0], tier).toBe('On pace');
			expect(shown(half(edge - 1), tier)[0], tier).toBe('Fly more');
		}
	});

	it('is never Impossible for Silver, and Impossible for Gold exactly under 1.00', () => {
		for (let pqpTenths = 0; pqpTenths <= 130000; pqpTenths += 101) {
			const report = half(pqpTenths);
			const [silver, gold] = (report.pace?.tiers ?? []).map((tier) => tierStatus(tier).badge);
			expect(silver, `${pqpTenths} tenths`).not.toBe('impossible');
			expect(gold === 'impossible', `${pqpTenths} tenths`).toBe(pqpTenths < 60000);
		}
	});

	it('writes a large share with commas', () => {
		// 100,000 PQP is over 16 times Silver's 6,000.
		const report = yearReport(2099, [flight('2099-12-31', 100_000)], [], entry(2099), '2099-03-03');
		expect(shown(report, 'silver')[2]).toBe('Projected safety margin: 1,566%');
	});

	it('has a badge and no line over a threshold of zero, which has no margin', () => {
		const [silver] = half(75000).pace?.tiers ?? [];
		expect(tierStatus({ ...silver, marginPercent: null })).toMatchObject({
			badge: 'met',
			asOf: 'as of 2096-02-01',
			line: null
		});
	});

	it('refuses a projected tier with no projection, which pace.ts never gives', () => {
		const [silver] = half(30000).pace?.tiers ?? [];
		expect(() => tierStatus({ ...silver, projection: null })).toThrow(RangeError);
		const noRate = { rateHundredths: null, onPace: false };
		expect(() => tierStatus({ ...silver, projection: noRate })).toThrow(RangeError);
	});

	it('is On pace with no line for a projected tier over a threshold of zero, which has no rate', () => {
		const [silver] = half(30000).pace?.tiers ?? [];
		const projection = { rateHundredths: null, onPace: true };
		expect(tierStatus({ ...silver, projection, marginPercent: null, bar: null })).toMatchObject({
			badge: 'onPace',
			line: null
		});
	});

	it('has its words in normal case, for a screen reader', () => {
		expect(BADGE_TEXT).toEqual({
			met: 'Met',
			onPace: 'On pace',
			flyMore: 'Fly more',
			impossible: 'Impossible'
		});
	});
});

// 2099 on 2099-03-03, day 62 of 365, with no flight after it.
const dated = yearReport(2099, [flight('2099-01-20', 100)], [], entry(2099), '2099-03-03');
// 2098 with a flight booked after its today.
const booked = yearReport(
	2098,
	[flight('2098-02-01', 100), flight('2098-08-14', 100)],
	[],
	entry(2098),
	'2098-03-03'
);
// 2100 is over on 2101-02-01, and 2101 has no thresholds.
const over = yearReport(2100, [flight('2100-02-01', 100)], [], entry(2100), '2101-02-01');
const none = yearReport(2101, [flight('2101-02-01', 100)], [], null, '2101-03-01');

describe('paceSection', () => {
	it('gives a year its heading and the badge and line of each tier, and nothing else', () => {
		expect(paceSection(dated)).toEqual({
			year: 2099,
			heading: '2100 Status (2099 Activity)',
			tiers: [
				{
					tier: 'silver',
					name: 'Silver',
					badge: 'flyMore',
					asOf: null,
					line: 'Projected: 3% of required PQP'
				},
				{ tier: 'gold', name: 'Gold', badge: 'impossible', asOf: null, line: null }
			]
		});
	});

	it('gives exactly what the years page finds in the report by the tier', () => {
		for (const report of [dated, booked, half(75000), half(0)]) {
			expect(TIERS.map(({ id }) => reportTierStatus(report, id))).toEqual(
				paceSection(report)?.tiers
			);
		}
	});

	it('gives nothing for a finished year or one with no thresholds, which have no pace', () => {
		for (const report of [over, none]) {
			expect(report.pace).toBeNull();
			expect(paceSection(report)).toBeNull();
			expect(reportTierStatus(report, 'silver')).toBeNull();
			expect(reportTierStatus(report, 'gold')).toBeNull();
		}
	});
});

describe('what is to book for a tier on the years page', () => {
	const TYPICAL = [{ cabin: 'first', typicalPqp: 710 }] as const;
	const paced = (report: YearReport, tier: TierId) =>
		report.pace?.tiers.find((each) => each.tier === tier);
	/**
	 * 2099 before it begins, with so much PQP booked in each of so many flights, and so much from the year
	 * before in activity, all of which is projected, and in flights.
	 */
	const ahead = (booked: number, history: number, flights = 1, flown = 0) =>
		yearReport(
			2099,
			[
				flight('2097-12-02', flown),
				...Array.from({ length: flights }, (_, day) => flight(`2099-02-${day + 10}`, booked, true))
			],
			[
				{
					date: '2097-12-01',
					description: 'Fictional activity',
					pqpTenths: history * 10,
					pqf: 0,
					annualRecurring: false
				}
			].filter(({ pqpTenths }) => pqpTenths > 0),
			entry(2099),
			'2098-06-01',
			TYPICAL
		);
	const seen = (report: YearReport) =>
		TIERS.map(({ id }) => [
			reportTierStatus(report, id)?.badge,
			reportTierToBook(report, id)?.pqpTenths ?? null,
			reportTierToBook(report, id)?.verb ?? null
		]);

	it('is the pace’s own to reach Safe for a Fly more tier, Silver or Gold, and with no PQP', () => {
		const silver = ahead(4500, 0);
		expect(reportTierToBook(silver, 'silver')).toEqual({
			verb: 'reach',
			...paced(silver, 'silver')?.toBook
		});
		expect(seen(silver)[0]).toEqual(['flyMore', 27000, 'reach']);
		expect(seen(ahead(2500, 2500, 4))[1]).toEqual(['flyMore', 19000, 'reach']);
		expect(seen(ahead(0, 0))[0]).toEqual(['flyMore', 72000, 'reach']);
	});

	it('is the pace’s own to stay Safe for an On pace tier, beside a Fly more Gold or an On pace one', () => {
		// The flights of the year before project 324 days of 25 PQP, 8,100, and of 30, 9,720.
		const both = ahead(4000, 0, 1, 9125);
		expect(reportTierToBook(both, 'silver')).toEqual({
			verb: 'stay',
			...paced(both, 'silver')?.toBook
		});
		expect(seen(both)).toEqual([
			['onPace', 32000, 'stay'],
			['flyMore', 104000, 'reach']
		]);
		expect(seen(ahead(5000, 0, 1, 10950))).toEqual([
			['onPace', 22000, 'stay'],
			['onPace', 94000, 'stay']
		]);
	});

	it('is none for an On pace tier with Safe covered, exactly or past it, or with its PQP reached', () => {
		// 5,700 and 8,700 is exactly Gold's 14,400, and past Silver's 7,200.
		expect(seen(ahead(5700, 8700))).toEqual([
			['onPace', null, null],
			['onPace', null, null]
		]);
		const reached = ahead(2500, 0, 3, 9125);
		expect(paced(reached, 'silver')?.state).toBe('pqpReached');
		expect(seen(reached)).toEqual([
			['onPace', null, null],
			['onPace', 69000, 'stay']
		]);
	});

	it('is none for an Impossible tier, though the pace has it', () => {
		for (const report of [ahead(4500, 0), ahead(0, 0)]) {
			expect(paced(report, 'gold')?.toBook).not.toBeNull();
			expect(seen(report)[1]).toEqual(['impossible', null, null]);
		}
	});

	it('is none for a Met tier, even if the pace had it', () => {
		const report = ahead(2800, 3600, 4);
		expect(seen(report)[0]).toEqual(['met', null, null]);
		const toBook = paced(ahead(4500, 0), 'silver')?.toBook ?? null;
		expect(toBook).not.toBeNull();
		for (const tier of report.pace?.tiers ?? []) tier.toBook = toBook;
		expect(seen(report)[0]).toEqual(['met', null, null]);
	});

	it('is none for a Fly more tier where the pace has none, and for a year with no pace', () => {
		expect(seen(half(33000))[0]).toEqual(['flyMore', null, null]);
		const finished = yearReport(2098, [], [], entry(2098), '2099-02-01', TYPICAL);
		expect(finished.pace).toBeNull();
		expect(reportTierToBook(finished, 'silver')).toBeNull();
	});
});

describe('a tier’s chance and its what-ifs on the years page (card #173)', () => {
	/** 2099 before it begins, as above: so much PQP booked, so much activity before it, flown PQP. */
	const ahead = (booked: number, history: number, flights = 1, flown = 0) =>
		yearReport(
			2099,
			[
				flight('2097-12-02', flown),
				...Array.from({ length: flights }, (_, day) => flight(`2099-02-${day + 10}`, booked, true))
			],
			[
				{
					date: '2097-12-01',
					description: 'Fictional activity',
					pqpTenths: history * 10,
					pqf: 0,
					annualRecurring: false
				}
			].filter(({ pqpTenths }) => pqpTenths > 0),
			entry(2099),
			'2098-06-01',
			[{ cabin: 'first', typicalPqp: 710 }]
		);
	/** The report with made-up chances for Silver and Gold, and what-ifs, in its pace. */
	function chanced(
		report: YearReport,
		silver: number | null,
		gold: number | null,
		whatIfs: PaceWhatIf[] | null
	): YearReport {
		const pace = report.pace!;
		return {
			...report,
			pace: {
				...pace,
				tiers: pace.tiers.map((tier) => ({
					...tier,
					chancePercent: tier.tier === 'silver' ? silver : gold
				})),
				range: { lowTenths: 0, highTenths: 0 },
				whatIfs
			}
		};
	}
	const whatIf = (cabin: PaceWhatIf['cabin'], silver: number | null, gold: number | null) => ({
		cabin,
		tiers: [
			{ tier: 'silver' as const, chancePercent: silver },
			{ tier: 'gold' as const, chancePercent: gold }
		]
	});
	const THREE = [
		whatIf('premium_economy', 31, 4),
		whatIf('first', 38, 5),
		whatIf('business', 64, 9)
	];

	it('shows beside a Fly more tier and an On pace one, in whole percents', () => {
		const report = chanced(ahead(4000, 0, 1, 9125), 91, 22, THREE);
		expect(TIERS.map(({ id }) => reportTierStatus(report, id)?.badge)).toEqual([
			'onPace',
			'flyMore'
		]);
		expect(reportTierChance(report, 'silver')).toEqual({ figure: '91%', words: 'chance' });
		expect(reportTierChance(report, 'gold')).toEqual({ figure: '22%', words: 'chance' });
		expect(reportTierWhatIfs(report, 'gold')).toEqual({
			heading: 'Chance of Gold with one more trip:',
			aligned: true,
			rows: [
				{ label: 'Economy Plus', value: '4%', note: null },
				{ label: 'First', value: '5%', note: null },
				{ label: 'Polaris', value: '9%', note: null }
			]
		});
		expect(reportTierWhatIfs(report, 'silver')?.rows.map(({ value }) => value)).toEqual([
			'31%',
			'38%',
			'64%'
		]);
		const ends = chanced(ahead(4000, 0, 1, 9125), 0, 100, [whatIf('premium_plus', 0, 100)]);
		expect(reportTierChance(ends, 'silver')?.figure).toBe('0%');
		expect(reportTierChance(ends, 'gold')?.figure).toBe('100%');
		expect(reportTierWhatIfs(ends, 'silver')?.rows).toEqual([
			{ label: 'Premium Plus', value: '0%', note: null }
		]);
	});

	it('shows nothing beside a Met tier or an Impossible one, though the pace has a chance', () => {
		const impossible = chanced(ahead(4500, 0), 22, 3, THREE);
		expect(reportTierStatus(impossible, 'gold')?.badge).toBe('impossible');
		expect(reportTierChance(impossible, 'gold')).toBeNull();
		expect(reportTierWhatIfs(impossible, 'gold')).toBeNull();
		expect(reportTierChance(impossible, 'silver')).not.toBeNull();
		const met = chanced(ahead(2800, 3600, 4), 99, 40, THREE);
		expect(reportTierStatus(met, 'silver')?.badge).toBe('met');
		expect(reportTierChance(met, 'silver')).toBeNull();
		expect(reportTierWhatIfs(met, 'silver')).toBeNull();
	});

	it('leaves out a null chance, a null row, and a list with no row', () => {
		const none = chanced(ahead(4000, 0, 1, 9125), null, 22, [
			whatIf('first', null, 30),
			whatIf('business', null, null)
		]);
		expect(reportTierChance(none, 'silver')).toBeNull();
		expect(reportTierWhatIfs(none, 'silver')).toBeNull();
		expect(reportTierWhatIfs(none, 'gold')?.rows).toEqual([
			{ label: 'First', value: '30%', note: null }
		]);
		expect(reportTierWhatIfs(chanced(ahead(4000, 0, 1, 9125), 91, 22, []), 'gold')).toBeNull();
		expect(reportTierWhatIfs(chanced(ahead(4000, 0, 1, 9125), 91, 22, null), 'gold')).toBeNull();
		const unsimulated = ahead(4000, 0, 1, 9125);
		expect(TIERS.map(({ id }) => reportTierChance(unsimulated, id))).toEqual([null, null]);
		const finished = yearReport(2098, [], [], entry(2098), '2099-02-01');
		expect(reportTierChance(finished, 'silver')).toBeNull();
		expect(reportTierWhatIfs(finished, 'silver')).toBeNull();
	});
});

describe('a tier’s bar on the years page', () => {
	const badges = (report: YearReport) =>
		TIERS.map(({ id }) => reportTierStatus(report, id)?.badge ?? null);
	const bars = (report: YearReport) => TIERS.map(({ id }) => reportTierBar(report, id));
	const paced = (report: YearReport, tier: TierId) =>
		report.pace?.tiers.find((each) => each.tier === tier);

	it('is the pace’s own, with the tier’s name, for Met, On pace and Fly more', () => {
		const seen = new Set<string>();
		for (const report of [half(75000), half(60000), half(36000), half(33000), booked]) {
			for (const { id, name } of TIERS) {
				const badge = reportTierStatus(report, id)?.badge;
				if (badge === undefined || badge === 'impossible') continue;
				seen.add(badge);
				const bar = paced(report, id)?.bar;
				expect(bar, 'The pace has no bar, so this shows nothing').toBeTruthy();
				expect(reportTierBar(report, id)).toEqual({ name, ...bar });
			}
		}
		expect([...seen].sort()).toEqual(['flyMore', 'met', 'onPace']);
	});

	it('is none for an Impossible tier, though the pace has one', () => {
		for (const report of [half(0), half(33000)]) {
			expect(badges(report)).toEqual(['flyMore', 'impossible']);
			expect(paced(report, 'gold')?.bar).not.toBeNull();
			expect(bars(report)).toEqual([expect.objectContaining({ name: 'Silver' }), null]);
		}
	});

	it('is over the combined path’s lower PQP for a tier met by it', () => {
		const flights = ['01', '02', '03', '04'].map((day) => flight(`2097-01-${day}`, 1500, true));
		const report = yearReport(2097, flights, [], entry(2097), '2097-12-31');
		expect(badges(report)[0]).toBe('met');
		expect(bars(report)[0]).toEqual({
			name: 'Silver',
			thresholdTenths: 50000,
			safeTenths: 60000,
			flownOrBookedPercent: 120,
			projectedPercent: null
		});
	});

	it('is none where the pace has none, over a threshold of zero', () => {
		const year = entry(2098);
		if (year === null) throw new Error('2098 has no thresholds.');
		const free = { ...year, tiers: { ...year.tiers, silver: { ...year.tiers.silver, pqp: 0 } } };
		const report = yearReport(2098, [flight('2098-02-01', 1000)], [], free, '2098-03-01');
		expect(badges(report)[0]).toBe('onPace');
		expect(paced(report, 'silver')?.bar).toBeNull();
		expect(bars(report)[0]).toBeNull();
	});

	it('is none for a finished year, met or not, and for one with no thresholds', () => {
		const finished = yearReport(
			2098,
			['01', '02', '03', '04'].map((day) => flight(`2098-01-${day}`, 2000)),
			[],
			entry(2098),
			'2099-02-01'
		);
		expect(finished.tiers[0].met).toBe(true);
		for (const report of [finished, over, none]) expect(bars(report)).toEqual([null, null]);
	});
});

describe('pacedYears and paceSections', () => {
	const reports: YearReport[] = [none, dated, over, booked];

	it('keeps the years that have a pace, earliest first, whatever the order given', () => {
		expect(pacedYears(reports).map((report) => report.year)).toEqual([2098, 2099]);
		expect(pacedYears([...reports].reverse()).map((report) => report.year)).toEqual([2098, 2099]);
	});

	it('does not change the list it was given', () => {
		const given = [...reports];
		pacedYears(given);
		expect(given).toEqual(reports);
	});

	it('makes a section for each, earliest first', () => {
		expect(paceSections(reports).map((section) => section.heading)).toEqual([
			'2099 Status (2098 Activity)',
			'2100 Status (2099 Activity)'
		]);
	});

	it('makes none when no year has a pace', () => {
		expect(paceSections([over, none])).toEqual([]);
		expect(paceSections([])).toEqual([]);
	});
});

describe('the rows of a year where years sit side by side', () => {
	it('names a row for the heading, and one for each tier’s badge and one for its line', () => {
		expect(PACE_ROWS.count).toBe(1 + 2 * TIERS.length);
		expect(PACE_ROWS.lines).toBe(
			'[heading-start] [heading-end badge-silver-start] [badge-silver-end line-silver-start] ' +
				'[line-silver-end badge-gold-start] [badge-gold-end line-gold-start] [line-gold-end]'
		);
	});

	it('names every row once, with a line on each side of it, from TIERS', () => {
		const names = PACE_ROWS.lines.match(/[a-z-]+/g) ?? [];
		expect(new Set(names).size).toBe(names.length);
		expect(PACE_ROWS.lines.match(/\[/g)).toHaveLength(PACE_ROWS.count + 1);
		for (const { id } of TIERS) {
			for (const row of [`badge-${id}`, `line-${id}`]) {
				expect(names).toContain(`${row}-start`);
				expect(names).toContain(`${row}-end`);
			}
		}
	});

	it('puts each tier in its own two rows, by lines that the grid names', () => {
		expect(TIERS.map(({ id }) => paceTierRows(id))).toEqual([
			'badge-silver-start / line-silver-end',
			'badge-gold-start / line-gold-end'
		]);
		for (const { id } of TIERS) {
			for (const line of paceTierRows(id).split(' / ')) expect(PACE_ROWS.lines).toContain(line);
		}
	});
});

describe('reportFlightRows, which the years page shows (card #128)', () => {
	const flights = (year: number, count: number, booked = 0) => [
		...Array.from({ length: count - booked }, (_, index) => flight(`${year}-01-${10 + index}`, 10)),
		...Array.from({ length: booked }, (_, index) => flight(`${year}-11-${10 + index}`, 10))
	];

	it('gives the checks met by the count, and says met only when every one is', () => {
		const texts = [0, 1, 3, 4].map((count) => {
			const report = yearReport(2099, flights(2099, count), [], entry(2099), '2099-06-01');
			const [row, ...rest] = reportFlightRows(report);
			expect(rest).toEqual([]);
			return [row.label, row.met, row.required, row.text];
		});
		expect(texts).toEqual([
			['United-operated flights', 0, 4, 'United-operated flights: 0 of 4'],
			['United-operated flights', 1, 4, 'United-operated flights: 1 of 4'],
			['United-operated flights', 3, 4, 'United-operated flights: 3 of 4'],
			['United-operated flights', 4, 4, 'United-operated flights: 4 of 4, met']
		]);
	});

	it('gives the rows of a finished year, which has no pace, from its tiers', () => {
		const finished = yearReport(2100, flights(2100, 3), [], entry(2100), '2101-02-01');
		expect(finished.pace).toBeNull();
		expect(reportFlightRows(finished)).toEqual([
			{
				label: 'United-operated flights',
				met: 3,
				required: 4,
				text: 'United-operated flights: 3 of 4'
			}
		]);
	});

	it('counts booked flights, as the headline does', () => {
		const report = yearReport(2099, flights(2099, 4, 2), [], entry(2099), '2099-06-01');
		expect(report.totals.booked.unitedFlights).toBe(2);
		expect(reportFlightRows(report).map((row) => row.text)).toEqual([
			'United-operated flights: 4 of 4, met'
		]);
	});

	it('fills every check of a year past the need, and says nothing of the surplus', () => {
		const rows = reportFlightRows(
			yearReport(2100, flights(2100, 9), [], entry(2100), '2101-02-01')
		);
		expect(rows).toHaveLength(1);
		expect([rows[0].met, rows[0].required]).toEqual([4, 4]);
		expect(rows[0].text).toBe('United-operated flights: 4 of 4, met');
		expect(rows[0].text).not.toContain('9');
	});

	/** The rows of a finished year with so many flights, against a minimum for Silver and for Gold. */
	const rowsFor = (silver: number, gold: number, count: number) => {
		const minimums = validateQualificationYears({
			years: [
				{
					activityYear: 2102,
					statusYear: 2103,
					source: 'https://example.com/fictional-thresholds',
					checked: '2097-01-01',
					tiers: {
						silver: { pqp: 6000, unitedFlights: silver },
						gold: { pqp: 12000, unitedFlights: gold }
					}
				}
			]
		});
		if (!minimums.ok) throw new Error(minimums.errors.join('\n'));
		return reportFlightRows(
			yearReport(2102, flights(2102, count), [], minimums.years[0], '2103-02-01')
		);
	};

	it('gives a row for each tier when their minimums differ, never more checks than each needs', () => {
		expect(rowsFor(2, 5, 3)).toEqual([
			{
				label: 'United-operated flights, Silver',
				met: 2,
				required: 2,
				text: 'United-operated flights, Silver: 2 of 2, met'
			},
			{
				label: 'United-operated flights, Gold',
				met: 3,
				required: 5,
				text: 'United-operated flights, Gold: 3 of 5'
			}
		]);
	});

	it('gives no row to a tier whose minimum is zero, and the other tier its own', () => {
		expect(rowsFor(0, 2, 1)).toEqual([
			{
				label: 'United-operated flights, Gold',
				met: 1,
				required: 2,
				text: 'United-operated flights, Gold: 1 of 2'
			}
		]);
	});

	it('gives no row to a year in which every minimum is zero, with flights and without', () => {
		expect([rowsFor(0, 0, 0), rowsFor(0, 0, 3)]).toEqual([[], []]);
	});

	it('gives no row to a year with no thresholds, which has no tiers', () => {
		expect(reportFlightRows(none)).toEqual([]);
	});
});
