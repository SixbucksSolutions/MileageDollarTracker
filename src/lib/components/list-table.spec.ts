import { describe, expect, it } from 'vitest';
import { groupByYear, withMinusSign } from './list-table.ts';

// Every value is fictional: made-up rows on dates far in the future.
const row = (id: string, date: string) => ({ id, date });
const dateOf = (r: { date: string }) => r.date;

describe('groupByYear', () => {
	it('gives no group for an empty list', () => {
		expect(groupByYear([], dateOf)).toEqual([]);
	});

	it('gives one group for one row, with its year', () => {
		const only = row('a', '2199-11-30');
		const groups = groupByYear([only], dateOf);
		expect(groups).toEqual([{ year: '2199', rows: [only] }]);
		expect(groups[0].rows[0]).toBe(only);
	});

	it('gives one group per year, newest first, as the rows came', () => {
		const rows = [
			row('a', '2199-12-31'),
			row('b', '2199-01-01'),
			row('c', '2198-12-31'),
			row('d', '2198-06-15')
		];
		expect(groupByYear(rows, dateOf)).toEqual([
			{ year: '2199', rows: rows.slice(0, 2) },
			{ year: '2198', rows: rows.slice(2) }
		]);
	});

	it('keeps the order given, starting a second run for a year that comes back', () => {
		const rows = [row('a', '2199-06-01'), row('b', '2198-06-01'), row('c', '2199-01-01')];
		const groups = groupByYear(rows, dateOf);
		expect(groups.map((group) => group.year)).toEqual(['2199', '2198', '2199']);
		expect(groups.flatMap((group) => group.rows)).toEqual(rows);
	});

	it('reads the year from the date text, never through a Date', () => {
		// 2199-01-01 is 2198-12-31 in any time zone west of UTC, through a Date.
		expect(groupByYear([row('a', '2199-01-01')], dateOf)[0].year).toBe('2199');
	});
});

describe('withMinusSign', () => {
	it('puts the minus sign U+2212 in place of a leading hyphen, and changes nothing else', () => {
		expect(withMinusSign('-1,250.5')).toBe('\u22121,250.5');
		expect(withMinusSign('1,250.5')).toBe('1,250.5');
		expect(withMinusSign('\u2212250')).toBe('\u2212250');
		expect(withMinusSign('2199-01-02')).toBe('2199-01-02');
	});
});
