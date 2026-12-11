import { describe, expect, it } from 'vitest';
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
});
