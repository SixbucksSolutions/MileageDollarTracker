import { describe, expect, it } from 'vitest';
import {
	dateText,
	flightRows,
	hasRate,
	LARGE_RATE_TIER,
	monthName,
	PACE_ROWS,
	paceDateLine,
	paceFlightsRow,
	paceLineRow,
	paceLineParts,
	paceLineText,
	paceLines,
	paceRate,
	paceRateRow,
	paceSection,
	paceSections,
	paceTierLine,
	paceTierParts,
	pacedYears,
	RATE_NOTE,
	rateText,
	reportFlightRows,
	reportRate,
	VERDICT_TEXT
} from './pace-display.ts';
import type { PaceProjection, PaceTier, YearPace } from './pace.ts';
import { TIERS, validateQualificationYears } from './qualification-years.ts';
import { yearReport, type YearReport } from './year-standing.ts';

// Every number here is made up. The tiers are written by hand, so that each state and each wording
// is checked without the arithmetic of `pace.ts`, which `pace.spec.ts` checks; the reports at the
// end come through `yearReport` with fictional thresholds, to check the two files agree, and the
// projections of `tier()`, `BEHIND` and `GOLD` are checked there against a real report's.

// Every projection is as of August 14, day 226 of 365, and its rate, share, year-end total and day
// reached follow from one PQP, as `pace.ts` works them out. This one is 4,500 of 6,000 PQP.
function projection(fields: Partial<PaceProjection> = {}): PaceProjection {
	return {
		rateHundredths: 121,
		percentOfThreshold: 75,
		yearEndTenths: 72670,
		onPace: true,
		reachDate: '2099-10-29',
		reachMonth: 10,
		shortfallTenths: null,
		...fields
	};
}

/** 4,000 of 6,000 PQP: reaches the threshold on December 5, at a rate of 1.07, so behind pace. */
const BEHIND = projection({
	rateHundredths: 107,
	percentOfThreshold: 66,
	yearEndTenths: 64600,
	onPace: false,
	reachDate: '2099-12-05',
	reachMonth: 12
});

function tier(fields: Partial<PaceTier> = {}): PaceTier {
	return {
		tier: 'silver',
		name: 'Silver',
		state: 'projected',
		path: null,
		pqpTenths: 45000,
		thresholdTenths: 60000,
		unitedFlights: { count: 3, required: 4, needed: 1 },
		projection: projection(),
		...fields
	};
}

const GOLD = {
	tier: 'gold' as const,
	name: 'Gold',
	thresholdTenths: 120000,
	// The same PQP and year-end total as Silver's, against twice the threshold.
	projection: projection({
		rateHundredths: 60,
		percentOfThreshold: 37,
		onPace: false,
		reachDate: null,
		reachMonth: null,
		shortfallTenths: 47330
	})
};

function pace(tiers: PaceTier[], fields: Partial<YearPace> = {}): YearPace {
	return {
		date: '2099-08-14',
		basis: 'latestFlight',
		dayOfYear: 226,
		daysInYear: 365,
		percentOfYear: 62,
		tiers,
		...fields
	};
}

describe('monthName', () => {
	it('names January to December', () => {
		expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(monthName)).toEqual([
			'January',
			'February',
			'March',
			'April',
			'May',
			'June',
			'July',
			'August',
			'September',
			'October',
			'November',
			'December'
		]);
	});

	it('refuses a number that is not a month', () => {
		for (const month of [0, 13, 1.5, Number.NaN]) {
			expect(() => monthName(month)).toThrow(RangeError);
		}
	});
});

describe('dateText', () => {
	it('writes the month and the day without a leading zero', () => {
		expect(dateText('2099-08-14')).toBe('August 14');
		expect(dateText('2099-03-03')).toBe('March 3');
		expect(dateText('2099-01-01')).toBe('January 1');
		expect(dateText('2096-12-31')).toBe('December 31');
	});

	it('refuses text that is not YYYY-MM-DD, or a month that does not exist', () => {
		for (const text of [
			'',
			'2099-8-14',
			'08/14/2099',
			'2099-13-01',
			'2099-00-10',
			'2099-08-14T00'
		]) {
			expect(() => dateText(text)).toThrow(RangeError);
		}
	});
});

