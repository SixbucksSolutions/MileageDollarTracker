// Each year's flight costs and the cost of its trips to book, for the years API (card #183).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - Everything here is pure: it reads no database, no clock and no file. The server passes each
//   flight's price, its PQP, its cabin and its flown miles as `CostFlight`s of `flight-costs.ts`.
// - Every figure MUST come from `flight-costs.ts`: a year's row of all flights is `flightAverages`, its
//   rows by cabin are `cabinCosts`, and the cost of a cabin's trips to book is `tripsCost` (Terry,
//   2026-12-18, Q4 and Q5 on card #86). Nothing here rounds or divides a second way.
// - A year's flight costs cover the flights that count toward the year, as `groupByYear` in
//   `year-standing.ts` assigns them: every flight whose departure date is in the year, flown and booked
//   both, as the year's PQP counts them. So the row of all flights counts as many flights as the report's
//   `totals.flights`, and `costedReport` throws when it does not.
// - Each row gives PQP per dollar in hundredths, dollars per mile in whole cents and PQP per flight in
//   whole PQP, each null where nothing is behind it, and the flights it covers: all of them, those with
//   a real price and those with an estimated one. A cabin that `cabinCosts` leaves out, one with no
//   price, real or estimated, is not in the list, and economy never is.
// - The cost of a cabin's trips to book MUST be worked out from the totals of every flight of Terry's
//   history in that cabin, flown and booked, and never from one year's (architect, 2026-12-18), because
//   the typical PQP of a trip comes from all of it too. `cabinHistoryTotals` works them out, and a caller
//   MUST work them out once for an answer and not once a year. Estimates count, as `tripsCost` says.
// - Nothing here gives a flight, an airport or a date: only the figures and the counts.
// - This file MUST stay usable from both the client and the server, so it MUST NOT import anything
//   from `src/lib/server/`, nor `airports.ts`.
import {
	cabinCosts,
	flightAverages,
	flightTotals,
	tripsCost,
	type CostFlight,
	type FlightAverages,
	type FlightTotals
} from './flight-costs.ts';
import { TRIP_CABINS, type TripCabin } from './trips.ts';
import type { YearReport } from './year-standing.ts';

/** One row of a year's flight costs: its averages, rounded for showing, and the flights it covers. */
export interface FlightCostRow {
	/** PQP per dollar in hundredths, rounded down, over the flights with a real price, or null. */
	pqpPerDollarHundredths: number | null;
	/** Dollars per mile in whole cents, rounded up, over the flights with a price and miles, or null. */
	centsPerMile: number | null;
	/** Whole PQP per flight, rounded down, over every flight of the row, or null with none. */
	pqpPerFlight: number | null;
	/** Every flight of the row, priced or not. */
	flights: number;
	/** The flights with a real price above zero. */
	priced: number;
	/** The flights with an estimated price above zero. */
	estimated: number;
}

/** One cabin's row of a year's flight costs. */
export interface CabinCostRow extends FlightCostRow {
	cabin: TripCabin;
}

/** A year's flight costs: the row of all of its flights, then one per cabin. */
export interface YearFlightCosts {
	all: FlightCostRow;
	/** In the order of `TRIP_CABINS`, each at most once, never economy. */
	cabins: CabinCostRow[];
}

/** The totals of every flight of the history in each cabin of `TRIP_CABINS`. */
export type CabinHistoryTotals = ReadonlyMap<TripCabin, FlightTotals>;

function costRow({ pqpPerDollar, dollarsPerMile, pqpPerFlight, totals }: FlightAverages) {
	return {
		pqpPerDollarHundredths: pqpPerDollar.value,
		centsPerMile: dollarsPerMile.value,
		pqpPerFlight: pqpPerFlight.value,
		flights: totals.flights,
		priced: totals.priced,
		estimated: totals.estimated
	};
}

/**
 * The flight costs of `flights`, which MUST be the flights of one year. It throws as `flightRatios` in
 * `flight-costs.ts` does.
 */
export function yearFlightCosts(flights: readonly CostFlight[]): YearFlightCosts {
	return {
		all: costRow(flightAverages(flights)),
		cabins: cabinCosts(flights).map(({ cabin, averages }) => ({ cabin, ...costRow(averages) }))
	};
}

/**
 * The totals of each cabin's flights, of `flights`, which MUST be every flight of every year, flown and
 * booked. It throws as `flightRatios` in `flight-costs.ts` does.
 */
export function cabinHistoryTotals(flights: readonly CostFlight[]): CabinHistoryTotals {
	return new Map(
		TRIP_CABINS.map((cabin) => [
			cabin,
			flightTotals(flights.filter((each) => each.cabin === cabin))
		])
	);
}

const NO_FLIGHTS = flightTotals([]);

/**
 * `report` with its flight costs, from `yearFlights`, the flights of its year, and each cabin of its
 * trips to book with what they cost, from `history`, the totals of `cabinHistoryTotals`. It throws a
 * `RangeError` when `yearFlights` are not as many as the report's flights, and as `flightRatios` does.
 */
export function costedReport(
	report: YearReport,
	yearFlights: readonly CostFlight[],
	history: CabinHistoryTotals
): YearReport {
	const flightCosts = yearFlightCosts(yearFlights);
	if (flightCosts.all.flights !== report.totals.flights.flights) {
		throw new RangeError(
			`The ${flightCosts.all.flights} flights given are not the ${report.totals.flights.flights} of ${report.year}.`
		);
	}
	const { pace } = report;
	return {
		...report,
		pace: pace && {
			...pace,
			tiers: pace.tiers.map((tier) => ({
				...tier,
				toBook: tier.toBook && {
					...tier.toBook,
					cabins: tier.toBook.cabins.map((each) => ({
						...each,
						cost: tripsCost(each.trips, each.typicalPqp, history.get(each.cabin) ?? NO_FLIGHTS)
					}))
				}
			}))
		},
		flightCosts
	};
}
