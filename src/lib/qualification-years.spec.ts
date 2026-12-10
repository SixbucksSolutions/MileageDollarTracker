import { describe, expect, it } from 'vitest';
import file from './qualification-years.json' with { type: 'json' };
import {
	QUALIFICATION_YEARS,
	TIERS,
	loadQualificationYears,
	qualificationYear,
	validateQualificationYears
} from './qualification-years.ts';

// Every year and threshold here is fictional: years far in the future and made-up values.

function fictionalYear(activityYear = 2099): Record<string, unknown> {
	return {
		activityYear,
		statusYear: activityYear + 1,
		source: 'https://example.com/fictional-thresholds',
		checked: '2099-01-01',
		tiers: {
			silver: { pqp: 1000, combined: { pqp: 800, pqf: 10 }, unitedFlights: 2 },
			gold: { pqp: 2000, unitedFlights: 3 }
		}
	};
}

function errorsOf(data: unknown): string[] {
	const check = validateQualificationYears(data);
	if (check.ok) throw new Error('Expected the data to be refused.');
	return check.errors;
}

describe('the committed file', () => {
	it('passes the check', () => {
		expect(validateQualificationYears(file)).toMatchObject({ ok: true });
		expect(QUALIFICATION_YEARS).toEqual(loadQualificationYears(file));
	});

	it('gives every year every tier', () => {
		const ids = TIERS.map((tier) => tier.id);
		expect(
			QUALIFICATION_YEARS.filter((year) => !Object.keys(year.tiers).every((id, i) => id === ids[i]))
		).toEqual([]);
	});
});

describe('TIERS', () => {
	it('is Silver then Gold', () => {
		expect(TIERS.map((tier) => tier.id)).toEqual(['silver', 'gold']);
		expect(TIERS.map((tier) => tier.name)).toEqual(['Silver', 'Gold']);
	});
});