describe('paceDateLine', () => {
	it('says the latest flight when a flight dates the pace', () => {
		expect(paceDateLine(pace([]))).toBe('As of your latest flight, August 14:');
	});

	it('says today when today dates the pace', () => {
		expect(paceDateLine(pace([], { date: '2099-03-03', basis: 'today' }))).toBe(
			'As of today, March 3:'
		);
	});
});

describe('paceTierLine', () => {
	const at = pace([]);

	it('says a projected tier that reaches its threshold in time, and is on pace', () => {
		expect(paceTierLine(tier(), at)).toBe(
			'Silver: 75% of 6,000 PQP at 62% of the year. At this rate, Silver in October.'
		);
	});

	it('says a projected tier that reaches its threshold in time, and is behind pace', () => {
		const behind = tier({ pqpTenths: 40000, projection: BEHIND });
		expect(paceTierLine(behind, at)).toBe(
			'Silver: 66% of 6,000 PQP at 62% of the year. At this rate, Silver in December.'
		);
	});

	it('says the year-end PQP and the shortfall of a projected tier that falls short', () => {
		const short = tier({
			...GOLD,
			pqpTenths: 30000,
			projection: projection({
				rateHundredths: 40,
				percentOfThreshold: 25,
				yearEndTenths: 48450,
				onPace: false,
				reachDate: null,
				reachMonth: null,
				shortfallTenths: 71550
			})
		});
		expect(paceTierLine(short, at)).toBe(
			'Gold: 25% of 12,000 PQP at 62% of the year. At this rate, 4,845 PQP by December 31, ' +
				'7,155 short.'
		);
	});

	it('shows a decimal place only when the PQP has one', () => {
		const short = tier({
			thresholdTenths: 60005,
			projection: projection({
				rateHundredths: 20,
				percentOfThreshold: 12,
				yearEndTenths: 12345,
				onPace: false,
				reachDate: null,
				reachMonth: null,
				shortfallTenths: 47660
			})
		});
		expect(paceTierLine(short, at)).toBe(
			'Silver: 12% of 6,000.5 PQP at 62% of the year. At this rate, 1,234.5 PQP by December 31, ' +
				'4,766 short.'
		);
	});

	it('says a met tier is met', () => {
		expect(paceTierLine(tier({ state: 'met', projection: null }), at)).toBe('Silver: met.');
	});

	it('says a tier whose PQP is reached, and the one United-operated flight it needs', () => {
		const reached = tier({ state: 'pqpReached', projection: null });
		expect(paceTierLine(reached, at)).toBe(
			'Silver: 6,000 PQP reached; 1 more United-operated flight needed.'
		);
	});

	it('says flights, in the plural, when it needs more than one', () => {
		const reached = tier({
			state: 'pqpReached',
			projection: null,
			unitedFlights: { count: 1, required: 4, needed: 3 }
		});
		expect(paceTierLine(reached, at)).toBe(
			'Silver: 6,000 PQP reached; 3 more United-operated flights needed.'
		);
	});

	it('leaves the flights out of a reached tier that needs none', () => {
		const reached = tier({
			state: 'pqpReached',
			projection: null,
			unitedFlights: { count: 4, required: 4, needed: 0 }
		});
		expect(paceTierLine(reached, at)).toBe('Silver: 6,000 PQP reached.');
	});

	it('says a tier with no PQP has none, lower case after its name', () => {
		const none = tier({ state: 'noPqp', pqpTenths: 0, projection: null });
		expect(paceTierLine(none, at)).toBe('Silver: no PQP yet this year.');
	});

	it('refuses a projected tier with no projection, which pace.ts never gives', () => {
		expect(() => paceTierLine(tier({ projection: null }), at)).toThrow(RangeError);
	});
});

