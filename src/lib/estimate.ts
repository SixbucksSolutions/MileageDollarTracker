// The estimate of a year's PQP at its December 31, from the rates of the last 12 months (card #148).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - `yearEstimate` is pure: it reads no database, no clock and no file, so that a test can check it
//   against any day. Today is a parameter, as it is in `year-standing.ts`.
// - The last 12 months are the dates after the same day one year before today, through today. When
//   today is February 29, that day is February 28. `lastTwelveMonths` holds that rule, and code that
//   reads the rows of those dates MUST take its bounds from it. A caller MAY pass rows from outside
//   them, such as a booked flight, which are left out.
// - The flight rate is the PQP of the flights of the last 12 months. The activity rate is the PQP of
//   their activity rows that are not annual recurring, because PQP that comes once a year counts in
//   full in the year's current total and says nothing about a month (Terry, 2026-12-16). Each is
//   ALWAYS a twelfth of its sum a month, however little history there is (Terry, 2026-12-16).
// - In a year with United's Economy Plus subscription, the activity rate leaves out Economy Plus seat
//   purchases too, because a year with the subscription does not buy seats one at a time, and the two
//   MUST NOT both be priced in (Terry, 2026-12-17; card #159). The year has the subscription when it
//   has a row for it on any of its dates, after today included, whether or not the row is annual
//   recurring. A row of another year MUST NOT count, even one of the last 12 months. Every other
//   activity stays in the rate, such as a `Day of departure upgrade`, which is a cabin upgrade and
//   not an Economy Plus seat. `isSubscription` and `isSeatPurchase` hold the words that tell the rows.
// - Flights are projected from the latest of today, the year's latest flight, flown or booked, and
//   the December 31 before the year, to the year's December 31, so that months already booked are not
//   counted twice. Activity is projected from the later of today and the December 31 before the year.
//   So a year that has not begun never counts a month before its January 1, and a year that is over
//   has nothing left to project.
// - The months remaining are the days left over the days in the year, 365 or 366, times 12. The twelve
//   cancels the rate's twelfth, so a projected amount is exactly the sum x days left / days in the
//   year. It MUST be worked out that way, from integers in tenths of a PQP, and MUST NOT be worked out
//   from a rounded rate or from rounded months.
// - Every rounding leans toward "behind": a projected amount rounds down to a whole PQP, and the
//   months to show round down to a tenth.
// - A line is null, and MUST NOT be zero, when there is nothing to project: its sum is zero or less,
//   which a refund can cause, its amount rounds to 0 PQP, or its months round to 0.0.
// - The estimate is the current total plus the two rounded amounts, and MUST NOT be worked out a
//   second way, so that a list of the three adds up to it and the badges use the same figure. With
//   both lines null it is the current total, which MAY carry a tenth or be negative.
// - PQP is in whole tenths, in fields whose names end in `Tenths`, as `year-standing.ts` keeps it.
// - This file MUST stay usable from both the client and the server, so it MUST NOT import anything
//   from `src/lib/server/`.
import { dateParts, dayOfYear, daysInYear } from './calendar-date.ts';
import { PQP_TENTHS_PER_PQP } from './pqp-activity-rules.ts';

/** A saved flight, flown or booked, as far as the estimate needs it. */
export interface EstimateFlight {
	/** `YYYY-MM-DD`. */
	departureDate: string;
	/** Whole PQP, zero or more, as the flights table stores it. */
	pqp: number;
}

/** A PQP activity row, as far as the estimate needs it. */
export interface EstimateActivity {
	/** `YYYY-MM-DD`. */
	date: string;
	/** PQP in whole tenths. MAY be negative. */
	pqpTenths: number;
	/** The activity as United or Terry wrote it, which tells Economy Plus rows from the rest. */
	description: string;
	/** True for PQP that comes once a year, which takes no part in the rate. */
	annualRecurring: boolean;
}

/** What `yearEstimate` reads. */
export interface EstimateInput {
	/** `YYYY-MM-DD`. */
	today: string;
	/** The activity year whose December 31 is estimated. */
	year: number;
	/** The year's flown and booked flights and activity together, annual recurring rows included. */
	currentTenths: number;
	/** The latest departure date of a flight in the year, flown or booked, or null when it has none. */
	latestFlight: string | null;
	/** Flights of any year, which MUST include every one of the last 12 months. */
	flights: readonly EstimateFlight[];
	/**
	 * Activity rows of any year, which MUST include every one of the last 12 months and every one of
	 * `year`, after today included, because a subscription on any date of the year counts.
	 */
	activity: readonly EstimateActivity[];
}

/** One projected line: the PQP still expected by December 31, and the months it is expected over. */
export interface EstimateLine {
	/** In tenths, rounded down to a whole PQP, and always above zero. */
	pqpTenths: number;
	/** The months remaining in tenths of a month, rounded down, such as 35 for 3.5, and above zero. */
	monthsTenths: number;
}

