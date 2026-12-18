import { describe, expect, it } from 'vitest';
import type { Cabin } from './flight-format.ts';
import {
	cabinCosts,
	flightAverages,
	flightRatios,
	flightTotals,
	tripsCost,
	type CostFlight
} from './flight-costs.ts';

// Every figure here is made up, and none is a real flight's.

/** A flight with a real price, in cents, unless a test says otherwise. */
function flight(
	pqp: number,
	priceCents: number | null,
	flownMiles: number | null = 1000,
	cabin: Cabin | null = 'first'
): CostFlight {
	return { pqp, priceCents, isEstimate: false, cabin, flownMiles };
}

/** A flight whose price is estimated at its PQP, as #178 works it out. */
function estimated(pqp: number, flownMiles: number | null = 1000, cabin: Cabin = 'first') {
	return { ...flight(pqp, pqp * 100, flownMiles, cabin), isEstimate: true };
}

describe('flightRatios', () => {
	it('rounds PQP per dollar down to hundredths', () => {
		// 2 PQP for $3.00 is 0.666..., which rounds to 0.67 to the nearest.
		expect(flightRatios(flight(2, 300)).pqpPerDollarHundredths).toBe(66);
		expect(flightRatios(flight(1000, 81_234)).pqpPerDollarHundredths).toBe(123);
	});

	it('keeps PQP per dollar exactly on a hundredth', () => {
		expect(flightRatios(flight(5, 400)).pqpPerDollarHundredths).toBe(125);
		// 29 / 100 x 100 is 28.999... in floating point.
		expect(flightRatios(flight(29, 10_000)).pqpPerDollarHundredths).toBe(29);
	});

	it('rounds dollars per mile up to whole cents', () => {
		expect(flightRatios(flight(10, 12_345, 1000)).centsPerMile).toBe(13);
		expect(flightRatios(flight(10, 1000, 3)).centsPerMile).toBe(334);
	});

	it('keeps dollars per mile exactly on a cent', () => {
		expect(flightRatios(flight(10, 13_000, 1000)).centsPerMile).toBe(13);
		// 0.07 x 100 is 7.000000000000001 in floating point.
		expect(flightRatios(flight(10, 700, 100)).centsPerMile).toBe(7);
	});

	it('gives an estimate dollars per mile and no PQP per dollar', () => {
		expect(flightRatios(estimated(500, 2000))).toEqual({
			pqpPerDollarHundredths: null,
			centsPerMile: 25
		});
	});

	it('gives null, never zero, for a ratio with nothing behind it', () => {
		const none = { pqpPerDollarHundredths: null, centsPerMile: null };
		expect(flightRatios(flight(500, null))).toEqual(none);
		expect(flightRatios(flight(500, 0))).toEqual(none);
		expect(flightRatios(estimated(0))).toEqual(none);
		expect(flightRatios(flight(500, 50_000, null))).toEqual({
			pqpPerDollarHundredths: 100,
			centsPerMile: null
		});
		expect(flightRatios(flight(500, 50_000, 0)).centsPerMile).toBeNull();
	});

	it('gives 0 PQP per dollar for a real price that earned no PQP', () => {
		expect(flightRatios(flight(0, 50_000)).pqpPerDollarHundredths).toBe(0);
	});

	it('throws on a number that is not whole', () => {
		expect(() => flightRatios(flight(1.5, 100))).toThrow(RangeError);
		expect(() => flightRatios(flight(-1, 100))).toThrow(RangeError);
		expect(() => flightRatios(flight(1, 10.5))).toThrow(RangeError);
		expect(() => flightRatios(flight(1, 100, -3))).toThrow(RangeError);
	});
});

describe('flightAverages', () => {
	it('divides the totals, and does not take the mean of each ratio', () => {
		// 2.00 and 0.50 PQP per dollar have a mean of 1.25, but 200 PQP over $250 is 0.80.
		const averages = flightAverages([flight(100, 5000, 100), flight(100, 20_000, 1000)]);
		expect(averages.pqpPerDollar.value).toBe(80);
		// 50 and 20 cents a mile have a mean of 35, but $250 over 1,100 miles is 22.7 cents.
		expect(averages.dollarsPerMile.value).toBe(23);
	});

	it('leaves an estimate out of PQP per dollar and counts it in dollars per mile', () => {
		const averages = flightAverages([flight(100, 5000, 100), estimated(400, 900)]);
		expect(averages.pqpPerDollar).toEqual({ value: 200, priced: 1, estimated: 0, unpriced: 0 });
		// $50 and an estimated $400 over 1,000 miles.
		expect(averages.dollarsPerMile).toEqual({ value: 45, priced: 1, estimated: 1, unpriced: 0 });
	});

	it('rounds PQP per flight down, over every flight', () => {
		const averages = flightAverages([flight(100, 5000), estimated(101), flight(0, null)]);
		// 201 PQP over 3 flights is 67; 201 over the 2 with a price would be 100.
		expect(averages.pqpPerFlight).toEqual({ value: 67, priced: 1, estimated: 1, unpriced: 1 });
	});

	it('rounds each average toward behind', () => {
		const averages = flightAverages([flight(1, 150, 2), flight(1, 150, 1)]);
		// 2 PQP over $3.00 is 0.666..., and $3.00 over 3 miles is exactly 100 cents.
		expect(averages.pqpPerDollar.value).toBe(66);
		expect(averages.dollarsPerMile.value).toBe(100);
		expect(flightAverages([flight(1, 100, 3), flight(1, 101, 3)]).dollarsPerMile.value).toBe(34);
		expect(flightAverages([flight(1, 100), flight(2, 100)]).pqpPerFlight.value).toBe(1);
	});

	it('leaves a price of zero and missing miles out of the sums', () => {
		const totals = flightTotals([flight(300, 0), flight(100, 5000, null), flight(100, 5000, 500)]);
		expect(totals).toEqual({
			flights: 3,
			pqp: 500,
			priced: 2,
			estimated: 0,
			pricedPqp: 200,
			pricedCents: 10_000,
			estimatedPqp: 0,
			estimatedCents: 0,
			pricedWithMiles: 1,
			estimatedWithMiles: 0,
			milesCents: 5000,
			miles: 500
		});
	});

	it('gives null, never zero, for an average with nothing behind it', () => {
		const empty = flightAverages([]);
		expect(empty.pqpPerDollar.value).toBeNull();
		expect(empty.dollarsPerMile.value).toBeNull();
		expect(empty.pqpPerFlight.value).toBeNull();
		const onlyEstimates = flightAverages([estimated(100, null)]);
		expect(onlyEstimates.pqpPerDollar.value).toBeNull();
		expect(onlyEstimates.dollarsPerMile.value).toBeNull();
		expect(onlyEstimates.pqpPerFlight.value).toBe(100);
	});
});