describe('flightRows', () => {
	const flights = (count: number, required = 4) => ({
		count,
		required,
		needed: Math.max(0, required - count)
	});
	const both = (count: number, required = 4) =>
		pace([
			tier({ unitedFlights: flights(count, required) }),
			tier({ ...GOLD, unitedFlights: flights(count, required) })
		]);

	it('gives no checks met for none of four', () => {
		expect(flightRows(both(0))).toEqual([
			{
				label: 'United-operated flights',
				met: 0,
				required: 4,
				text: 'United-operated flights: 0 of 4',
				tier: null
			}
		]);
	});

	it('gives the first check met for one of four', () => {
		const [row] = flightRows(both(1));
		expect([row.met, row.required]).toEqual([1, 4]);
		expect(row.text).toBe('United-operated flights: 1 of 4');
	});

	it('gives three met for three of four, and does not say it is met', () => {
		const [row] = flightRows(both(3));
		expect([row.met, row.required]).toEqual([3, 4]);
		expect(row.text).toBe('United-operated flights: 3 of 4');
	});

	it('gives every check met for four of four, and says so', () => {
		const [row] = flightRows(both(4));
		expect([row.met, row.required]).toEqual([4, 4]);
		expect(row.text).toBe('United-operated flights: 4 of 4, met');
	});

	it('shows no number past the minimum for a count over it', () => {
		const [row] = flightRows(both(9));
		expect([row.met, row.required]).toEqual([4, 4]);
		expect(row.text).toBe('United-operated flights: 4 of 4, met');
		expect(row.text).not.toContain('9');
	});

	it('gives a row for each tier when their minimums differ, with the tier in the label', () => {
		const rows = flightRows(
			pace([
				tier({ unitedFlights: flights(3, 2) }),
				tier({ ...GOLD, unitedFlights: flights(3, 4) })
			])
		);
		expect(rows).toEqual([
			{
				label: 'United-operated flights, Silver',
				met: 2,
				required: 2,
				text: 'United-operated flights, Silver: 2 of 2, met',
				tier: 'silver'
			},
			{
				label: 'United-operated flights, Gold',
				met: 3,
				required: 4,
				text: 'United-operated flights, Gold: 3 of 4',
				tier: 'gold'
			}
		]);
	});

	it('gives a row for each tier when only their counts differ', () => {
		const rows = flightRows(
			pace([tier({ unitedFlights: flights(4) }), tier({ ...GOLD, unitedFlights: flights(2) })])
		);
		expect(rows.map((row) => row.text)).toEqual([
			'United-operated flights, Silver: 4 of 4, met',
			'United-operated flights, Gold: 2 of 4'
		]);
	});

	it('gives no row for a pace with no tier', () => {
		expect(flightRows(pace([]))).toEqual([]);
	});

	it('writes a count with thousands separators', () => {
		const [row] = flightRows(pace([tier({ unitedFlights: flights(1200, 1500) })]));
		expect(row.text).toBe('United-operated flights: 1,200 of 1,500');
	});

	it('starts every label and text with a capital', () => {
		for (const row of flightRows(both(2))) {
			expect(row.label).toMatch(/^[A-Z]/);
			expect(row.text).toMatch(/^[A-Z]/);
		}
	});
});

describe('paceLines', () => {
	it('gives a line for each tier and none for the United-operated flights', () => {
		const lines = paceLines(
			pace([tier(), tier({ ...GOLD, state: 'met', projection: null })], { basis: 'today' })
		);
		expect(lines).toEqual([
			'Silver: 75% of 6,000 PQP at 62% of the year. At this rate, Silver in October.',
			'Gold: met.'
		]);
	});

	it('says no PQP once for a year whose tiers have none', () => {
		const none = { state: 'noPqp' as const, pqpTenths: 0, projection: null };
		expect(paceLines(pace([tier(none), tier({ ...GOLD, ...none })]))).toEqual([
			'No PQP yet this year.'
		]);
	});

	it('says no PQP for each tier when only some have none', () => {
		const none = tier({ state: 'noPqp', pqpTenths: 0, projection: null });
		const lines = paceLines(pace([none, tier({ ...GOLD, state: 'met', projection: null })]));
		expect(lines).toEqual(['Silver: no PQP yet this year.', 'Gold: met.']);
	});
});

