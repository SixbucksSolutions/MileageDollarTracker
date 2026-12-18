// The flight ratios, their averages, one row per cabin, and the cost of a cabin's trips to book
// (card #179).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - Everything here is pure: it reads no database, no clock and no file. A caller passes each flight's
//   price, whether that price is an estimate, its PQP, its cabin and its flown miles.
// - The ratios are PQP per dollar, dollars per mile and PQP per flight (Terry, 2026-12-18, on card #86).
//   A single flight has PQP per dollar and dollars per mile only, because its PQP per flight is its PQP.
// - An average MUST be the totals divided, such as the total PQP over the total dollars, and MUST NOT be
//   the mean of each flight's ratio. Each average says how many flights it covers, those with a real
//   price and those with an estimate apart.
// - PQP per dollar MUST count only flights with a real price, because an estimated price is the
//   flight's PQP and so gives 1.00 by definition. A single flight with an estimate has no PQP per
//   dollar for the same reason. Dollars per mile counts estimates as well. PQP per flight is the total
//   PQP over the number of flights, every flight passed counted, priced or not.
// - A ratio with nothing behind it MUST be null, never zero: a flight with no price, a price of zero,
//   which is a seat on miles or the estimate of a flight with no PQP, or no flown miles. A price of zero
//   counts as no price everywhere, in the averages too, so that it neither adds PQP with no dollars
//   nor makes a mile cost nothing.
// - A ratio rounds toward "behind", so that it never looks better than the data (Terry, 2026-12-15):
//   PQP per dollar down, to hundredths; dollars per mile up, to whole cents; and PQP per flight down, to
//   a whole PQP. A figure is rounded only for showing: the cost of trips to book MUST be worked from
//   the totals, never from a rounded ratio. Rounding uses integer arithmetic, so that a ratio exactly
//   on a cent or a hundredth is not moved by a floating-point error.
// - There is one row per cabin Terry flies, Economy Plus, Premium Plus, First and Polaris, in the
//   order of `TRIP_CABINS`, each named from `CABINS`. Economy MUST NOT be listed (Terry, 2026-12-17). A
//   cabin is left out only when none of its flights has a price, real or estimated, and a flight with
//   no cabin is never listed. A cabin whose flights have only estimated prices MUST be listed, with its
//   PQP per dollar null, because most of the history carries estimates (architect, 2026-12-18, review
//   of #179).
// - The cost of a cabin's trips to book is the PQP of those trips, the number of trips times the
//   typical PQP of each, over the cabin's PQP per dollar, rounded up to the next $10. It is null when
//   the cabin has no flight with a price, real or estimated, or when their PQP is zero. That PQP per
//   dollar MUST count estimates, as dollars per mile does (Terry, 2026-12-18, Q6 on card #86), so it is
//   the PQP over the dollars of the cabin's flights with a price, real or estimated. The cabin's PQP per dollar
//   for it MUST come from all of Terry's history, as the typical PQP of a trip does, and not from one
//   year, so a caller passes the totals of every flight of the cabin.
// - PQP is in whole PQP, as the flights table stores it, and a price in whole cents.
// - This file MUST stay usable from both the client and the server, so it MUST NOT import anything
//   from `src/lib/server/`.
import { CABINS, type Cabin } from './flight-format.ts';
import { TRIP_CABINS, type TripCabin } from './trips.ts';

/** A saved flight, flown or booked, as far as the ratios need it. */
export interface CostFlight {
	/** The price in whole cents, real or estimated, or null when there is none. */
	priceCents: number | null;
	/** True when `priceCents` is an estimate, the flight's PQP, and not a price paid. */
	isEstimate: boolean;
	/** Whole PQP, zero or more, as the flights table stores it. */
	pqp: number;
	/** Null when none was entered. */
	cabin: Cabin | null;
	/** Whole miles, or null when they are not known. */
	flownMiles: number | null;
}

/** One flight's ratios, each null when it has nothing behind it. */
export interface FlightRatios {
	/** PQP per dollar in hundredths, rounded down, such as 123 for 1.23. Null for an estimate. */
	pqpPerDollarHundredths: number | null;
	/** Dollars per mile in whole cents, rounded up, such as 13 for $0.13. */
	centsPerMile: number | null;
}

