import { describe, expect, it } from 'vitest';
import { yearPace } from './pace.ts';
import { pqpFromTenths } from './pqp-activity-rules.ts';
import { validateQualificationYears } from './qualification-years.ts';
import { parseYearReports, yearReportFromJson } from './years-reads.ts';
import { yearReportJson } from './server/years.ts';
import { yearReport } from './year-standing.ts';
import { allReports, booked, dated, met, none, noPqp, over } from './years-reads.fixtures.ts';

// The server's JSON of a report, as the API sends it and the browser parses it.
function wire(value: unknown): unknown {
	return JSON.parse(JSON.stringify(value));
}

describe('yearReportFromJson', () => {
	it.each([
		['a year with a pace dated by a booked flight', booked],
		['a year with a pace dated today and activity that takes PQP away', dated],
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
		// 2099-01-04 is day 4 of 365, so a tenth of a PQP moves Gold's rate by less than a hundredth
		// and every hundredth can be reached.
		const asOf = '2099-01-04';
		for (let rate = 0; rate <= 1000; rate += 1) {
			const pqpTenths = Math.max(1, Math.ceil((rate * 120000 * 4) / (100 * 365)));
			const totals = { ...dated.totals, all: { ...dated.totals.all, pqpTenths } };
			const report = { ...dated, asOf, totals };
			const sent = { ...report, pace: yearPace(report, null, []) };
			expect(sent.pace?.tiers[1].projection?.rateHundredths).toBe(rate);

			const json = yearReportJson(sent);
			expect(JSON.stringify(json.pace?.tiers[1].projection?.rate)).toMatch(/^\d+(\.\d{1,2})?$/);
			expect(yearReportFromJson(wire(json)).pace).toEqual(sent.pace);
		}
	});

	it.each([
		['missing', undefined],
		['null', null],
		['text', '1.10'],
		['negative', -0.01],
		['not a number', NaN],
		['infinite', Infinity],
		['too large to be exact', 1e300],
		['given with three decimal places', 1.105],
		['a sum that is not exact', 0.1 + 0.2]
	])('throws a TypeError that names the rate when it is %s', (_name, rate) => {
		const json = yearReportJson(booked);
		const projection = json.pace?.tiers[1].projection as Record<string, unknown>;
		projection.rate = rate;
		if (rate === undefined) delete projection.rate;
		expect(() => yearReportFromJson(json)).toThrow(TypeError);
		expect(() => yearReportFromJson(json)).toThrow(/pace\.tiers\[1\]\.projection\.rate/);
	});

	/** The JSON of a year whose Silver is met and Gold projected, with one of Silver's or Gold's fields set. */
	function withField(report: typeof met, index: number, name: string, value: unknown): unknown {
		const json = yearReportJson(report);
		const tier = json.pace?.tiers[index] as Record<string, unknown>;
		if (value === undefined) delete tier[name];
		else tier[name] = value;
		return json;
	}

	it('gives a met tier’s date and every state’s margin back as the pace has them', () => {
		const tiers = yearReportFromJson(wire(yearReportJson(met))).pace?.tiers;
		expect(tiers?.map((tier) => [tier.state, tier.metDate, tier.marginPercent])).toEqual([
			['met', '2100-04-05', 120],
			['pqpReached', null, 10]
		]);
		const behind = yearReportFromJson(wire(yearReportJson(dated))).pace?.tiers[1];
		expect(behind).toMatchObject({ state: 'projected', metDate: null, marginPercent: -3 });
		const empty = yearReportFromJson(wire(yearReportJson(noPqp))).pace?.tiers[0];
		expect(empty).toMatchObject({ state: 'noPqp', metDate: null, marginPercent: null });
	});

	it.each([
		['missing', undefined],
		['null', null],
		['a number', 20990914],
		['not written as YYYY-MM-DD', '2100-4-5'],
		['a day that does not exist', '2100-02-29'],
		['a date with a time', '2100-04-05T00:00:00Z']
	])('throws a TypeError that names the date of a met tier when it is %s', (_name, value) => {
		const json = withField(met, 0, 'metDate', value);
		expect(() => yearReportFromJson(json)).toThrow(TypeError);
		expect(() => yearReportFromJson(json)).toThrow(/pace\.tiers\[0\]\.metDate/);
	});

	it.each([
		['missing', undefined],
		['a date', '2100-04-05']
	])('throws a TypeError when the date of a tier that is not met is %s', (_name, value) => {
		for (const [report, index] of [
			[met, 1],
			[dated, 0],
			[noPqp, 0]
		] as const) {
			const json = withField(report, index, 'metDate', value);
			expect(() => yearReportFromJson(json)).toThrow(TypeError);
			expect(() => yearReportFromJson(json)).toThrow(/metDate/);
		}
	});

	it.each([
		['missing', undefined],
		['text', '25'],
		['not whole', 12.5],
		['not a number', NaN],
		['infinite', Infinity]
	])('throws a TypeError that names the margin of any state when it is %s', (_name, value) => {
		for (const [report, index] of [
			[met, 0],
			[met, 1],
			[dated, 1],
			[noPqp, 0]
		] as const) {
			const json = withField(report, index, 'marginPercent', value);
			expect(() => yearReportFromJson(json)).toThrow(TypeError);
			expect(() => yearReportFromJson(json)).toThrow(/pace\.tiers\[\d\]\.marginPercent/);
		}
	});

	it('throws for a projected tier with no margin, and for one with no PQP that has one', () => {
		for (const json of [
			withField(dated, 1, 'marginPercent', null),
			withField(noPqp, 0, 'marginPercent', 0)
		]) {
			expect(() => yearReportFromJson(json)).toThrow(/marginPercent/);
		}
	});

	it('throws for a met or reached tier with no margin over a threshold above zero', () => {
		for (const index of [0, 1]) {
			const json = withField(met, index, 'marginPercent', null);
			expect(() => yearReportFromJson(json)).toThrow(TypeError);
			expect(() => yearReportFromJson(json)).toThrow(
				`no margin over a threshold above zero at the year.pace.tiers[${index}].marginPercent`
			);
		}
	});

	it('throws for a reached tier with no margin though its path says combined', () => {
		const json = withField(met, 1, 'marginPercent', null) as ReturnType<typeof yearReportJson>;
		if (json.pace !== null) json.pace.tiers[1].path = 'combined';
		expect(json.pace?.tiers[1].state).toBe('pqpReached');
		expect(() => yearReportFromJson(json)).toThrow(/marginPercent/);
	});

	it('throws for a margin under zero for a met or reached tier, and reads one of zero', () => {
		for (const index of [0, 1]) {
			const json = withField(met, index, 'marginPercent', -1);
			expect(() => yearReportFromJson(json)).toThrow(TypeError);
			expect(() => yearReportFromJson(json)).toThrow(/margin of 0 or more .*marginPercent/);
			const zero = yearReportFromJson(withField(met, index, 'marginPercent', 0));
			expect(zero.pace?.tiers[index].marginPercent).toBe(0);
		}
	});

	it('throws for a projected tier’s margin that is not its rate in hundredths less 100', () => {
		const margin = dated.pace?.tiers[1].marginPercent ?? NaN;
		expect(margin).toBe((dated.pace?.tiers[1].projection?.rateHundredths ?? NaN) - 100);
		for (const wrong of [margin - 1, margin + 1, -margin, margin + 100]) {
			const json = withField(dated, 1, 'marginPercent', wrong);
			expect(() => yearReportFromJson(json)).toThrow(TypeError);
			expect(() => yearReportFromJson(json)).toThrow(/less 100 .*tiers\[1\]\.marginPercent/);
		}
		const noProjection = withField(dated, 1, 'projection', null);
		expect(() => yearReportFromJson(noProjection)).toThrow(/less 100 .*marginPercent/);
	});

	it('reads no margin over a threshold of zero, for each path and for a reached tier', () => {
		const zero = validateQualificationYears({
			years: [
				{
					activityYear: 2099,
					statusYear: 2100,
					source: 'https://example.com/fictional-thresholds',
					checked: '2099-01-01',
					tiers: {
						silver: { pqp: 0, unitedFlights: 0 },
						gold: { pqp: 1, combined: { pqp: 0, pqf: 0 }, unitedFlights: 0 }
					}
				},
				{
					activityYear: 2100,
					statusYear: 2101,
					source: 'https://example.com/fictional-thresholds',
					checked: '2099-01-01',
					tiers: { silver: { pqp: 0, unitedFlights: 2 }, gold: { pqp: 1, unitedFlights: 2 } }
				}
			]
		});
		if (!zero.ok) throw new Error(zero.errors.join('\n'));
		const paths = yearReport(2099, [], [], zero.years[0], '2099-03-03');
		expect(paths.pace?.tiers.map((tier) => [tier.state, tier.path, tier.marginPercent])).toEqual([
			['met', 'pqp', null],
			['met', 'combined', null]
		]);
		const flight = { departureDate: '2100-01-05', pqp: 5, pqf: true };
		const reached = yearReport(2100, [flight], [], zero.years[1], '2100-03-03');
		expect(reached.pace?.tiers[0]).toMatchObject({ state: 'pqpReached', marginPercent: null });
		for (const report of [paths, reached]) {
			expect(yearReportFromJson(wire(yearReportJson(report)))).toEqual(report);
		}
	});

	it('reads the day from the JSON’s asOf, never from the clock', () => {
		expect(yearReportFromJson(wire(yearReportJson(booked))).asOf).toBe('2098-03-03');
		expect(yearReportFromJson(wire(yearReportJson(dated))).asOf).toBe('2099-03-03');
	});

	it('reads the PQP of a pace as tenths, as the pace’s own functions expect them', () => {
		const pace = yearReportFromJson(wire(yearReportJson(booked))).pace;
		expect(pace?.tiers[0].pqpTenths).toBe(booked.pace?.tiers[0].pqpTenths);
		expect(pqpFromTenths(pace?.tiers[0].pqpTenths ?? 0)).toBe(
			pqpFromTenths(booked.pace?.tiers[0].pqpTenths ?? 0)
		);
		expect(pace?.tiers[1].projection?.shortfallTenths).toBe(
			booked.pace?.tiers[1].projection?.shortfallTenths
		);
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