describe('cabinCosts', () => {
	it('gives a row per cabin in order, named from CABINS, and never economy', () => {
		const rows = cabinCosts([
			flight(100, 10_000, 1000, 'business'),
			flight(100, 10_000, 1000, 'economy'),
			flight(100, 10_000, 1000, 'first'),
			flight(100, 10_000, 1000, 'premium_plus'),
			flight(100, 10_000, 1000, 'premium_economy'),
			flight(100, 10_000, 1000, null)
		]);
		expect(rows.map(({ cabin, label }) => [cabin, label])).toEqual([
			['premium_economy', 'Economy Plus'],
			['premium_plus', 'Premium Plus'],
			['first', 'First'],
			['business', 'Polaris']
		]);
	});

	it('leaves out a cabin with no flight that has a price, real or estimated', () => {
		const rows = cabinCosts([
			flight(100, 10_000, 1000, 'first'),
			flight(100, null, 1000, 'premium_plus'),
			flight(100, 0, 1000, 'premium_economy')
		]);
		expect(rows.map(({ cabin }) => cabin)).toEqual(['first']);
	});

	it('lists a cabin with only estimated prices, with no PQP per dollar', () => {
		const rows = cabinCosts([estimated(100, 1000, 'business')]);
		expect(rows.map(({ cabin }) => cabin)).toEqual(['business']);
		expect(rows[0].averages.pqpPerDollar.value).toBeNull();
		expect(rows[0].averages.dollarsPerMile.value).toBe(10);
	});

	it('averages only the cabin’s own flights, estimates included where they count', () => {
		const [row] = cabinCosts([
			flight(300, 10_000, 1000, 'first'),
			estimated(100, 1000, 'first'),
			flight(900, 10_000, 1000, 'business'),
			flight(900, 10_000, 1000, 'economy')
		]).filter(({ cabin }) => cabin === 'first');
		expect(row.averages.pqpPerDollar.value).toBe(300);
		expect(row.averages.dollarsPerMile).toEqual({
			value: 10,
			priced: 1,
			estimated: 1,
			unpriced: 0
		});
		expect(row.averages.pqpPerFlight.value).toBe(200);
	});
});

describe('tripsCost', () => {
	it('rounds the cost of the trips up to the next $10', () => {
		// 2 trips of 1,000 PQP at 1,000 PQP per $812.34 is $1,624.68.
		expect(tripsCost(2, 1000, flightTotals([flight(1000, 81_234)]))).toBe(1630);
	});

	it('keeps a cost that is already a whole $10', () => {
		expect(tripsCost(3, 500, flightTotals([flight(1000, 100_000)]))).toBe(1500);
	});

	it('works from the totals, not from the rounded PQP per dollar', () => {
		// 2 PQP per $3.00 shows as 0.66, which would make 1,000 PQP cost $1,515.15, or $1,520.
		expect(tripsCost(1, 1000, flightTotals([flight(2, 300)]))).toBe(1500);
	});

	it('counts estimates in the PQP per dollar it divides by', () => {
		// 2,000 PQP over $500 and an estimated $1,000; real prices alone would make it $500.
		const totals = flightTotals([flight(1000, 50_000), estimated(1000)]);
		expect(tripsCost(1, 1000, totals)).toBe(750);
		expect(tripsCost(1, 1000, flightTotals([estimated(1000)]))).toBe(1000);
	});

	it('is null when no flight has a price, real or estimated, or none has PQP', () => {
		expect(tripsCost(1, 1000, flightTotals([]))).toBeNull();
		expect(tripsCost(1, 1000, flightTotals([flight(500, null), flight(500, 0)]))).toBeNull();
		expect(tripsCost(1, 1000, flightTotals([flight(0, 50_000)]))).toBeNull();
	});

	it('throws when the trips or the typical PQP are not whole numbers above zero', () => {
		const totals = flightTotals([flight(1000, 50_000)]);
		expect(() => tripsCost(0, 1000, totals)).toThrow(RangeError);
		expect(() => tripsCost(1.5, 1000, totals)).toThrow(RangeError);
		expect(() => tripsCost(1, 0, totals)).toThrow(RangeError);
	});
});