/** An average, rounded for showing, and the flights it covers. */
export interface FlightAverage {
	/** The rounded figure, in the unit its field names, or null when nothing is behind it. */
	value: number | null;
	/** The flights with a real price that it covers. */
	priced: number;
	/** The flights with an estimated price that it covers. */
	estimated: number;
	/** The flights with no price that it covers, which only PQP per flight counts. */
	unpriced: number;
}

/** The sums that the averages divide, unrounded. */
export interface FlightTotals {
	/** Every flight passed. */
	flights: number;
	/** The PQP of every flight passed. */
	pqp: number;
	/** The flights with a real price above zero. */
	priced: number;
	/** The flights with an estimated price above zero. */
	estimated: number;
	/** The PQP of the flights with a real price above zero. */
	pricedPqp: number;
	/** The cents of the flights with a real price above zero. */
	pricedCents: number;
	/** The PQP of the flights with an estimated price above zero. */
	estimatedPqp: number;
	/** The cents of the flights with an estimated price above zero. */
	estimatedCents: number;
	/** The flights with a real price above zero and flown miles. */
	pricedWithMiles: number;
	/** The flights with an estimated price above zero and flown miles. */
	estimatedWithMiles: number;
	/** The cents, real and estimated, of the flights with a price above zero and flown miles. */
	milesCents: number;
	/** The flown miles of those same flights. */
	miles: number;
}

/** The averages of a set of flights, rounded for showing, and the totals behind them. */
export interface FlightAverages {
	/** PQP per dollar in hundredths, rounded down, over the flights with a real price. */
	pqpPerDollar: FlightAverage;
	/** Dollars per mile in whole cents, rounded up, over the flights with a price and miles. */
	dollarsPerMile: FlightAverage;
	/** Whole PQP per flight, rounded down, over every flight. */
	pqpPerFlight: FlightAverage;
	totals: FlightTotals;
}

/** One cabin's averages. */
export interface CabinCosts {
	cabin: TripCabin;
	/** The cabin's name, from `CABINS`. */
	label: string;
	averages: FlightAverages;
}

/** A price above zero, or null for none, after the input is checked. */
function priceOf({ priceCents }: CostFlight): number | null {
	return priceCents === null || priceCents === 0 ? null : priceCents;
}

/** Miles above zero, or null for none. */
function milesOf({ flownMiles }: CostFlight): number | null {
	return flownMiles === null || flownMiles === 0 ? null : flownMiles;
}

/** It throws a `RangeError` when a flight's numbers are not whole numbers of zero or more. */
function check(flight: CostFlight): void {
	const whole = (value: number) => Number.isSafeInteger(value) && value >= 0;
	if (!whole(flight.pqp)) {
		throw new RangeError(
			`A flight’s PQP ${JSON.stringify(flight.pqp)} is not a whole number of zero or more.`
		);
	}
	if (flight.priceCents !== null && !whole(flight.priceCents)) {
		throw new RangeError(
			`A flight’s price ${JSON.stringify(flight.priceCents)} is not a whole number of cents.`
		);
	}
	if (flight.flownMiles !== null && !whole(flight.flownMiles)) {
		throw new RangeError(
			`A flight’s miles ${JSON.stringify(flight.flownMiles)} are not a whole number of zero or more.`
		);
	}
}

/** PQP per dollar in hundredths, rounded down: PQP x 100 x 100 / cents. */
function hundredthsPerDollar(pqp: number, cents: number): number {
	return Number((BigInt(pqp) * 10_000n) / BigInt(cents));
}

/** Cents per mile, rounded up. */
function centsPerMileUp(cents: number, miles: number): number {
	const big = BigInt(cents);
	const bigMiles = BigInt(miles);
	return Number((big + bigMiles - 1n) / bigMiles);
}

/**
 * One flight's ratios. It throws a `RangeError` when the flight's PQP, price or miles are not whole
 * numbers of zero or more.
 */
export function flightRatios(flight: CostFlight): FlightRatios {
	check(flight);
	const cents = priceOf(flight);
	const miles = milesOf(flight);
	return {
		pqpPerDollarHundredths:
			cents === null || flight.isEstimate ? null : hundredthsPerDollar(flight.pqp, cents),
		centsPerMile: cents === null || miles === null ? null : centsPerMileUp(cents, miles)
	};
}