describe('paceTierParts and paceLineParts', () => {
	const at = pace([]);

	it('gives the name, the words, and the rate with its verdict of an on-pace tier apart', () => {
		expect(paceTierParts(tier(), at)).toEqual({
			name: 'Silver:',
			text: '75% of 6,000 PQP at 62% of the year. At this rate, Silver in October.',
			rate: {
				tier: 'silver',
				label: 'Silver burndown rate',
				value: '1.21',
				verdict: 'onPace',
				large: true
			},
			tier: 'silver'
		});
	});

	it('gives a behind-pace verdict with the rate, and not in the words', () => {
		const behind = tier({ pqpTenths: 40000, projection: BEHIND });
		expect(paceTierParts(behind, at)).toEqual({
			name: 'Silver:',
			text: '66% of 6,000 PQP at 62% of the year. At this rate, Silver in December.',
			rate: {
				tier: 'silver',
				label: 'Silver burndown rate',
				value: '1.07',
				verdict: 'behind',
				large: true
			},
			tier: 'silver'
		});
	});

	it('gives no rate and no verdict to a tier that is not projected', () => {
		const states = [
			tier({ state: 'met', projection: null }),
			tier({ state: 'pqpReached', projection: null }),
			tier({ state: 'noPqp', pqpTenths: 0, projection: null })
		];
		expect(states.map((each) => paceTierParts(each, at))).toEqual([
			{ name: 'Silver:', text: 'met.', rate: null, tier: 'silver' },
			{
				name: 'Silver:',
				text: '6,000 PQP reached; 1 more United-operated flight needed.',
				rate: null,
				tier: 'silver'
			},
			{ name: 'Silver:', text: 'no PQP yet this year.', rate: null, tier: 'silver' }
		]);
	});

	it('names no tier in the line that says once that a year has no PQP', () => {
		const none = { state: 'noPqp' as const, pqpTenths: 0, projection: null };
		expect(paceLineParts(pace([tier(none), tier({ ...GOLD, ...none })]))).toEqual([
			{ name: null, text: 'No PQP yet this year.', rate: null, tier: null }
		]);
	});

	it('words the verdicts', () => {
		expect(VERDICT_TEXT).toEqual({
			onPace: 'On pace.',
			behind: 'Behind pace: book more travel.'
		});
	});

	it('joins the parts into exactly the line, with single spaces', () => {
		const reached = tier({ ...GOLD, state: 'pqpReached', projection: null });
		const noPqp = tier({ state: 'noPqp', pqpTenths: 0, projection: null });
		const behind = tier({ pqpTenths: 40000, projection: BEHIND });
		const cases: [PaceTier, string][] = [
			[tier({ state: 'met', projection: null }), 'Silver: met.'],
			[reached, 'Gold: 12,000 PQP reached; 1 more United-operated flight needed.'],
			[noPqp, 'Silver: no PQP yet this year.'],
			[tier(), 'Silver: 75% of 6,000 PQP at 62% of the year. At this rate, Silver in October.'],
			[behind, 'Silver: 66% of 6,000 PQP at 62% of the year. At this rate, Silver in December.']
		];
		for (const [each, line] of cases) {
			expect(paceLineText(paceTierParts(each, at))).toBe(line);
		}
		expect(paceLineParts(pace([noPqp, tier({ ...GOLD, ...noPqp })])).map(paceLineText)).toEqual([
			'No PQP yet this year.'
		]);
	});
});

// Fictional thresholds: 2098 and 2099 are paced, 2100 is not, 2101 has none.
const check = validateQualificationYears({
	years: [2098, 2099, 2100].map((activityYear) => ({
		activityYear,
		statusYear: activityYear + 1,
		source: 'https://example.com/fictional-thresholds',
		checked: '2097-01-01',
		tiers: {
			silver: { pqp: 6000, unitedFlights: 4 },
			gold: { pqp: 12000, unitedFlights: 4 }
		}
	}))
});
if (!check.ok) throw new Error(check.errors.join('\n'));
const entry = (year: number) => check.years.find((each) => each.activityYear === year) ?? null;

const flight = (departureDate: string, pqp: number) => ({ departureDate, pqp, pqf: false });

// 2099 on 2099-03-03 with no flight after it: a pace dated today.
const dated = yearReport(2099, [flight('2099-01-20', 100)], [], entry(2099), '2099-03-03');
// 2098 with a flight booked after its today, 2098-08-14, which dates the pace.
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

