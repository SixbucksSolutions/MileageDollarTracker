// The trips in Terry's flights, and the typical PQP of a past trip in each cabin (card #162).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - Everything here is pure: it reads no database, no clock and no file. Today is a parameter, as it is
//   in `estimate.ts`.
// - A caller MUST pass every flight of every year, flown and booked, because home and the trips are
//   worked out from all of them. The order in which it passes them MUST NOT change the result.
// - Home is the airport that the most flights leave from. On a tie it is the one that the most flights
//   reach, then the first in the alphabet. An airport that he flies from MUST NOT be written in the
//   code, because the repository is public.
// - A trip runs from a flight that leaves home until a flight reaches home (Terry, 2026-12-17: "Home to
//   home"). So a flight starts a new trip when it leaves home, when the flight before it reached home,
//   or when it leaves from another airport than the flight before it reached and more than 21 days
//   after it. Without the last, a trip that came home on another airline would take in a later flight
//   that has nothing to do with it. A trip with no way back, or with no way out, has the flights it has.
// - Flights have a date and no time, so `dayOrder` puts the flights of one date in order, starting from
//   where the last flight of the date before arrived. Of all the orders it takes the one with, in turn:
//   1. The fewest breaks. A break is a flight that does not leave from where the one before it arrived.
//   2. A last flight that reaches an airport which some flight of the next date leaves from. The next
//      date is the next one that has a flight, booked or flown, however long after. So a way back is
//      not cut off from its trip by a flight that reached home on the date of the way out.
//   3. The fewest breaks right after a flight that reached home, because each one starts a trip that
//      has no way out. So a flight that cannot be joined to the others goes before the way home.
//   4. The first difference, flight by flight, decided for a flight with no break, then for one that
//      leaves home, then by origin, destination, cabin and PQP. So a loop on one date that neither the
//      date before nor the next one settles starts at home. Flights that are the same in all of these
//      are interchangeable, so nothing is left for the order of the input to decide.
// - The dates are put in order one after another, and not all together. Where a date has a break, the
//   second rule looks no further than the next date, and that date MAY still begin with another flight
//   than the one that the rule saw. So the breaks over the whole history can be more than the fewest
//   possible. Where several orders do as well, nothing in the flights says which one was flown, and
//   the rules choose one.
// - The search for the order of a date is exact, and no chain is taken that strands a flight another
//   order would use. Its cost doubles with each flight of a date, so a date with more than
//   `EXACT_ORDER_LIMIT` flights, which nobody flies, takes the fourth rule alone: it does not look at
//   the next date, and MAY have more breaks than it needs.
// - Only a past trip counts: one whose every flight is dated today or earlier. Booked flights take part
//   in the grouping, so that a trip under way is not counted as a short one. A trip with 0 PQP in all,
//   such as one on miles, does not count.
// - A trip's cabin is the best one on any of its flights, in the order `economy`, `premium_economy`,
//   `premium_plus`, `first`, `business`, which are Economy, Economy Plus, Premium Plus, First and Polaris
//   (card #168). This is not the order of `CABINS` in `flight-format.ts`, which is the form's. A trip
//   with no cabin on any flight does not count.
// - A cabin's typical PQP is the median of its trips' PQP. With an even number of trips it is halfway
//   between the middle two, rounded down to a whole PQP, toward "behind". One trip is enough. A cabin
//   with no trip is left out, and MUST NOT be given as zero. No typical PQP is ever 0, because every
//   trip that counts has at least 1.
// - Economy MUST NOT be given (Terry, 2026-12-17: "I legit never fly it anymore").
// - This file MUST stay usable from both the client and the server, so it MUST NOT import anything
//   from `src/lib/server/`.
import { dateParts, dayOfYear, daysInYear } from './calendar-date.ts';
import type { Cabin } from './flight-format.ts';

/** A saved flight, flown or booked, as far as the trips need it. */
export interface TripFlight {
	/** `YYYY-MM-DD`. */
	departureDate: string;
	/** A three-letter airport code in capitals, as the flights table stores it. */
	origin: string;
	/** As `origin`, and never the same airport. */
	destination: string;
	/** Null when none was entered. */
	cabin: Cabin | null;
	/** Whole PQP, zero or more, as the flights table stores it. */
	pqp: number;
}

/** The cabins from the least to the best, for a trip's best cabin. */
const CABINS_BY_RANK = ['economy', 'premium_economy', 'premium_plus', 'first', 'business'] as const;