/** A year's estimate. */
export interface YearEstimate {
	/** The projected flight PQP, or null when there is none to project. */
	flights: EstimateLine | null;
	/** The projected activity PQP, or null when there is none to project. */
	activity: EstimateLine | null;
	/** The estimated PQP at December 31, in tenths: the current total plus the lines above. */
	yearEndTenths: number;
}

/** `numerator / denominator` rounded down, for a numerator of 0 or more and a positive denominator. */
function floorDiv(numerator: number, denominator: number): number {
	return (numerator - (numerator % denominator)) / denominator;
}

/**
 * The bounds of the last 12 months, to compare with a row's date as text: the dates after `after`,
 * through `through`, which is `today`. `after` is the same day one year before. For February 29 it is
 * the February 29 of a common year, a date that no row has: it sorts after that year's February 28 and
 * before its March 1, so the 12 months begin after February 28, as the rule above says.
 */
export function lastTwelveMonths(today: string): { after: string; through: string } {
	const year = String(dateParts(today)[0] - 1).padStart(4, '0');
	return { after: `${year}${today.slice(4)}`, through: today };
}

/**
 * A description to compare with the words below: in lower case, with no space at its ends and one
 * between words, because Terry types rows himself.
 */
function plainWords(description: string): string {
	return description.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** True for the Economy Plus subscription, whose words United's file writes among others. */
function isSubscription(row: EstimateActivity): boolean {
	return plainWords(row.description).includes('economy plus subscription');
}

/** True for the purchase of an Economy Plus seat, whose whole description is these words. */
function isSeatPurchase(row: EstimateActivity): boolean {
	return plainWords(row.description) === 'economy plus';
}

/** The days of `year` after `date`, up to and including December 31: all of them for an earlier date. */
function daysLeft(year: number, date: string): number {
	const [dateYear] = dateParts(date);
	if (dateYear < year) return daysInYear(year);
	if (dateYear > year) return 0;
	return daysInYear(year) - dayOfYear(date);
}

/** The sum of whole numbers. It throws on any other number, so that no float enters the estimate. */
function wholeSum(values: readonly number[]): number {
	let sum = 0;
	for (const value of values) {
		if (!Number.isSafeInteger(value)) {
			throw new RangeError(`A row’s PQP ${JSON.stringify(value)} is not a whole number.`);
		}
		sum += value;
	}
	return sum;
}

/** The line that a 12 months' sum gives over the `left` days that remain of a year of `days` days. */
function line(sumTenths: number, left: number, days: number): EstimateLine | null {
	if (sumTenths <= 0) return null;
	// This is sum x left / days, rounded down to a tenth. The sum is divided before it is multiplied, and
	// its remainder is carried, which gives the same whole number as dividing the product would. No step
	// goes past the largest safe integer, however large the sum, where the product could.
	const tenths = floorDiv(sumTenths, days) * left + floorDiv((sumTenths % days) * left, days);
	const pqpTenths = floorDiv(tenths, PQP_TENTHS_PER_PQP) * PQP_TENTHS_PER_PQP;
	const monthsTenths = floorDiv(left * 12 * 10, days);
	return pqpTenths === 0 || monthsTenths === 0 ? null : { pqpTenths, monthsTenths };
}

/**
 * The estimate of a year's PQP at its December 31, as of `today`. It throws when `today` is not a real
 * date, when `latestFlight` does not fall in the year, and when a row's PQP is not a whole number.
 */
export function yearEstimate(input: EstimateInput): YearEstimate {
	const { today, year, currentTenths, latestFlight } = input;
	// `dayOfYear` throws on a date that does not exist, whatever the year.
	dayOfYear(today);
	if (latestFlight !== null && dateParts(latestFlight)[0] !== year) {
		throw new RangeError(`A flight of ${latestFlight} does not fall in ${year}.`);
	}

	const { after, through } = lastTwelveMonths(today);
	const inWindow = (date: string) => date > after && date <= through;
	const flightTenths =
		wholeSum(
			input.flights.filter((flight) => inWindow(flight.departureDate)).map((flight) => flight.pqp)
		) * PQP_TENTHS_PER_PQP;
	const subscribed = input.activity.some(
		(row) => dateParts(row.date)[0] === year && isSubscription(row)
	);
	const inActivityRate = (row: EstimateActivity) =>
		!row.annualRecurring && inWindow(row.date) && !(subscribed && isSeatPurchase(row));
	const activityTenths = wholeSum(
		input.activity.filter(inActivityRate).map((row) => row.pqpTenths)
	);

	const days = daysInYear(year);
	const flightsFrom = latestFlight !== null && latestFlight > today ? latestFlight : today;
	const flights = line(flightTenths, daysLeft(year, flightsFrom), days);
	const activity = line(activityTenths, daysLeft(year, today), days);
	return {
		flights,
		activity,
		yearEndTenths: currentTenths + (flights?.pqpTenths ?? 0) + (activity?.pqpTenths ?? 0)
	};
}