/** The sums behind the averages of `flights`. It throws as `flightRatios` does. */
export function flightTotals(flights: readonly CostFlight[]): FlightTotals {
	const totals: FlightTotals = {
		flights: 0,
		pqp: 0,
		priced: 0,
		estimated: 0,
		pricedPqp: 0,
		pricedCents: 0,
		estimatedPqp: 0,
		estimatedCents: 0,
		pricedWithMiles: 0,
		estimatedWithMiles: 0,
		milesCents: 0,
		miles: 0
	};
	for (const flight of flights) {
		check(flight);
		totals.flights += 1;
		totals.pqp += flight.pqp;
		const cents = priceOf(flight);
		if (cents === null) continue;
		if (flight.isEstimate) {
			totals.estimated += 1;
			totals.estimatedPqp += flight.pqp;
			totals.estimatedCents += cents;
		} else {
			totals.priced += 1;
			totals.pricedPqp += flight.pqp;
			totals.pricedCents += cents;
		}
		const miles = milesOf(flight);
		if (miles === null) continue;
		if (flight.isEstimate) totals.estimatedWithMiles += 1;
		else totals.pricedWithMiles += 1;
		totals.milesCents += cents;
		totals.miles += miles;
	}
	return totals;
}

/** The averages of `flights`, each the totals divided. It throws as `flightRatios` does. */
export function flightAverages(flights: readonly CostFlight[]): FlightAverages {
	const totals = flightTotals(flights);
	return {
		pqpPerDollar: {
			value: totals.priced === 0 ? null : hundredthsPerDollar(totals.pricedPqp, totals.pricedCents),
			priced: totals.priced,
			estimated: 0,
			unpriced: 0
		},
		dollarsPerMile: {
			value: totals.miles === 0 ? null : centsPerMileUp(totals.milesCents, totals.miles),
			priced: totals.pricedWithMiles,
			estimated: totals.estimatedWithMiles,
			unpriced: 0
		},
		pqpPerFlight: {
			value: totals.flights === 0 ? null : Math.floor(totals.pqp / totals.flights),
			priced: totals.priced,
			estimated: totals.estimated,
			unpriced: totals.flights - totals.priced - totals.estimated
		},
		totals
	};
}

/**
 * One row for each cabin of `TRIP_CABINS` that has a flight with a price, real or estimated, in that order, with the
 * averages of all of the cabin's flights. Economy and flights with no cabin are never listed. It
 * throws as `flightRatios` does.
 */
export function cabinCosts(flights: readonly CostFlight[]): CabinCosts[] {
	return TRIP_CABINS.flatMap((cabin) => {
		const averages = flightAverages(flights.filter((flight) => flight.cabin === cabin));
		if (averages.totals.priced + averages.totals.estimated === 0) return [];
		const label = CABINS.find((c) => c.value === cabin)?.label ?? cabin;
		return [{ cabin, label, averages }];
	});
}

/**
 * The cost in whole dollars of `trips` trips of `typicalPqp` PQP each, over the PQP per dollar of the
 * flights that `totals` sums, rounded up to the next $10. `totals` MUST be those of all of the cabin's
 * flights in Terry's history, not of one year. Estimates count. It is null when they have no flight with a price, or
 * none with PQP. It throws a `RangeError` when `trips` or `typicalPqp` is not a whole number above zero.
 */
export function tripsCost(trips: number, typicalPqp: number, totals: FlightTotals): number | null {
	for (const [name, value] of [
		['trips', trips],
		['typical PQP', typicalPqp]
	] as const) {
		if (!Number.isSafeInteger(value) || value <= 0) {
			throw new RangeError(
				`The ${name} ${JSON.stringify(value)} is not a whole number above zero.`
			);
		}
	}
	const pqp = totals.pricedPqp + totals.estimatedPqp;
	const cents = totals.pricedCents + totals.estimatedCents;
	if (totals.priced + totals.estimated === 0 || pqp === 0) return null;
	// Dollars = PQP to book / (PQP / (cents / 100)), so tens of dollars = PQP to book x cents / (PQP x
	// 1000), rounded up.
	const numerator = BigInt(trips) * BigInt(typicalPqp) * BigInt(cents);
	const denominator = BigInt(pqp) * 1000n;
	return Number((numerator + denominator - 1n) / denominator) * 10;
}
