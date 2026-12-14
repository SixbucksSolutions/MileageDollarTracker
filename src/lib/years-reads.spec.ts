import { describe, expect, it } from 'vitest';
import { pqpFromTenths } from './pqp-activity-rules.ts';
import { parseYearReports, yearReportFromJson } from './years-reads.ts';
import { yearReportJson } from './server/years.ts';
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
