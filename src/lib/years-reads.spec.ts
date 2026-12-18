import { describe, expect, it } from 'vitest';
import { dateOfDay } from './calendar-date.ts';
import type { PaceEstimate } from './pace.ts';
import { validateQualificationYears } from './qualification-years.ts';
import { parseYearReports, yearReportFromJson } from './years-reads.ts';
import { yearReportJson } from './server/years.ts';
import { yearReport, type YearReport } from './year-standing.ts';
import {
	allReports,
	booked,
	chances,
	costed,
	costFlight,
	dated,
	lastDay,
	met,
	metChances,
	none,
	noPqp,
	over,
	simulatedReports,
	thresholds as thresholdsOf,
	unpriced
} from './years-reads.fixtures.ts';

// The server's JSON of a report, as the API sends it and the browser parses it.
function wire(value: unknown): unknown {
	return JSON.parse(JSON.stringify(value));
}

const NO_ESTIMATE: PaceEstimate = {
	currentTenths: NaN,
	flights: null,
	activity: null,
	yearEndTenths: NaN
};

describe('yearReportFromJson', () => {
	it.each([
		['a year with flights, one booked, and activity to project', booked],
		['a year with activity that takes PQP away, and so none to project', dated],
		['a year with a met tier, a PQP total with a tenth, and a tier one flight short', met],
		['a year with no PQP yet', noPqp],
		['a year that is over, so it has thresholds and no pace', over],
		['a year with no thresholds, so it has no tiers and no pace', none]
	])('turns the server’s JSON back into the report for %s', (_name, report) => {
		expect(yearReportFromJson(wire(yearReportJson(report)))).toEqual(report);
	});

	it('gives every PQP back as exact tenths, whatever the tenths are', () => {
		for (let tenths = -2000; tenths <= 40000; tenths += 1) {
			const json = wire(
				yearReportJson({
					...noPqp,
					totals: { ...noPqp.totals, activity: { pqpTenths: tenths, pqf: 0, rows: 1 } }
				})
			);
			expect(yearReportFromJson(json).totals.activity.pqpTenths).toBe(tenths);
		}
	});

	it('gives every rate from 0.00 to 10.00 back as the exact hundredths of the pace', () => {
		// On December 31 nothing is projected, so the estimate is the PQP from activity, and every
		// hundredth of Gold's rate under 1.00 can be reached. Over that, a year of 1 PQP has the rest from
		// a year before it, at 364 days' worth on January 1.
		for (let rate = 0; rate <= 1000; rate += 1) {
			const tenths = rate * 1200;
			const rows =
				rate < 100
					? [
							{
								date: '2099-01-01',
								description: 'Fictional activity',
								pqpTenths: Math.max(1, tenths),
								pqf: 0,
								annualRecurring: true
							}
						]
					: [
							{
								date: '2098-06-01',
								description: 'Fictional activity',
								pqpTenths: 0,
								pqf: 0,
								annualRecurring: false
							}
						];
			if (rate >= 100) rows[0].pqpTenths = Math.ceil((tenths * 365) / 364) + 10;
			const sent = costed(yearReport(2099, [], rows, thresholdsOf(2099), '2099-01-01'), []);
			expect(sent.pace?.tiers[1].projection?.rateHundredths).toBe(rate);

			const json = yearReportJson(sent);
			expect(JSON.stringify(json.pace?.tiers[1].projection?.rate)).toMatch(/^\d+(\.\d{1,2})?$/);
			expect(yearReportFromJson(wire(json)).pace).toEqual(sent.pace);
		}
	});

	it('gives every number of months from 0.1 to 12.0 back as exact tenths', () => {
		const seen = new Set<number>();
		for (let day = 1; day < 365; day += 1) {
			// The flight is of 2098, so 2099 has none to cost.
			const sent = costed(
				yearReport(
					2099,
					[{ departureDate: '2098-12-31', pqp: 3650, pqf: false }],
					[
						{
							date: '2098-12-31',
							description: 'Fictional activity',
							pqpTenths: 36_500,
							pqf: 0,
							annualRecurring: false
						}
					],
					thresholdsOf(2099),
					dateOfDay(2099, day)
				),
				[]
			);
			expect(yearReportFromJson(wire(yearReportJson(sent))).pace).toEqual(sent.pace);
			seen.add(sent.pace?.estimate.flights?.monthsTenths ?? 0);
		}
		const aheadFlights = [{ departureDate: '2100-12-31', pqp: 1, pqf: false }];
		const ahead = costed(
			yearReport(
				2100,
				aheadFlights,
				[
					{
						date: '2099-05-01',
						description: 'Fictional activity',
						pqpTenths: 3650,
						pqf: 0,
						annualRecurring: false
					}
				],
				thresholdsOf(2100),
				'2099-06-01'
			),
			unpriced(aheadFlights)
		);
		expect(ahead.pace?.estimate.activity?.monthsTenths).toBe(120);
		expect(yearReportFromJson(wire(yearReportJson(ahead))).pace).toEqual(ahead.pace);
		expect(seen.size).toBeGreaterThan(110);
	});

	/** A year's JSON with one field of it, named by its path, set to a value, or taken away. */
	function tampered(report: YearReport, path: string, value: unknown): unknown {
		const json = wire(yearReportJson(report));
		const names = path.split('.');
		const last = names.pop() ?? '';
		let at = json as Record<string, unknown>;
		for (const name of names) at = at[name] as Record<string, unknown>;
		if (!(last in at)) throw new Error(`The JSON has no ${path}.`);
		if (value === undefined) delete at[last];
		else at[last] = value;
		return json;
	}

	/** Requires the read to refuse a field set to each of some values, and to name the field. */
	function refuses(report: YearReport, path: string, values: unknown[], named = path): void {
		const where = `the year.${named}`.replace(/\.(\d+)/g, '[$1]');
		for (const value of values) {
			const json = tampered(report, path, value);
			const at = `${path} = ${JSON.stringify(value) ?? String(value)}`;
			expect(() => yearReportFromJson(json), at).toThrow(TypeError);
			expect(() => yearReportFromJson(json), at).toThrow(where);
		}
	}

	/** Values that are no number of any kind. */
	const NOT_NUMBERS = [undefined, '25', NaN, Infinity, [], {}];

	// What the tests below rest on: what each fictional year's tiers are, and what it projects.
	it('has a fictional year for each state of a tier and each kind of estimate', () => {
		const states = [met, booked, dated, noPqp].map((report) => report.pace?.tiers);
		expect(states.map((tiers) => tiers?.map((tier) => tier.state))).toEqual([
			['met', 'pqpReached'],
			['projected', 'projected'],
			['projected', 'projected'],
			['noPqp', 'noPqp']
		]);
		const lines = [met, booked, dated, noPqp].map((report) => report.pace?.estimate);
		expect(lines.map((each) => [each?.flights !== null, each?.activity !== null])).toEqual([
			[true, true],
			[true, true],
			[true, false],
			[false, false]
		]);
	});

	it('refuses an estimate that is not one, or whose parts do not add up', () => {
		refuses(booked, 'pace.estimate', [undefined, null, 7, []]);
		const { currentTenths, yearEndTenths } = booked.pace?.estimate ?? NO_ESTIMATE;
		const beside = (tenths: number) => [tenths - 1, tenths + 1, tenths * 10].map((t) => t / 10);
		refuses(booked, 'pace.estimate.current', [...NOT_NUMBERS, null, ...beside(currentTenths)]);
		refuses(booked, 'pace.estimate.yearEnd', [...NOT_NUMBERS, null, ...beside(yearEndTenths)]);
		// The estimate starts from the year's PQP, whichever of the two is changed.
		refuses(booked, 'totals.all.pqp', beside(currentTenths), 'pace.estimate.current');
	});

	it.each(['flights', 'activity'])('refuses a projected line of %s that is not one', (line) => {
		const at = `pace.estimate.${line}`;
		refuses(booked, at, [undefined, 0, 'none', []]);
		refuses(booked, `${at}.pqp`, [...NOT_NUMBERS, null, 0, -10, 10.5]);
		refuses(booked, `${at}.months`, [...NOT_NUMBERS, null, 0, -1, 12.1, 3.55, 0.1 + 0.2]);
		// A whole line or a PQP that is another number breaks the sum, whose total is then refused.
		const pqp = (booked.pace?.estimate[line as 'flights'] ?? { pqpTenths: 0 }).pqpTenths / 10;
		refuses(booked, `${at}.pqp`, [pqp - 1, pqp + 1], 'pace.estimate.yearEnd');
		refuses(booked, at, [null], 'pace.estimate.yearEnd');
	});

	it('refuses a tier whose state its standing and the estimate do not make', () => {
		const states = ['met', 'pqpReached', 'noPqp', 'projected'];
		for (const report of [met, booked, dated, noPqp]) {
			for (const [index, tier] of (report.pace?.tiers ?? []).entries()) {
				const others = states.filter((state) => state !== tier.state);
				refuses(report, `pace.tiers.${index}.state`, [undefined, null, 'ahead', ...others]);
			}
		}
	});

	it('refuses a rate or a verdict that is not the estimate over the threshold', () => {
		for (const index of [0, 1]) {
			const at = `pace.tiers.${index}.projection`;
			const rate = (booked.pace?.tiers[index].projection?.rateHundredths ?? NaN) / 100;
			refuses(booked, `${at}.rate`, [...NOT_NUMBERS, null, -0.01, 1e300, 1.105, 0.1 + 0.2]);
			refuses(booked, `${at}.rate`, [rate - 0.01, rate + 0.01, rate + 1]);
			refuses(booked, `${at}.onPace`, [undefined, null, 'no', true]);
			refuses(booked, at, [undefined, null, 7]);
		}
		// A tier in any other state has no projection.
		const projection = { rate: 1.5, onPace: true };
		refuses(met, 'pace.tiers.0.projection', [projection, { rate: 2.2, onPace: true }, undefined]);
		refuses(met, 'pace.tiers.1.projection', [projection]);
		refuses(noPqp, 'pace.tiers.0.projection', [projection, { rate: 0, onPace: false }]);
	});

	it('refuses a bar that is not over the threshold the tier is measured over', () => {
		for (const report of [met, booked, dated, noPqp]) {
			for (const [index, { bar }] of (report.pace?.tiers ?? []).entries()) {
				if (bar === null) throw new Error('The tier has no bar.');
				const at = `pace.tiers.${index}.bar`;
				refuses(report, at, [undefined, null, 7, []]);
				const threshold = bar.thresholdTenths / 10;
				refuses(report, `${at}.threshold`, [...NOT_NUMBERS, null, 0, threshold - 1, threshold * 2]);
				const safe = bar.safeTenths / 10;
				refuses(report, `${at}.safe`, [...NOT_NUMBERS, null, threshold, safe - 0.1, safe + 1]);
				const share = bar.flownOrBookedPercent;
				refuses(report, `${at}.flownOrBookedPercent`, [...NOT_NUMBERS, null, share + 1, share - 1]);
				refuses(report, `${at}.flownOrBookedPercent`, [share + 0.5]);
				const projected = bar.projectedPercent;
				refuses(report, `${at}.projectedPercent`, NOT_NUMBERS);
				refuses(
					report,
					`${at}.projectedPercent`,
					projected === null ? [0, share] : [null, projected - 1, projected + 1, projected + 0.5]
				);
			}
		}
	});

	it('reads the bar of a tier met by both paths over the lower threshold, and no other', () => {
		const flights = Array.from({ length: 10 }, (_, index) => ({
			departureDate: `2099-01-${10 + index}`,
			pqp: 720,
			pqf: true
		}));
		const both = costed(
			yearReport(2099, flights, [], thresholdsOf(2099), '2099-03-03'),
			unpriced(flights)
		);
		// 7,200 PQP is 150% of the combined path's 4,800, and 120% of the 6,000 alone.
		expect(both.pace?.tiers[0]).toMatchObject({
			state: 'met',
			marginPercent: 50,
			bar: { thresholdTenths: 48_000, safeTenths: 57_600, flownOrBookedPercent: 150 }
		});
		expect(yearReportFromJson(wire(yearReportJson(both)))).toEqual(both);
		refuses(both, 'pace.tiers.0.bar.threshold', [6000]);
		refuses(both, 'pace.tiers.0.marginPercent', [20]);
	});

	it('gives a met tier’s date and every state’s margin back as the pace has them', () => {
		const tiers = yearReportFromJson(wire(yearReportJson(met))).pace?.tiers;
		expect(tiers?.map((tier) => [tier.state, tier.metDate, tier.marginPercent])).toEqual([
			['met', '2100-04-05', 120],
			['pqpReached', null, 70]
		]);
		// 1,996.3 PQP, and 303 of 365 days of the 2,000 flown, is 3,656.3 of Gold's 12,000.
		const behind = yearReportFromJson(wire(yearReportJson(dated))).pace?.tiers[1];
		expect(behind).toMatchObject({ state: 'projected', metDate: null, marginPercent: -70 });
		const empty = yearReportFromJson(wire(yearReportJson(noPqp))).pace?.tiers[0];
		expect(empty).toMatchObject({ state: 'noPqp', metDate: null, marginPercent: null });
	});

	it('reads the margin of a tier short only of flights from the estimate, and no other', () => {
		// 13,234.5 PQP is 110% of Gold's 12,000, and what the year is estimated to reach is 170%.
		expect(met.pace?.tiers[1]).toMatchObject({
			state: 'pqpReached',
			bar: { flownOrBookedPercent: 110, projectedPercent: 170 }
		});
		refuses(met, 'pace.tiers.1.marginPercent', [10]);
		// The margin of a met tier is from what is flown or booked, and not from the estimate.
		const projected = met.pace?.tiers[0].bar?.projectedPercent ?? NaN;
		refuses(met, 'pace.tiers.0.marginPercent', [projected - 100]);

		// With nothing to project, it is from what is flown or booked.
		const last = [{ departureDate: '2100-12-31', pqp: 13_000, pqf: false }];
		const reached = costed(
			yearReport(2100, last, [], thresholdsOf(2100), '2100-06-15'),
			unpriced(last)
		);
		expect(reached.pace?.tiers[1]).toMatchObject({
			state: 'pqpReached',
			marginPercent: 8,
			bar: { flownOrBookedPercent: 108, projectedPercent: null }
		});
		expect(yearReportFromJson(wire(yearReportJson(reached)))).toEqual(reached);
		refuses(reached, 'pace.tiers.1.marginPercent', [null, 0, 7, 9]);
	});

	it('refuses a met tier’s date that is not a real one, and any date of another tier', () => {
		refuses(met, 'pace.tiers.0.metDate', [
			undefined,
			null,
			20990914,
			'2100-4-5',
			'2100-02-29',
			'2100-04-05T00:00:00Z'
		]);
		refuses(met, 'pace.tiers.1.metDate', [undefined, '2100-04-05']);
		refuses(dated, 'pace.tiers.0.metDate', [undefined, '2099-01-20']);
		refuses(noPqp, 'pace.tiers.0.metDate', [undefined, '2097-01-20']);
	});

	it('refuses a margin that is not the tier’s share less 100', () => {
		for (const report of [met, booked, dated]) {
			for (const [index, tier] of (report.pace?.tiers ?? []).entries()) {
				const margin = tier.marginPercent ?? NaN;
				refuses(report, `pace.tiers.${index}.marginPercent`, [
					...NOT_NUMBERS,
					null,
					margin - 1,
					margin + 1,
					margin + 0.5,
					margin + 100,
					-margin
				]);
			}
		}
		refuses(noPqp, 'pace.tiers.0.marginPercent', [...NOT_NUMBERS, 0, -100]);
	});

	it('refuses a pace that lacks one of the year’s tiers or has one twice, and reads any order', () => {
		const tiers = (wire(yearReportJson(met)) as { pace: { tiers: unknown[] } }).pace.tiers;
		refuses(met, 'pace.tiers', [undefined, {}, [], [tiers[0]], [tiers[1]]]);
		refuses(met, 'pace.tiers', [
			[tiers[0], tiers[0]],
			[...tiers, tiers[0]]
		]);
		refuses(met, 'pace.tiers.0.tier', [undefined, 'platinum']);
		const turned = yearReportFromJson(tampered(met, 'pace.tiers', [...tiers].reverse()));
		expect(turned.pace?.tiers).toEqual([...(met.pace?.tiers ?? [])].reverse());
		// A tier that the year's standing lacks.
		const standing = (wire(yearReportJson(met)) as { tiers: unknown[] }).tiers;
		refuses(met, 'tiers', [[standing[0]]], 'pace.tiers.1.tier');
	});

	it('reads no bar, no margin and no rate over a threshold of zero, in every state', () => {
		const zero = validateQualificationYears({
			years: [
				{
					activityYear: 2099,
					statusYear: 2100,
					source: 'https://example.com/fictional-thresholds',
					checked: '2099-01-01',
					tiers: {
						silver: { pqp: 0, unitedFlights: 1 },
						gold: { pqp: 1, combined: { pqp: 0, pqf: 0 }, unitedFlights: 0 }
					}
				}
			]
		});
		if (!zero.ok) throw new Error(zero.errors.join('\n'));
		const row = (date: string, pqpTenths: number, annualRecurring: boolean) => ({
			date,
			description: 'Fictional activity',
			pqpTenths,
			pqf: 0,
			annualRecurring
		});
		const report = (rows: ReturnType<typeof row>[], flown = false) => {
			const flights = flown ? [{ departureDate: '2099-01-05', pqp: 0, pqf: true }] : [];
			return costed(
				yearReport(2099, flights, rows, zero.years[0], '2099-03-03'),
				unpriced(flights)
			);
		};
		const below = row('2099-01-02', -10, true);
		const reports = [
			report([], true),
			report([]),
			report([below]),
			report([below, row('2098-06-01', 3650, false)])
		];
		expect(reports.map((each) => each.pace?.tiers.map((tier) => tier.state))).toEqual([
			['met', 'met'],
			['pqpReached', 'met'],
			['noPqp', 'noPqp'],
			['projected', 'projected']
		]);
		for (const each of reports) {
			expect(each.pace?.tiers[0]).toMatchObject({ bar: null, marginPercent: null });
			expect(yearReportFromJson(wire(yearReportJson(each)))).toEqual(each);
			const bar = { threshold: 0, safe: 0, flownOrBookedPercent: 0, projectedPercent: null };
			refuses(each, 'pace.tiers.0.bar', [bar]);
			refuses(each, 'pace.tiers.0.marginPercent', [0]);
		}
		refuses(reports[3], 'pace.tiers.0.projection.rate', [0, 1.2]);
		refuses(reports[3], 'pace.tiers.0.projection.onPace', [false]);
	});

	describe('what is still to book', () => {
		/** Silver's and Gold's lists of trips in the JSON of a year, to change. */
		const cabinsOf = (report: YearReport) =>
			(yearReportJson(report).pace?.tiers ?? []).map((tier) => tier.toBook?.cabins ?? []);
		const tier = (index: number) => `pace.tiers.${index}.toBook`;
		/**
		 * 2099 on March 3 with 5,999 PQP flown, which puts Silver on pace, and so much from the year before
		 * in flights and in activity. Of each, 303 of 365 days are projected.
		 */
		const staying = (flights: number, activity: number) =>
			costed(
				yearReport(
					2099,
					[
						{ departureDate: '2098-12-01', pqp: flights, pqf: false },
						{ departureDate: '2099-01-20', pqp: 5999, pqf: false }
					],
					[
						{
							date: '2098-12-01',
							description: 'Fictional activity',
							pqpTenths: activity * 10,
							pqf: 0,
							annualRecurring: false
						}
					],
					thresholdsOf(2099),
					'2099-03-03',
					[{ cabin: 'first', typicalPqp: 710 }]
				),
				// The flight of 2099, priced in First.
				[costFlight(5999, 'first', 450_000)]
			);
		/** Whether each tier is on pace, and its PQP to book. */
		const verdicts = (report: YearReport) =>
			report.pace?.tiers.map(({ projection, toBook }) => [
				projection?.onPace,
				toBook?.pqpTenths ?? null
			]);

		it('is in some of the fictional years and null in others', () => {
			const given = (report: YearReport) =>
				yearReportFromJson(wire(yearReportJson(report))).pace?.tiers.map(
					({ toBook }) => toBook?.pqpTenths ?? null
				);
			// 4,012.5 PQP and 10 of activity: 7,200 and 14,400 less both.
			expect(booked.pace?.estimate.activity?.pqpTenths).toBe(100);
			expect(given(booked)).toEqual([31_780, 103_780]);
			expect(given(noPqp)).toEqual([72_000, 144_000]);
			expect([given(met), given(dated)]).toEqual([
				[null, null],
				[null, null]
			]);
		});

		it('is refused with a PQP that is not the gap to Safe, rounded up', () => {
			for (const [report, pqp] of [
				[booked, [3178, 10_378]],
				[noPqp, [7200, 14_400]]
			] as const) {
				for (const index of [0, 1]) {
					refuses(report, `${tier(index)}.pqp`, [...NOT_NUMBERS, null, 0]);
					refuses(report, `${tier(index)}.pqp`, [pqp[index] - 1, pqp[index] + 1, pqp[index] - 0.5]);
				}
			}
		});

		it('is refused with a number of trips that the gap and the typical PQP do not make', () => {
			for (const report of [booked, noPqp]) {
				for (const [index, cabins] of cabinsOf(report).entries()) {
					expect(cabins).toHaveLength(4);
					for (const [at, { trips, typicalPqp }] of cabins.entries()) {
						const path = `${tier(index)}.cabins.${at}`;
						refuses(report, `${path}.trips`, [...NOT_NUMBERS, null, 0, trips - 1, trips + 1]);
						refuses(report, `${path}.trips`, [trips - 0.5]);
						refuses(report, `${path}.typicalPqp`, [...NOT_NUMBERS, null, 0, -300, 300.5]);
						// Another typical PQP that takes another number of trips.
						refuses(report, `${path}.typicalPqp`, [typicalPqp * 10], `${path}.trips`);
					}
				}
			}
		});

		it('is refused with economy, with a cabin twice or out of order, and with no cabin', () => {
			const [cabins] = cabinsOf(booked);
			const [premium, plus, first, business] = cabins;
			expect(cabins.map(({ cabin }) => cabin)).toEqual([
				'premium_economy',
				'premium_plus',
				'first',
				'business'
			]);
			const at = `${tier(0)}.cabins`;
			refuses(booked, at, [undefined, null, {}, 'first', []]);
			refuses(booked, at, [
				[first, premium, plus, business],
				[premium, plus, business, first],
				[plus, premium, first, business],
				[premium, first, plus, business],
				[premium, premium],
				[premium, plus, plus, first, business],
				[premium, plus, first, first, business]
			]);
			refuses(booked, `${at}.0`, [null, 7, []]);
			refuses(booked, `${at}.0.cabin`, [undefined, null, 'economy', 'Polaris', 2]);
			refuses(booked, `${at}.1.cabin`, ['Premium Plus', 'premium plus', 'PREMIUM_PLUS']);
			refuses(booked, tier(0), [undefined, 7, 'none', []]);
		});

		it('is refused for a tier with nothing to book', () => {
			const toBook = { pqp: 1, cabins: [{ cabin: 'first', trips: 1, typicalPqp: 710 }] };
			refuses(met, tier(0), [toBook, undefined]);
			refuses(met, tier(1), [toBook, undefined]);
			// 5,999 PQP and 1,660 of activity cover Silver's 7,200, and Gold has 6,741 to book. A Silver with
			// nothing to book has no trips that could differ from Gold's, so the year is not refused.
			const covered = staying(0, 2000);
			expect(verdicts(covered)).toEqual([
				[true, null],
				[false, 67_410]
			]);
			expect(yearReportFromJson(wire(yearReportJson(covered)))).toEqual(covered);
			refuses(covered, tier(0), [toBook, undefined]);
			const { pace } = yearReportJson(covered);
			refuses(covered, tier(0), [pace?.tiers[1].toBook], tier(0));
		});

		it('is read for a tier on pace as for any other, and its trips MUST be the other tier’s', () => {
			const [withGoldShort, withGoldOnPace] = [staying(0, 0), staying(4200, 0)];
			expect(verdicts(withGoldShort)).toEqual([
				[true, 12_010],
				[false, 84_010]
			]);
			expect(verdicts(withGoldOnPace)).toEqual([
				[true, 12_010],
				[true, 84_010]
			]);
			for (const report of [withGoldShort, withGoldOnPace]) {
				expect(yearReportFromJson(wire(yearReportJson(report)))).toEqual(report);
				refuses(report, `${tier(0)}.pqp`, [1200, 1200.1, 1202, 0, null]);
				refuses(report, `${tier(0)}.cabins.0.trips`, [1, 3]);
				refuses(report, tier(0), [undefined]);
				// With no trips for Silver alone, or with others that fit Silver, the tiers do not agree.
				refuses(report, tier(0), [null], 'pace.tiers');
				refuses(report, `${tier(0)}.cabins.0.typicalPqp`, [711], 'pace.tiers');
			}
		});

		it('may be null in every tier, for want of a past trip, and in no tier alone', () => {
			refuses(booked, tier(0), [null], 'pace.tiers');
			refuses(booked, tier(1), [null], 'pace.tiers');
			const json = tampered(booked, tier(0), null) as { pace: { tiers: { toBook: unknown }[] } };
			json.pace.tiers[1].toBook = null;
			const read = yearReportFromJson(json).pace?.tiers.map(({ toBook }) => toBook);
			expect(read).toEqual([null, null]);
		});

		it('is refused when the tiers do not have the same typical trips', () => {
			const [cabins] = cabinsOf(booked);
			// Each is a list that fits Silver on its own.
			refuses(booked, `${tier(0)}.cabins`, [cabins.slice(1), cabins.slice(0, 2)], 'pace.tiers');
			const { trips, typicalPqp } = cabins[2];
			expect(Math.ceil(31_780 / ((typicalPqp + 1) * 10))).toBe(trips);
			refuses(booked, `${tier(0)}.cabins.2.typicalPqp`, [typicalPqp + 1], 'pace.tiers');
		});
	});

	describe('the chances, the range and the what-ifs', () => {
		/** The JSON of a simulated year's pace, to read figures from. */
		const paceOf = (report: YearReport) => {
			const { pace } = yearReportJson(report);
			if (pace === null) throw new Error(`${report.year} has no pace.`);
			return pace;
		};

		it('are read back as the server gives them, in every simulated year', () => {
			for (const report of simulatedReports) {
				expect(yearReportFromJson(wire(yearReportJson(report)))).toEqual(report);
			}
		});

		// What the tests below rest on: what each simulated year gives.
		it('have a simulated year with chances, one with a range alone and one with no chance', () => {
			const chanceIn = (report: YearReport) =>
				report.pace?.tiers.map(({ chancePercent }) => chancePercent);
			const silver = chances.pace?.tiers[0].chancePercent ?? NaN;
			expect(silver).toBeGreaterThan(0);
			expect(silver).toBeLessThan(100);
			expect(chanceIn(chances)?.[1]).toBe(0);
			const range = paceOf(chances).range;
			expect(range?.low).toBeLessThan(range?.high ?? NaN);
			expect(paceOf(chances).whatIfs?.map(({ cabin }) => cabin)).toEqual([
				'premium_economy',
				'first',
				'business'
			]);
			expect(paceOf(chances).whatIfs?.[2].tiers[0].chancePercent).toBeGreaterThan(silver);
			// December 31 has nothing to project, so it has its range, the current total, alone.
			expect(chanceIn(lastDay)).toEqual([null, null]);
			expect(paceOf(lastDay)).toMatchObject({ range: { low: 1600, high: 1600 }, whatIfs: null });
			// A tier met and one with its PQP reached have no chance, and so none in a what-if.
			expect(chanceIn(metChances)).toEqual([null, null]);
			expect(paceOf(metChances).whatIfs?.flatMap(({ tiers }) => tiers)).toEqual(
				Array.from({ length: 8 }, (_, index) => ({
					tier: index % 2 ? 'gold' : 'silver',
					chancePercent: null
				}))
			);
			// A year with no history, which the fixtures above are, has none of the three.
			for (const report of allReports) {
				const pace = report.pace && paceOf(report);
				if (pace === null) continue;
				expect(pace.tiers.map(({ chancePercent }) => chancePercent)).toEqual([null, null]);
				expect([pace.range, pace.whatIfs]).toEqual([null, null]);
			}
		});

		it('are refused with a range that is not two whole 100s of PQP, the low end first', () => {
			const { low, high } = paceOf(chances).range ?? { low: NaN, high: NaN };
			refuses(chances, 'pace.range', [undefined, 7, 'none', [], { low }]);
			refuses(chances, 'pace.range.low', [...NOT_NUMBERS, null, low + 0.1, low + 50]);
			refuses(chances, 'pace.range.high', [...NOT_NUMBERS, null, high - 0.1, high + 1]);
			// The high end is refused where the low end is above it, whichever of the two is changed.
			refuses(chances, 'pace.range.high', [low - 100]);
			refuses(chances, 'pace.range.low', [high + 100], 'pace.range.high');
			// A range MAY be read where its ends are the same and below zero.
			for (const value of [low, -100]) {
				const json = tampered(chances, 'pace.range', { low: value, high: value });
				expect(yearReportFromJson(json).pace?.range).toEqual({
					lowTenths: value * 10,
					highTenths: value * 10
				});
			}
		});

		it('are refused with a chance that is not a whole percent from 0 to 100', () => {
			for (const index of [0, 1]) {
				const at = `pace.tiers.${index}.chancePercent`;
				refuses(chances, at, [...NOT_NUMBERS, null, -1, 101, 50.5, '50']);
				expect(yearReportFromJson(tampered(chances, at, 0)).pace?.tiers[index]).toMatchObject({
					chancePercent: 0
				});
			}
			// 100 is read too, with every what-if's chance at 100, which is no lower.
			const json = tampered(chances, 'pace.tiers.0.chancePercent', 100) as {
				pace: { whatIfs: { tiers: { chancePercent: number }[] }[] };
			};
			for (const whatIf of json.pace.whatIfs) whatIf.tiers[0].chancePercent = 100;
			expect(yearReportFromJson(json).pace?.tiers[0].chancePercent).toBe(100);
			// A tier's own chance above a what-if's is refused at the what-if.
			refuses(chances, 'pace.tiers.0.chancePercent', [100], 'pace.whatIfs.0.tiers.0.chancePercent');
		});

		it('are refused with a chance for a tier met or with its PQP reached', () => {
			refuses(metChances, 'pace.tiers.0.chancePercent', [0, 50, 100, undefined]);
			refuses(metChances, 'pace.tiers.1.chancePercent', [0, 50, 100, undefined]);
			refuses(metChances, 'pace.whatIfs.0.tiers.0.chancePercent', [0, 100, undefined]);
		});

		it('are refused with a chance or what-ifs in a year with nothing to project or no history', () => {
			// December 31.
			refuses(lastDay, 'pace.tiers.0.chancePercent', [0, 100]);
			refuses(lastDay, 'pace.whatIfs', [[], paceOf(chances).whatIfs]);
			// No history, which is no range.
			refuses(booked, 'pace.tiers.0.chancePercent', [0, 31]);
			refuses(booked, 'pace.whatIfs', [[]]);
			refuses(chances, 'pace.range', [null], 'pace.tiers.0.chancePercent');
			// A range with nothing to project is read, and does not give the year a chance.
			const json = tampered(noPqp, 'pace.range', { low: 0, high: 0 });
			expect(yearReportFromJson(json).pace).toMatchObject({
				range: { lowTenths: 0, highTenths: 0 },
				whatIfs: null
			});
		});

		it('are refused with what-ifs that are not one per cabin of the trips, in order', () => {
			const whatIfs = paceOf(chances).whatIfs ?? [];
			const [premium, first, business] = whatIfs;
			refuses(chances, 'pace.whatIfs', [undefined, null, 7, {}]);
			refuses(chances, 'pace.whatIfs', [
				[first, premium, business],
				[premium, business, first],
				[premium, premium, first, business]
			]);
			// The cabins MUST be those of the typical trips, which the tiers' lists show.
			refuses(chances, 'pace.whatIfs', [[], [premium, first], [first, business]]);
			refuses(chances, 'pace.whatIfs.0', [null, 7, []]);
			refuses(chances, 'pace.whatIfs.0.cabin', [undefined, null, 'economy', 'Polaris', 2]);
			refuses(chances, 'pace.whatIfs.1.cabin', ['premium_plus'], 'pace.whatIfs');
		});

		it('are refused with a what-if whose tiers are not the pace’s, with their chances', () => {
			const [silver, gold] = paceOf(chances).whatIfs?.[0].tiers ?? [];
			const at = 'pace.whatIfs.0.tiers';
			refuses(chances, at, [
				undefined,
				null,
				{},
				[],
				[silver],
				[gold, silver],
				[silver, gold, gold]
			]);
			refuses(chances, `${at}.0`, [null, 7, []]);
			refuses(chances, `${at}.0.tier`, [undefined, null, 'gold', 'platinum']);
			const own = chances.pace?.tiers[0].chancePercent ?? NaN;
			refuses(chances, `${at}.0.chancePercent`, [...NOT_NUMBERS, null, own - 1, -1, 101, 60.5]);
			refuses(chances, `${at}.1.chancePercent`, [null, -1, 101]);
			// A what-if's chance MAY be the tier's own, or 100.
			for (const value of [own, 100]) {
				const json = tampered(chances, `${at}.0.chancePercent`, value);
				expect(yearReportFromJson(json).pace?.whatIfs?.[0].tiers[0].chancePercent).toBe(value);
			}
		});

		it('are ignored as any field it does not know is, as the reader of an older tab ignores them', () => {
			// The reader of a tab on 2026-12-19 knows none of the three, and reads what it knows as this
			// one does. Any field unknown to this reader, at any depth, is ignored the same way.
			type Loose = Record<string, unknown>;
			const json = wire(yearReportJson(chances)) as Loose & {
				pace: Loose & {
					range: Loose;
					tiers: Loose[];
					whatIfs: (Loose & { tiers: Loose[] })[];
				};
			};
			json.unknown = 1;
			json.pace.unknown = [];
			json.pace.range.unknown = 'x';
			json.pace.tiers[0].unknown = null;
			json.pace.whatIfs[0].unknown = {};
			json.pace.whatIfs[0].tiers[0].unknown = 2;
			expect(yearReportFromJson(json)).toEqual(chances);
		});
	});

	describe('the flight costs (card #183)', () => {
		const costs = 'flightCosts';
		/** Each cabin of a tier's trips to book, with what its trips cost. */
		const costsOf = (report: YearReport) =>
			report.pace?.tiers.map(({ toBook }) =>
				toBook?.cabins.map(({ cabin, trips, cost }) => [cabin, trips, cost])
			);

		it('are read back as the server gives them, in every fictional year', () => {
			for (const report of [...allReports, ...simulatedReports]) {
				const read = yearReportFromJson(wire(yearReportJson(report)));
				expect(read.flightCosts, String(report.year)).not.toBeNull();
				expect(read).toEqual(report);
			}
		});

		it('give the year’s flights, flown and booked, as all flights and by cabin', () => {
			// 1,000 PQP for $640.00 over 2,500 miles in First, booked, and an estimate of 3,000 in Polaris
			// over 6,000 miles: 1.5625 PQP a dollar, and $3,640.00 over 8,500 miles, 42.8 cents a mile.
			expect(yearReportFromJson(wire(yearReportJson(booked))).flightCosts).toEqual({
				all: {
					pqpPerDollarHundredths: 156,
					centsPerMile: 43,
					pqpPerFlight: 2000,
					flights: 2,
					priced: 1,
					estimated: 1
				},
				cabins: [
					{
						cabin: 'first',
						pqpPerDollarHundredths: 156,
						centsPerMile: 26,
						pqpPerFlight: 1000,
						flights: 1,
						priced: 1,
						estimated: 0
					},
					{
						cabin: 'business',
						pqpPerDollarHundredths: null,
						centsPerMile: 50,
						pqpPerFlight: 3000,
						flights: 1,
						priced: 0,
						estimated: 1
					}
				]
			});
			expect(booked.totals.flights.flights).toBe(2);
		});

		it('give null for every figure with nothing behind it, in a year with no priced flight', () => {
			const row = { pqpPerDollarHundredths: null, centsPerMile: null, priced: 0, estimated: 0 };
			expect(yearReportFromJson(wire(yearReportJson(dated))).flightCosts).toEqual({
				all: { ...row, pqpPerFlight: 2000, flights: 1 },
				cabins: []
			});
			expect(yearReportFromJson(wire(yearReportJson(noPqp))).flightCosts).toEqual({
				all: { ...row, pqpPerFlight: null, flights: 0 },
				cabins: []
			});
		});

		it('give each cabin of the trips to book its cost, and null for a cabin with no price', () => {
			// Silver has 3,177.5 PQP to book: Economy Plus 11 trips of 300 PQP at 650 PQP for $560.00 is
			// $2,842, First 5 of 710 at estimates alone is $3,550, and Polaris 3 of 1,450 at 2,800 PQP for
			// $2,190.00 is $3,402, each rounded up to the next $10. Premium Plus has no flight.
			expect(costsOf(yearReportFromJson(wire(yearReportJson(booked))))).toEqual([
				[
					['premium_economy', 11, 2850],
					['premium_plus', 7, null],
					['first', 5, 3550],
					['business', 3, 3410]
				],
				[
					['premium_economy', 35, 9050],
					['premium_plus', 20, null],
					['first', 15, 10_650],
					['business', 8, 9080]
				]
			]);
		});

		it('are refused when lacking, or when not an object with a row of all flights and a list', () => {
			refuses(booked, costs, [undefined, null, 7, [], {}]);
			refuses(booked, `${costs}.all`, [undefined, null, 'all']);
			refuses(booked, `${costs}.cabins`, [undefined, null, {}]);
			refuses(booked, `${costs}.cabins.0`, [null, 7]);
		});

		it('are refused with a figure that is not a whole number of zero or more, or null', () => {
			for (const figure of ['pqpPerDollarHundredths', 'pqpPerFlight', 'centsPerMile']) {
				refuses(booked, `${costs}.all.${figure}`, [-1, 1.5, ...NOT_NUMBERS]);
				refuses(booked, `${costs}.cabins.0.${figure}`, [-1, 1.5, ...NOT_NUMBERS]);
			}
			// A price and miles above zero cost at least a cent a mile.
			refuses(booked, `${costs}.all.centsPerMile`, [0]);
			for (const count of ['flights', 'priced', 'estimated']) {
				refuses(booked, `${costs}.all.${count}`, [-1, 1.5, null, ...NOT_NUMBERS]);
			}
		});

		it('are refused with a figure that is null with something behind it, or given with nothing', () => {
			refuses(booked, `${costs}.all.pqpPerDollarHundredths`, [null]);
			refuses(booked, `${costs}.cabins.1.pqpPerDollarHundredths`, [100]);
			refuses(dated, `${costs}.all.pqpPerDollarHundredths`, [100]);
			refuses(dated, `${costs}.all.centsPerMile`, [5]);
			refuses(noPqp, `${costs}.all.pqpPerFlight`, [0]);
			refuses(booked, `${costs}.cabins.0.pqpPerFlight`, [null]);
			// More flights with a price than flights.
			refuses(booked, `${costs}.all.priced`, [2], `${costs}.all.flights`);
		});

		it('are refused when they do not cover the year’s flights, at their PQP per flight', () => {
			refuses(booked, `${costs}.all.flights`, [3]);
			refuses(dated, `${costs}.all.flights`, [2]);
			// 4,000 PQP over two flights is 2,000.
			refuses(booked, `${costs}.all.pqpPerFlight`, [1999, 2001]);
		});

		it('are refused with a cabin that is economy, out of order, twice or with no price', () => {
			const at = `${costs}.cabins`;
			refuses(booked, `${at}.0.cabin`, [undefined, null, 'economy', 'First']);
			const [first, business] = yearReportJson(booked).flightCosts?.cabins ?? [];
			refuses(booked, at, [
				[business, first],
				[first, first]
			]);
			const none = { ...business, centsPerMile: null, estimated: 0 };
			refuses(booked, `${at}.1`, [none]);
		});

		it('are refused with cabins that cover more flights than all of them', () => {
			// Economy Plus has two of `met`'s four flights, and Premium Plus one.
			refuses(met, `${costs}.cabins.0.flights`, [4], `${costs}.cabins`);
			refuses(met, `${costs}.cabins.0.priced`, [3], `${costs}.cabins.0.flights`);
			refuses(met, `${costs}.cabins.1.estimated`, [2], `${costs}.cabins.1.flights`);
		});

		it('are refused with a cost of trips that is not whole dollars, a $10 above zero, or null', () => {
			const at = 'pace.tiers.0.toBook.cabins.0.cost';
			refuses(booked, at, [0, -10, 2855, 2850.5, ...NOT_NUMBERS]);
		});

		it('are refused with costs of a cabin that one price per trip does not make in both tiers', () => {
			const cost = (tier: number, cabin: number) =>
				`pace.tiers.${tier}.toBook.cabins.${cabin}.cost`;
			// Premium Plus costs nothing known in either tier, and so MUST NOT in one alone.
			refuses(booked, cost(0, 1), [1000], 'pace.tiers');
			refuses(booked, cost(0, 0), [null], 'pace.tiers');
			// First's 5 trips cost $3,550 and its 15 $10,650. Fewer trips cannot cost more, three times
			// the trips cannot cost more than three times as much, and $3,560 would make 15 trips cost
			// at least $10,660.
			refuses(booked, cost(0, 2), [10_660, 3540, 3560, 30], 'pace.tiers');
			refuses(booked, cost(1, 2), [3540, 10_700], 'pace.tiers');
		});
	});

	it('reads the day from the JSON’s asOf, never from the clock', () => {
		expect(yearReportFromJson(wire(yearReportJson(booked))).asOf).toBe('2098-03-03');
		expect(yearReportFromJson(wire(yearReportJson(dated))).asOf).toBe('2099-03-03');
	});

	it('reads the PQP of a pace as tenths, as the pace’s own functions and the bar expect them', () => {
		const json = yearReportJson(booked).pace;
		const pace = yearReportFromJson(wire(yearReportJson(booked))).pace;
		expect([json?.estimate.current, pace?.estimate.currentTenths]).toEqual([4012.5, 40_125]);
		expect([json?.tiers[1].bar?.safe, pace?.tiers[1].bar?.safeTenths]).toEqual([14_400, 144_000]);
	});

	it('throws a TypeError for JSON that is not a year of the API', () => {
		const good = wire(yearReportJson(met)) as Record<string, unknown>;
		expect(() => yearReportFromJson(null)).toThrow(TypeError);
		expect(() => yearReportFromJson([])).toThrow(TypeError);
		expect(() => yearReportFromJson({ ...good, activityYear: '2100' })).toThrow(TypeError);
		expect(() => yearReportFromJson({ ...good, asOf: 5 })).toThrow(TypeError);
		expect(() => yearReportFromJson({ ...good, totals: null })).toThrow(TypeError);
		expect(() => yearReportFromJson({ ...good, tiers: {} })).toThrow(TypeError);
		expect(() => yearReportFromJson({ ...good, pace: 'none' })).toThrow(TypeError);
		const withoutPace = { ...good };
		delete withoutPace.pace;
		expect(() => yearReportFromJson(withoutPace)).toThrow(TypeError);
		const badTier = { ...good, tiers: [{ ...(good.tiers as object[])[0], tier: 'platinum' }] };
		expect(() => yearReportFromJson(badTier)).toThrow(/tiers\[0\]\.tier/);
	});
});

describe('parseYearReports', () => {
	it('keeps the order of the list, which the API gives newest year first', () => {
		const newestFirst = [...allReports].reverse();
		const parsed = parseYearReports(wire(newestFirst.map(yearReportJson)));
		expect(parsed).toEqual(newestFirst);
		expect(parsed.map((report) => report.year)).toEqual([2101, 2100, 2099, 2098, 2097, 2095]);
	});

	it('gives an empty list for an empty list', () => {
		expect(parseYearReports([])).toEqual([]);
	});

	it('throws a TypeError naming the year that is wrong, or for a body that is not a list', () => {
		expect(() => parseYearReports({})).toThrow(TypeError);
		expect(() => parseYearReports([wire(yearReportJson(met)), 7])).toThrow(/years\[1\]/);
	});
});