describe('validateQualificationYears', () => {
	it('accepts an empty list', () => {
		expect(validateQualificationYears({ years: [] })).toEqual({ ok: true, years: [] });
	});

	it('accepts a year with a combined path and one without, sorted by year', () => {
		const check = validateQualificationYears({ years: [fictionalYear(2101), fictionalYear(2099)] });
		expect(check).toEqual({
			ok: true,
			years: [
				{
					activityYear: 2099,
					statusYear: 2100,
					source: 'https://example.com/fictional-thresholds',
					checked: '2099-01-01',
					tiers: {
						silver: { pqp: 1000, combined: { pqp: 800, pqf: 10 }, unitedFlights: 2 },
						gold: { pqp: 2000, combined: null, unitedFlights: 3 }
					}
				},
				expect.objectContaining({ activityYear: 2101, statusYear: 2102 })
			]
		});
	});

	it('accepts thresholds of zero', () => {
		const year = fictionalYear();
		year.tiers = {
			silver: { pqp: 1, combined: { pqp: 0, pqf: 0 }, unitedFlights: 0 },
			gold: { pqp: 0, unitedFlights: 0 }
		};
		expect(validateQualificationYears({ years: [year] })).toMatchObject({ ok: true });
	});

	it('refuses a duplicate year', () => {
		expect(errorsOf({ years: [fictionalYear(), fictionalYear()] })).toEqual([
			'Year 2099: activityYear appears more than once.'
		]);
	});

	it.each([
		['silver', 'pqp'],
		['silver', 'unitedFlights'],
		['gold', 'pqp'],
		['gold', 'unitedFlights']
	])('refuses a missing tiers.%s.%s', (tier, field) => {
		const year = fictionalYear();
		delete (year.tiers as Record<string, Record<string, unknown>>)[tier][field];
		expect(errorsOf({ years: [year] })).toEqual([`Year 2099: tiers.${tier}.${field} is missing.`]);
	});

	it.each(['pqp', 'pqf'])('refuses a missing tiers.silver.combined.%s', (field) => {
		const year = fictionalYear();
		const tiers = year.tiers as { silver: { combined: Record<string, unknown> } };
		delete tiers.silver.combined[field];
		expect(errorsOf({ years: [year] })).toEqual([
			`Year 2099: tiers.silver.combined.${field} is missing.`
		]);
	});

	it.each([
		['pqp', { pqp: -1, unitedFlights: 2 }, 'tiers.silver.pqp is negative.'],
		['unitedFlights', { pqp: 1000, unitedFlights: -2 }, 'tiers.silver.unitedFlights is negative.'],
		[
			'combined.pqp',
			{ pqp: 1000, combined: { pqp: -800, pqf: 10 }, unitedFlights: 2 },
			'tiers.silver.combined.pqp is negative.'
		],
		[
			'combined.pqf',
			{ pqp: 1000, combined: { pqp: 800, pqf: -10 }, unitedFlights: 2 },
			'tiers.silver.combined.pqf is negative.'
		]
	])('refuses a negative %s', (_field, silver, message) => {
		const year = fictionalYear();
		(year.tiers as Record<string, unknown>).silver = silver;
		expect(errorsOf({ years: [year] })).toEqual([`Year 2099: ${message}`]);
	});

	it.each([1000.5, '1000', null, true])('refuses a PQP threshold of %j', (pqp) => {
		const year = fictionalYear();
		(year.tiers as { gold: Record<string, unknown> }).gold.pqp = pqp;
		const message = pqp === null ? 'is missing.' : 'is not a whole number.';
		expect(errorsOf({ years: [year] })).toEqual([`Year 2099: tiers.gold.pqp ${message}`]);
	});

	it.each([800, 900])('refuses a combined path whose PQP of %i is not below the tier’s', (pqp) => {
		const year = fictionalYear();
		(year.tiers as Record<string, unknown>).silver = {
			pqp: 800,
			combined: { pqp, pqf: 10 },
			unitedFlights: 2
		};
		expect(errorsOf({ years: [year] })).toEqual([
			'Year 2099: tiers.silver.combined.pqp is not below tiers.silver.pqp.'
		]);
	});

	it('refuses a tier not in the list', () => {
		const year = fictionalYear();
		(year.tiers as Record<string, unknown>).platinum = { pqp: 3000, unitedFlights: 4 };
		expect(errorsOf({ years: [year] })).toEqual([
			'Year 2099: tiers.platinum is not a tier; the tiers are silver, gold.'
		]);
	});

	it('refuses a year that leaves out a tier', () => {
		const year = fictionalYear();
		delete (year.tiers as Record<string, unknown>).gold;
		expect(errorsOf({ years: [year] })).toEqual(['Year 2099: tiers.gold is missing.']);
	});

	it.each([
		[undefined, 'source is missing.'],
		['', 'source is missing.'],
		['http://example.com/fictional', 'source is not an https URL.'],
		['not a url', 'source is not an https URL.'],
		[42, 'source is not an https URL.']
	])('refuses a source of %j', (source, message) => {
		const year = fictionalYear();
		if (source === undefined) delete year.source;
		else year.source = source;
		expect(errorsOf({ years: [year] })).toEqual([`Year 2099: ${message}`]);
	});

	it.each([
		[undefined, 'checked is missing.'],
		['2099-02-30', 'checked is not a real date written as YYYY-MM-DD.'],
		['1/1/2099', 'checked is not a real date written as YYYY-MM-DD.']
	])('refuses a checked date of %j', (checked, message) => {
		const year = fictionalYear();
		if (checked === undefined) delete year.checked;
		else year.checked = checked;
		expect(errorsOf({ years: [year] })).toEqual([`Year 2099: ${message}`]);
	});

	it.each([
		[undefined, 'statusYear is missing.'],
		[2099, 'statusYear is not 2100, the year after the activity year.'],
		['2100', 'statusYear is not 2100, the year after the activity year.']
	])('refuses a status year of %j', (statusYear, message) => {
		const year = fictionalYear();
		if (statusYear === undefined) delete year.statusYear;
		else year.statusYear = statusYear;
		expect(errorsOf({ years: [year] })).toEqual([`Year 2099: ${message}`]);
	});

	it('names the entry by its position when the year cannot be read', () => {
		const year = fictionalYear();
		delete year.activityYear;
		const second = fictionalYear();
		second.activityYear = 2099.5;
		expect(errorsOf({ years: [year, second] })).toEqual([
			'Entry 1: activityYear is missing.',
			'Entry 2: activityYear is not a whole year from 1000 to 9998.'
		]);
	});

	it('refuses a field it does not know, so that a misspelt one is caught', () => {
		const year = fictionalYear();
		year.combined = {};
		(year.tiers as { gold: Record<string, unknown> }).gold.unitedFlight = 3;
		expect(errorsOf({ years: [year] })).toEqual([
			'Year 2099: the field combined is not known.',
			'Year 2099: the field tiers.gold.unitedFlight is not known.'
		]);
	});

	it('refuses a combined path that is not an object', () => {
		const year = fictionalYear();
		(year.tiers as { gold: Record<string, unknown> }).gold.combined = null;
		expect(errorsOf({ years: [year] })).toEqual([
			'Year 2099: tiers.gold.combined is not a JSON object; leave it out when the year has none.'
		]);
	});

	it.each([[[]], [null], ['years'], [{}], [{ years: {} }]])('refuses a file of %j', (data) => {
		expect(errorsOf(data).length).toBeGreaterThan(0);
	});

	it('reports every refusal at once, each with its year', () => {
		const first = fictionalYear(2099);
		delete first.source;
		const second = fictionalYear(2101);
		(second.tiers as { silver: Record<string, unknown> }).silver.pqp = -5;
		expect(errorsOf({ years: [first, second] })).toEqual([
			'Year 2099: source is missing.',
			'Year 2101: tiers.silver.pqp is negative.'
		]);
	});
});

describe('loadQualificationYears', () => {
	it('throws an error that names the file, the year and the field', () => {
		const year = fictionalYear();
		(year.tiers as { gold: Record<string, unknown> }).gold.pqp = -1;
		expect(() => loadQualificationYears({ years: [year] })).toThrow(
			'src/lib/qualification-years.json is not valid:\n- Year 2099: tiers.gold.pqp is negative.'
		);
	});
});

describe('qualificationYear', () => {
	it('finds a year’s entry, or null', () => {
		const check = validateQualificationYears({ years: [fictionalYear(2099)] });
		if (!check.ok) throw new Error('The fictional year was refused.');
		expect(qualificationYear(2099, check.years)?.statusYear).toBe(2100);
		expect(qualificationYear(2100, check.years)).toBeNull();
	});
});