describe('the burndown rate', () => {
	// Every tenth of a PQP from 2,400 to 4,800 on July 1 of 2096, day 183 of 366, where the year-end
	// total is exactly twice the PQP, so Silver's 6,000 is reached from 3,000 and on pace from 3,600.
	const leap = validateQualificationYears({
		years: [
			{
				activityYear: 2096,
				statusYear: 2097,
				source: 'https://example.com/fictional-thresholds',
				checked: '2095-01-01',
				tiers: {
					silver: { pqp: 6000, unitedFlights: 4 },
					gold: { pqp: 12000, unitedFlights: 4 }
				}
			}
		]
	});
	if (!leap.ok) throw new Error(leap.errors.join('\n'));
	const sweep = Array.from({ length: 24001 }, (_, index) => 24000 + index).map((pqpTenths) => {
		const activity = [{ date: '2096-02-01', pqpTenths, pqf: 0 }];
		const report = yearReport(2096, [], activity, leap.years[0], '2096-07-01');
		const silver = report.pace?.tiers.find((each) => each.tier === 'silver');
		const rate = reportRate(report, 'silver');
		if (!silver?.projection || rate === null) throw new Error(`No rate at ${pqpTenths} tenths.`);
		return { value: rate.value, verdict: rate.verdict, reached: silver.projection.reachDate };
	});

	it('checks the hand-written projections above against a real report', () => {
		const at = (pqp: number) =>
			yearReport(2099, [flight('2099-08-14', pqp)], [], entry(2099), '2099-03-03').pace;
		expect(at(4500)?.percentOfYear).toBe(62);
		expect(at(4500)?.tiers.map((each) => each.projection)).toEqual([projection(), GOLD.projection]);
		expect(at(4000)?.tiers[0].projection).toEqual(BEHIND);
	});

	it('always has two decimals', () => {
		expect([0, 5, 55, 100, 110, 121, 1234, 123456].map(rateText)).toEqual([
			'0.00',
			'0.05',
			'0.55',
			'1.00',
			'1.10',
			'1.21',
			'12.34',
			'1,234.56'
		]);
	});

	it('refuses a rate that is not whole hundredths of 0 or more', () => {
		for (const rate of [-1, 110.5, Number.NaN]) expect(() => rateText(rate)).toThrow(RangeError);
	});

	it('names what it is, and carries the verdict of its tier', () => {
		const behind = tier({ ...GOLD });
		expect(paceRate(behind)).toEqual({
			tier: 'gold',
			label: 'Gold burndown rate',
			value: '0.60',
			verdict: 'behind',
			large: false
		});
	});

	it('is large for Silver alone, whatever the order of the tiers', () => {
		expect(LARGE_RATE_TIER).toBe('silver');
		const reversed = [tier({ ...GOLD }), tier()].map(paceRate);
		expect(reversed.map((rate) => [rate?.tier, rate?.large])).toEqual([
			['gold', false],
			['silver', true]
		]);
	});

	it('is null for a tier that is met, has its PQP reached or has no PQP', () => {
		for (const state of ['met', 'pqpReached', 'noPqp'] as const) {
			expect(paceRate(tier({ state, projection: null })), state).toBeNull();
		}
	});

	it('is the same from a year’s report as from its pace, found by the tier', () => {
		const tiers = booked.pace?.tiers ?? [];
		expect(tiers.map((each) => reportRate(booked, each.tier))).toEqual(tiers.map(paceRate));
		expect(reportRate(booked, 'silver')?.label).toBe('Silver burndown rate');
		expect(hasRate(booked)).toBe(true);
	});

	it('is null for a finished year and a year with no thresholds, which have no pace', () => {
		for (const report of [over, none]) {
			expect(reportRate(report, 'silver')).toBeNull();
			expect(reportRate(report, 'gold')).toBeNull();
			expect(hasRate(report)).toBe(false);
		}
	});

	it('is in no tier of a paced year with no PQP, so that year has none to show', () => {
		const empty = yearReport(2099, [], [], entry(2099), '2099-03-03');
		expect(empty.pace).not.toBeNull();
		expect(hasRate(empty)).toBe(false);
	});

	it('has a note whose figures are where pace.ts reaches the target and turns on pace', () => {
		const figures = /^(\d+\.\d\d) lands exactly .* On pace starts at (\d+\.\d\d),/.exec(RATE_NOTE);
		const [, lands, starts] = figures ?? [];
		// The lowest rate that reaches the threshold does so on December 31.
		const first = sweep.find((each) => each.reached !== null);
		expect(first).toMatchObject({ value: lands, reached: '2096-12-31' });
		// The lowest rate on pace is the note's, and every rate under it is behind.
		const onPace = sweep.filter((each) => each.verdict === 'onPace').map((each) => each.value);
		const behind = sweep.filter((each) => each.verdict === 'behind').map((each) => each.value);
		expect(onPace[0], 'pace.ts turns on pace at another rate than RATE_NOTE says').toBe(starts);
		expect(onPace).not.toContain(behind.at(-1));
		expect(Number(behind.at(-1))).toBeLessThan(Number(starts));
	});

	it('has the note’s words as the architect set them', () => {
		expect(RATE_NOTE).toBe(
			'1.00 lands exactly on the target on December 31. ' +
				'On pace starts at 1.20, to land with margin to spare.'
		);
	});
});

