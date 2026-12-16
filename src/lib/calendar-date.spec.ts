import { describe, expect, it } from 'vitest';
import { dateOfDay, dayOfYear, daysInYear } from './calendar-date.ts';

describe('dayOfYear, daysInYear and dateOfDay', () => {
	it('counts from January 1 as day 1 in a common year', () => {
		expect(daysInYear(2099)).toBe(365);
		expect(dayOfYear('2099-01-01')).toBe(1);
		expect(dayOfYear('2099-03-01')).toBe(60);
		expect(dayOfYear('2099-03-14')).toBe(73);
		expect(dayOfYear('2099-12-31')).toBe(365);
	});

	it('counts February 29 in a leap year', () => {
		expect(daysInYear(2096)).toBe(366);
		expect(daysInYear(2000)).toBe(366);
		expect(daysInYear(2100)).toBe(365);
		expect(dayOfYear('2096-02-29')).toBe(60);
		expect(dayOfYear('2096-03-01')).toBe(61);
		expect(dayOfYear('2096-12-31')).toBe(366);
	});

	it('gives the date of a day, the inverse of dayOfYear', () => {
		for (const date of ['2099-01-01', '2099-02-28', '2099-11-01', '2099-12-31', '2096-02-29']) {
			expect(dateOfDay(Number(date.slice(0, 4)), dayOfYear(date))).toBe(date);
		}
		expect(dateOfDay(2096, 366)).toBe('2096-12-31');
	});

	it('refuses a date or a day that does not exist', () => {
		expect(() => dayOfYear('2099-02-29')).toThrow(RangeError);
		expect(() => dayOfYear('2099-3-14')).toThrow(RangeError);
		expect(() => dateOfDay(2099, 366)).toThrow(RangeError);
		expect(() => dateOfDay(2099, 0)).toThrow(RangeError);
	});
});
