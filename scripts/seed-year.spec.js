import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { todayUtc } from '../src/lib/server/years.ts';
import { QUALIFICATION_YEARS } from '../src/lib/qualification-years.ts';
import { yearReport } from '../src/lib/year-standing.ts';
import { currentSeedYear, missingYearMessage, seedYear } from './seed-year.js';

describe('seedYear', () => {
	it('is the year that contains today when it has thresholds', () => {
		expect(seedYear(2027, [2025, 2026, 2027, 2028])).toBe(2027);
	});

	it('falls through a gap year to the earliest later year that has thresholds', () => {
		expect(seedYear(2027, [2025, 2026, 2029, 2030])).toBe(2029);
	});

	it('is null when no year from today on has thresholds', () => {
		expect(seedYear(2028, [2025, 2026, 2027])).toBeNull();
		expect(seedYear(2028, [])).toBeNull();
	});
});

describe('missingYearMessage', () => {
	it('names the year to add after the latest year the file has', () => {
		expect(missingYearMessage(2028, [2026, 2027])).toContain('add the next activity year, 2028,');
		expect(missingYearMessage(2027, [2026])).toContain('add the next activity year, 2027,');
		expect(missingYearMessage(2027, [2026])).toContain('src/lib/qualification-years.json');
	});
});

describe('currentSeedYear', () => {
	it('reads the committed thresholds file', () => {
		expect(currentSeedYear(new Date('2026-12-11T00:00:00Z'))).toBe(2026);
	});

	it('throws the message when no year from the date on has thresholds', () => {
		expect(() => currentSeedYear(new Date('2999-01-01T00:00:00Z'))).toThrow(
			'add the next activity year, 2999,'
		);
	});

	it('is the next year on December 31, and the year itself until then', () => {
		expect(currentSeedYear(new Date('2026-12-30T23:59:59.999Z'), [2026, 2027])).toBe(2026);
		expect(currentSeedYear(new Date('2026-12-31T00:00:00.000Z'), [2026, 2027])).toBe(2027);
		expect(currentSeedYear(new Date('2026-12-31T23:59:59.999Z'), [2026, 2027])).toBe(2027);
		expect(currentSeedYear(new Date('2027-01-01T00:00:00.000Z'), [2026, 2027])).toBe(2027);
	});

	it('is the year that ends on December 31 when no later year has thresholds', () => {
		expect(currentSeedYear(new Date('2026-12-31T23:00:00Z'), [2025, 2026])).toBe(2026);
		expect(() => currentSeedYear(new Date('2027-01-01T00:00:00Z'), [2025, 2026])).toThrow(
			'add the next activity year, 2027,'
		);
	});
});

// The year the seed script picks against the server's own today, `todayUtc`, through the report that
// `/pace` draws, so that a run which crosses midnight UTC on December 31 keeps its year (card #134).
describe('a run that crosses midnight UTC on December 31', () => {
	// A day, written out and not `SEED_LEAD_MS`, so that a shorter lead still has to cross midnight.
	const DAY_MS = 86_400_000;
	const seed = readFileSync(new URL('../e2e/seed.sql', import.meta.url), 'utf8');
	// Every flight the seed gives the year: its month and day, and its PQP.
	const rows = [...seed.matchAll(/'\{\{YEAR\}\}(-\d\d-\d\d)', '[A-Z]{3}'.*, (\d+), [01]\)/g)];

	/**
	 * The seeded year's pace when the seed is put in at one time and the server reads it at another.
	 * @param {string} seededAt
	 * @param {number} readAt
	 */
	function paceAcross(seededAt, readAt) {
		const year = currentSeedYear(new Date(seededAt), [2026, 2027]);
		const flights = rows.map(([, day, pqp]) => ({
			departureDate: `${year}${day}`,
			pqp: Number(pqp),
			pqf: true
		}));
		const entry = QUALIFICATION_YEARS.find((each) => each.activityYear === year) ?? null;
		return yearReport(year, flights, [], entry, todayUtc(new Date(readAt))).pace;
	}

	it('reads the flights of the seed', () => {
		expect(rows).toHaveLength(10);
	});

	it.each([
		'2026-12-30T23:59:59.000Z',
		'2026-12-31T00:00:00.000Z',
		'2026-12-31T12:00:00.000Z',
		'2026-12-31T23:59:59.000Z',
		'2027-01-01T00:00:00.000Z'
	])('has the same pace from the seed at %s to a day later', (seededAt) => {
		const start = new Date(seededAt).getTime();
		const first = paceAcross(seededAt, start);
		expect(first?.date).toMatch(/-12-31$/);
		expect(first?.tiers).not.toHaveLength(0);
		for (const share of [0.25, 0.5, 0.75, 1]) {
			// A seed put in on December 30 reads `today` once it is December 31, with the same figures.
			expect(paceAcross(seededAt, start + share * DAY_MS - 1)).toEqual({
				...first,
				basis: /** @type {unknown} */ (expect.stringMatching(/^(latestFlight|today)$/))
			});
		}
	});
});