/** A cabin that a typical PQP is given for. */
export type TripCabin = Exclude<Cabin, 'economy'>;

/** The cabins that a typical PQP is given for, in the order it is given in. */
export const TRIP_CABINS: readonly TripCabin[] = [
	'premium_economy',
	'premium_plus',
	'first',
	'business'
];

/** The typical PQP of a past trip in one cabin. */
export interface TypicalTrip {
	cabin: TripCabin;
	/** Whole PQP, not tenths, and always above zero. */
	typicalPqp: number;
}

/** A flight that leaves from a new airport more than this many days after the last starts a trip. */
const LONGEST_GAP_DAYS = 21;

/** The most flights of one date whose order is searched for exactly. */
const EXACT_ORDER_LIMIT = 8;

/** The rank of a cabin, from 0 for economy up, and -1 for none. It throws on any other cabin. */
function cabinRank(cabin: Cabin | null): number {
	if (cabin === null) return -1;
	const rank = CABINS_BY_RANK.indexOf(cabin);
	if (rank === -1) throw new RangeError(`${JSON.stringify(cabin)} is not a cabin.`);
	return rank;
}

/** The days from one date to a later one. */
function daysBetween(from: string, to: string): number {
	let days = dayOfYear(to) - dayOfYear(from);
	const [toYear] = dateParts(to);
	for (let [year] = dateParts(from); year < toYear; year += 1) days += daysInYear(year);
	return days;
}

function compareText(a: string, b: string): number {
	return a === b ? 0 : a < b ? -1 : 1;
}

/** The airport that the rule above calls home, or null when there are no flights. */
function homeAirport(flights: readonly TripFlight[]): string | null {
	const airports = new Map<string, { leave: number; reach: number }>();
	const counts = (airport: string) => {
		let entry = airports.get(airport);
		if (!entry) airports.set(airport, (entry = { leave: 0, reach: 0 }));
		return entry;
	};
	for (const { origin, destination } of flights) {
		counts(origin).leave += 1;
		counts(destination).reach += 1;
	}
	const [home] = [...airports].sort(
		([codeA, a], [codeB, b]) => b.leave - a.leave || b.reach - a.reach || compareText(codeA, codeB)
	);
	return home?.[0] ?? null;
}

/**
 * The flights of one date in the order that the rules above give. `from` is where the flight before
 * them arrived, or null when there is none, and `next` is the flights of the next date, if any.
 */
function dayOrder(
	flights: readonly TripFlight[],
	from: string | null,
	next: readonly TripFlight[],
	home: string
): TripFlight[] {
	if (flights.length === 1) return [...flights];
	// The fourth rule, apart from the breaks: of two flights that do as well, the earlier here goes first.
	const sorted = flights.toSorted(
		(a, b) =>
			Number(b.origin === home) - Number(a.origin === home) ||
			compareText(a.origin, b.origin) ||
			compareText(a.destination, b.destination) ||
			cabinRank(a.cabin) - cabinRank(b.cabin) ||
			a.pqp - b.pqp
	);
	return sorted.length > EXACT_ORDER_LIMIT
		? orderOfMany(sorted, from)
		: orderOfFew(sorted, from, new Set(next.map((flight) => flight.origin)), home);
}

/** The order of more flights than `EXACT_ORDER_LIMIT`: each time the first that is joined, or the first. */
function orderOfMany(sorted: readonly TripFlight[], from: string | null): TripFlight[] {
	const left = [...sorted];
	const order: TripFlight[] = [];
	for (let at = from; left.length > 0; at = order[order.length - 1].destination) {
		const joined = left.findIndex((flight) => flight.origin === at);
		order.push(...left.splice(Math.max(joined, 0), 1));
	}
	return order;
}