describe('paceSection', () => {
	it('gives a year its heading, date line and lines', () => {
		expect(dated.pace?.basis).toBe('today');
		const section = paceSection(dated);
		expect(section?.year).toBe(2099);
		expect(section?.heading).toBe('2100 Status (2099 Activity)');
		expect(section?.dateLine).toBe('As of today, March 3:');
		expect(section?.lines).toHaveLength(2);
		expect(section?.parts.map(paceLineText)).toEqual(section?.lines);
		expect(section?.flights.map((row) => row.text)).toEqual(['United-operated flights: 1 of 4']);
	});

	it('dates a year with a booked flight by that flight', () => {
		expect(booked.pace?.basis).toBe('latestFlight');
		expect(paceSection(booked)?.dateLine).toBe('As of your latest flight, August 14:');
	});

	it('gives nothing for a year with no pace', () => {
		expect(over.pace).toBeNull();
		expect(none.pace).toBeNull();
		expect(paceSection(over)).toBeNull();
		expect(paceSection(none)).toBeNull();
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

describe('the wording', () => {
	it('starts every line with a capital', () => {
		for (const report of [dated, booked]) {
			const section = paceSection(report);
			for (const line of [section?.dateLine, ...(section?.lines ?? [])]) {
				expect(line).toMatch(/^[A-Z]/);
			}
		}
	});
});

describe('the rows of a year where years sit side by side', () => {
	it('names a row for the heading, the date line, each tier’s rate and line, and its flights', () => {
		expect(PACE_ROWS.count).toBe(2 + 3 * TIERS.length);
		expect(PACE_ROWS.lines).toBe(
			'[heading-start] [heading-end date-start] [date-end rate-silver-start] ' +
				'[rate-silver-end tier-silver-start tiers-start] [tier-silver-end rate-gold-start] ' +
				'[rate-gold-end tier-gold-start] [tier-gold-end tiers-end flights-silver-start ' +
				'flights-start] [flights-silver-end flights-gold-start] [flights-gold-end flights-end]'
		);
	});

	it('names every row once, with a line on each side of it, from TIERS', () => {
		const names = PACE_ROWS.lines.match(/[a-z-]+/g) ?? [];
		expect(new Set(names).size).toBe(names.length);
		expect(PACE_ROWS.lines.match(/\[/g)).toHaveLength(PACE_ROWS.count + 1);
		for (const { id } of TIERS) {
			for (const row of [`rate-${id}`, `tier-${id}`, `flights-${id}`]) {
				expect(names).toContain(`${row}-start`);
				expect(names).toContain(`${row}-end`);
			}
		}
	});

	it('puts each line in its own tier’s row, whatever its place in the year', () => {
		const met = tier({ ...GOLD, state: 'met', projection: null });
		// Gold first, so that a line placed by its position would land in Silver's row.
		expect(paceLineParts(pace([met, tier()])).map(paceLineRow)).toEqual([
			'tier-gold',
			'tier-silver'
		]);
	});

	it('puts each rate in its own tier’s row, whatever its place in the year', () => {
		const rates = paceLineParts(pace([tier({ ...GOLD }), tier()])).flatMap(
			(line) => line.rate ?? []
		);
		expect(rates.map(paceRateRow)).toEqual(['rate-gold', 'rate-silver']);
	});

	it('spans every tier’s row with the line that says once that a year has no PQP', () => {
		const none = { state: 'noPqp' as const, pqpTenths: 0, projection: null };
		expect(paceLineParts(pace([tier(none), tier({ ...GOLD, ...none })])).map(paceLineRow)).toEqual([
			'tiers'
		]);
	});

	it('puts each tier’s flights in its tier’s row, and the row every tier shares across them', () => {
		const flights = (count: number) => ({ count, required: 4, needed: Math.max(0, 4 - count) });
		const apart = pace([
			tier({ ...GOLD, unitedFlights: flights(2) }),
			tier({ unitedFlights: flights(4) })
		]);
		expect(flightRows(apart).map(paceFlightsRow)).toEqual(['flights-gold', 'flights-silver']);
		const shared = pace([
			tier({ unitedFlights: flights(2) }),
			tier({ ...GOLD, unitedFlights: flights(2) })
		]);
		expect(flightRows(shared).map(paceFlightsRow)).toEqual(['flights']);
	});
});

describe('reportFlightRows, which the years page shows (card #128)', () => {
	const flights = (year: number, count: number, booked = 0) => [
		...Array.from({ length: count - booked }, (_, index) => flight(`${year}-01-${10 + index}`, 10)),
		...Array.from({ length: booked }, (_, index) => flight(`${year}-11-${10 + index}`, 10))
	];

	it('gives exactly the rows of the pace, for every year that has one', () => {
		const paced = [
			dated,
			booked,
			yearReport(2099, flights(2099, 4), [], entry(2099), '2099-06-01'),
			yearReport(2099, flights(2099, 9, 3), [], entry(2099), '2099-06-01'),
			yearReport(
				2098,
				[],
				[{ date: '2098-01-02', pqpTenths: 10, pqf: 0 }],
				entry(2098),
				'2098-02-01'
			)
		];
		for (const report of paced) {
			expect(report.pace).not.toBeNull();
			if (report.pace) expect(reportFlightRows(report)).toEqual(flightRows(report.pace));
		}
	});

	it('gives the rows of a finished year, which has no pace, from its tiers', () => {
		const finished = yearReport(2100, flights(2100, 3), [], entry(2100), '2101-02-01');
		expect(finished.pace).toBeNull();
		expect(reportFlightRows(finished)).toEqual([
			{
				label: 'United-operated flights',
				met: 3,
				required: 4,
				text: 'United-operated flights: 3 of 4',
				tier: null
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

	it('gives a row for each tier when their minimums differ, never more checks than each needs', () => {
		const differ = validateQualificationYears({
			years: [
				{
					activityYear: 2102,
					statusYear: 2103,
					source: 'https://example.com/fictional-thresholds',
					checked: '2097-01-01',
					tiers: {
						silver: { pqp: 6000, unitedFlights: 2 },
						gold: { pqp: 12000, unitedFlights: 5 }
					}
				}
			]
		});
		if (!differ.ok) throw new Error(differ.errors.join('\n'));
		const report = yearReport(2102, flights(2102, 3), [], differ.years[0], '2103-02-01');
		expect(reportFlightRows(report)).toEqual([
			{
				label: 'United-operated flights, Silver',
				met: 2,
				required: 2,
				text: 'United-operated flights, Silver: 2 of 2, met',
				tier: 'silver'
			},
			{
				label: 'United-operated flights, Gold',
				met: 3,
				required: 5,
				text: 'United-operated flights, Gold: 3 of 5',
				tier: 'gold'
			}
		]);
	});

	it('gives no row to a year with no thresholds, which has no tiers', () => {
		expect(reportFlightRows(none)).toEqual([]);
	});
});
