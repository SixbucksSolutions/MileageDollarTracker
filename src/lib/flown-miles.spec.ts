import { describe, expect, it } from 'vitest';
import { flownMiles, flownMilesOf } from './flown-miles.ts';

// Reference distances: the haversine worked independently (Python, not this module's code) from the
// table's coordinates at radius 3,958.8 miles, then rounded. Each is allowed one mile of tolerance.
// Every airport pair here is a well-known one chosen only for its length.
const REFERENCE: [string, string, number][] = [
	['LHR', 'CDG', 215.99],
	['SYD', 'MEL', 438.45],
	['NRT', 'ICN', 781.07],
	['GRU', 'EZE', 1070.49],
	['SYD', 'AKL', 1341.61],
	['CPT', 'NBO', 2548.18]
];

describe('flownMiles', () => {
	for (const [from, to, miles] of REFERENCE) {
		it(`gives ${from} to ${to} within a mile of the reference`, () => {
			expect(Math.abs(flownMiles(from, to)! - miles)).toBeLessThanOrEqual(1);
		});
	}

	it('gives a whole number of miles', () => {
		for (const [from, to] of REFERENCE) expect(Number.isInteger(flownMiles(from, to))).toBe(true);
	});

	it('is the same both ways', () => {
		for (const [from, to] of REFERENCE) expect(flownMiles(from, to)).toBe(flownMiles(to, from));
	});

	it('gives null for an airport without coordinates, never zero', () => {
		expect(flownMiles('LHR', 'ZZZ')).toBeNull();
		expect(flownMiles('ZZZ', 'LHR')).toBeNull();
		expect(flownMiles('ZZZ', 'ZZZ')).toBeNull();
	});

	it('gives null for a code that is not a known string, such as lower case or a non-string', () => {
		expect(flownMiles('lhr', 'CDG')).toBeNull();
		expect(flownMiles(undefined, 'CDG')).toBeNull();
		expect(flownMiles('LHR', 42)).toBeNull();
	});

	it('gives 0 for the same airport twice, because that distance is true', () => {
		expect(flownMiles('SYD', 'SYD')).toBe(0);
	});
});

describe('flownMilesOf', () => {
	it('works out a flight-like object the same as its two codes', () => {
		expect(flownMilesOf({ origin: 'SYD', destination: 'MEL' })).toBe(flownMiles('SYD', 'MEL'));
		expect(flownMilesOf({ origin: 'SYD', destination: 'ZZZ' })).toBeNull();
	});
});