/** The order of up to `EXACT_ORDER_LIMIT` flights, by all four rules. `onward` is where the next date leaves from. */
function orderOfFew(
	sorted: readonly TripFlight[],
	from: string | null,
	onward: ReadonlySet<string>,
	home: string
): TripFlight[] {
	/** The cost of the best order of some of the flights, and the one it begins with. */
	interface Step {
		cost: number;
		/** True when the flight has no break before it. */
		joined: boolean;
		/** The flight's position in `sorted`, or -1 when none is left. */
		next: number;
	}
	// An end that the next date does not leave from costs more than every break after home that the date
	// can have, and one break costs more than both together.
	const endCost = sorted.length + 1;
	const breakCost = 2 * endCost;
	const known = new Map<number, Step>();

	/** The best step with the flights in the bits of `left` to go, after `last`, or -1 for `from`. */
	const step = (left: number, last: number): Step => {
		const at = last === -1 ? from : sorted[last].destination;
		if (left === 0) {
			return { cost: at !== null && onward.has(at) ? 0 : endCost, joined: true, next: -1 };
		}
		const key = left * (sorted.length + 1) + last + 1;
		const found = known.get(key);
		if (found) return found;
		let best: Step = { cost: Infinity, joined: false, next: -1 };
		for (let next = 0; next < sorted.length; next += 1) {
			if ((left & (1 << next)) === 0) continue;
			const joined = sorted[next].origin === at;
			const cost =
				(joined ? 0 : breakCost + Number(at === home)) + step(left & ~(1 << next), next).cost;
			if (cost < best.cost || (cost === best.cost && joined && !best.joined)) {
				best = { cost, joined, next };
			}
		}
		known.set(key, best);
		return best;
	};

	const order: TripFlight[] = [];
	let left = (1 << sorted.length) - 1;
	for (let last = -1; left !== 0; left &= ~(1 << last)) {
		last = step(left, last).next;
		order.push(sorted[last]);
	}
	return order;
}

/**
 * Every trip in the flights, the trips and the flights of each in the order flown. It throws when a
 * flight's date is not a real date.
 */
export function flightTrips(flights: readonly TripFlight[]): TripFlight[][] {
	const home = homeAirport(flights);
	if (home === null) return [];
	const byDate = Map.groupBy(flights, (flight) => flight.departureDate);
	const dates = [...byDate].sort(([a], [b]) => compareText(a, b));
	const order: TripFlight[] = [];
	for (const [index, [date, ofDate]] of dates.entries()) {
		// `dayOfYear` throws on a date that does not exist.
		dayOfYear(date);
		const [, next = []] = dates.at(index + 1) ?? [];
		order.push(...dayOrder(ofDate, order.at(-1)?.destination ?? null, next, home));
	}

	const trips: TripFlight[][] = [];
	for (const [index, flight] of order.entries()) {
		const before = index === 0 ? null : order[index - 1];
		const starts =
			before === null ||
			flight.origin === home ||
			before.destination === home ||
			(flight.origin !== before.destination &&
				daysBetween(before.departureDate, flight.departureDate) > LONGEST_GAP_DAYS);
		if (starts) trips.push([flight]);
		else trips[trips.length - 1].push(flight);
	}
	return trips;
}

/** The median of whole numbers, of which there is at least one, rounded down. */
function medianDown(values: readonly number[]): number {
	const sorted = values.toSorted((a, b) => a - b);
	const lower = sorted[Math.floor((sorted.length - 1) / 2)];
	const upper = sorted[Math.floor(sorted.length / 2)];
	return lower + Math.floor((upper - lower) / 2);
}

/**
 * The typical PQP of a past trip in each cabin, as of `today`, in the order of `TRIP_CABINS`. A cabin
 * with no past trip is left out. `flights` MUST be every flight, flown and booked. It throws when `today` or a flight's date is not a real date, when a flight's PQP is not a whole
 * number of zero or more, and when its cabin is not one of the app's.
 */
export function typicalTrips(today: string, flights: readonly TripFlight[]): TypicalTrip[] {
	// `dayOfYear` throws on a date that does not exist.
	dayOfYear(today);
	for (const { pqp } of flights) {
		if (!Number.isSafeInteger(pqp) || pqp < 0) {
			throw new RangeError(
				`A flight’s PQP ${JSON.stringify(pqp)} is not a whole number of zero or more.`
			);
		}
	}

	/** The PQP of each past trip with any, by the rank of its cabin, those with none and economy included. */
	const pqpByRank = new Map<number, number[]>();
	for (const trip of flightTrips(flights)) {
		const rank = Math.max(...trip.map((flight) => cabinRank(flight.cabin)));
		const pqp = trip.reduce((sum, flight) => sum + flight.pqp, 0);
		if (trip.some((flight) => flight.departureDate > today) || pqp === 0) continue;
		const others = pqpByRank.get(rank);
		if (others) others.push(pqp);
		else pqpByRank.set(rank, [pqp]);
	}
	return TRIP_CABINS.flatMap((cabin) => {
		const pqp = pqpByRank.get(cabinRank(cabin));
		return pqp ? [{ cabin, typicalPqp: medianDown(pqp) }] : [];
	});
}
