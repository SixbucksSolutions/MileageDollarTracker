// A ticket's airfare split across its flights by PQP, and each flight's price (card #178).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - A ticket is one base airfare, in US dollars, with its flights linked to it (Terry, 2026-12-10). The
//   airfare is in whole cents above zero, as the `tickets` table of migration 0010 keeps it.
// - The airfare is split across the ticket's flights in proportion to the PQP United posted for each,
//   and the parts MUST add up to the airfare exactly, in cents (Terry, 2026-12-10). Each share is
//   rounded down to the cent, and the cents left over are added to the last flight by date, a tie on
//   date broken by flight number, then by id. A flight with no flight number, which only a row saved
//   before migration 0003 can be, comes before one with a number on the same date.
// - A flight with zero PQP gets nothing, so the leftover goes on the last flight by that order that has
//   PQP above zero. A ticket whose flights all have zero PQP is split evenly, with the leftover on the
//   last flight.
// - The split MUST be worked out on every read and MUST NOT be stored, so that a PQP the import
//   corrects re-splits its ticket. A flight on a ticket keeps a null `price_cents`.
// - A flight's price is its share of its ticket if it is on one; else its typed price; else an
//   estimate equal to its PQP in dollars, 100 cents a PQP, marked as an estimate (Terry, 2026-12-18).
//   A real price always wins over an estimate. A typed price in a currency other than `CURRENCY`,
//   which only a row saved before the currency became a constant can have, counts as no price. A
//   typed price of zero MUST count as no price too, as it does in `flight-costs.ts`, so a flight with
//   a typed zero and PQP above zero is estimated (architect, 2026-12-18, review of #178). A flight
//   with no price and zero PQP has no price and no estimate. A share of zero, which a flight with zero
//   PQP on a ticket gets, is its share and stays a real price.
// - A flight's PQP is the whole PQP the flights table stores, so an estimate is exact in cents.
// - The arithmetic is exact: a share is worked out in `BigInt`, so that no product of an airfare and
//   a PQP is rounded as a float.
// - This file MUST stay usable from both the client and the server, so it MUST NOT import anything
//   from `src/lib/server/`.
import { CURRENCY } from './deployment.ts';

/** A flight of a ticket, as far as the split needs it. */
export interface SplitFlight {
	/** The flight's id, distinct among the ticket's flights. */
	id: string;
	/** `YYYY-MM-DD`. */
	departureDate: string;
	/** From 1 to 9999, or null for a row saved before migration 0003. */
	flightNumber: number | null;
	/** Whole PQP, zero or more, as the flights table stores it. */
	pqp: number;
}

/** Cents in a dollar, which is also the cents an estimate gives each PQP. */
export const CENTS_PER_DOLLAR = 100;

/**
 * Orders flights by date, then by flight number, a missing one first, then by id, so that the last
 * is the one that takes the leftover cents.
 */
function bySplitOrder(a: SplitFlight, b: SplitFlight): number {
	if (a.departureDate !== b.departureDate) return a.departureDate < b.departureDate ? -1 : 1;
	if (a.flightNumber !== b.flightNumber) {
		if (a.flightNumber === null) return -1;
		if (b.flightNumber === null) return 1;
		return a.flightNumber - b.flightNumber;
	}
	if (a.id === b.id) return 0;
	return a.id < b.id ? -1 : 1;
}

/**
 * Splits `airfareCents` across `flights` by their PQP, as this file's rules say, and gives each
 * flight's share in cents, keyed by its id. The shares add up to `airfareCents` exactly. No flights
 * give an empty map.
 *
 * Throws a `RangeError` when the airfare is not a whole number of cents above zero, when a PQP is not
 * a whole number of zero or more, or when two flights have the same id, because the database's
 * CHECKs refuse each of them and a split of such values would be wrong.
 */
export function splitAirfare(
	airfareCents: number,
	flights: readonly SplitFlight[]
): Map<string, number> {
	if (!Number.isSafeInteger(airfareCents) || airfareCents <= 0) {
		throw new RangeError("A ticket's airfare MUST be a whole number of cents above zero.");
	}
	const ids = new Set<string>();
	for (const flight of flights) {
		if (!Number.isSafeInteger(flight.pqp) || flight.pqp < 0) {
			throw new RangeError("A flight's PQP MUST be a whole number of zero or more.");
		}
		if (ids.has(flight.id)) throw new RangeError('A ticket MUST NOT hold one flight twice.');
		ids.add(flight.id);
	}
	const shares = new Map<string, number>();
	if (flights.length === 0) return shares;

	const ordered = [...flights].sort(bySplitOrder);
	const airfare = BigInt(airfareCents);
	const totalPqp = ordered.reduce((sum, flight) => sum + BigInt(flight.pqp), 0n);
	// With no PQP on any flight, every flight weighs the same.
	const weight = (flight: SplitFlight) => (totalPqp > 0n ? BigInt(flight.pqp) : 1n);
	const totalWeight = totalPqp > 0n ? totalPqp : BigInt(ordered.length);

	let given = 0n;
	for (const flight of ordered) {
		const share = (airfare * weight(flight)) / totalWeight;
		given += share;
		shares.set(flight.id, Number(share));
	}
	// The last flight that weighs anything takes the leftover, so a flight with zero PQP gets nothing.
	const last = ordered.findLast((flight) => weight(flight) > 0n)!;
	shares.set(last.id, Number(BigInt(shares.get(last.id)!) + airfare - given));
	return shares;
}

/** Where a flight's price comes from. */
export type PriceSource = 'ticket' | 'typed' | 'estimate';

/**
 * A flight's price in whole US cents, and where it comes from: its share of its ticket, its typed
 * price, or an estimate from its PQP. Only `estimate` is an estimate.
 */
export interface FlightPrice {
	cents: number;
	source: PriceSource;
}

/** A flight as far as its price needs it. */
export interface PriceFlight extends SplitFlight {
	/** The id of the ticket the flight is on, or null when it is on none. */
	ticketId: string | null;
	/**
	 * The airfare of that ticket in cents, or null when the flight is on no ticket or its ticket is
	 * not saved, which counts as no ticket.
	 */
	ticketAirfareCents: number | null;
	/** The typed price in hundredths of `currency`, or null when none is typed. */
	priceCents: number | null;
	/** The currency of the typed price, as the flight is read. */
	currency: string;
}

/** An estimate of a flight's price from its PQP, or null for zero PQP. */
export function estimatedPrice(pqp: number): FlightPrice | null {
	return pqp > 0 ? { cents: pqp * CENTS_PER_DOLLAR, source: 'estimate' } : null;
}

/**
 * Each flight's price, keyed by its id, as this file's rules say: its share of its ticket, else its
 * typed price in US dollars above zero, else an estimate from its PQP, else null.
 *
 * `flights` MUST hold every flight of each ticket that any of them is on, because a share is worked
 * out over all of a ticket's flights. A flight whose ticket gives two airfares is a caller's error,
 * and throws a `RangeError`, as `splitAirfare` throws on its own.
 */
export function flightPrices(flights: readonly PriceFlight[]): Map<string, FlightPrice | null> {
	const tickets = new Map<string, { airfareCents: number; flights: PriceFlight[] }>();
	for (const flight of flights) {
		if (flight.ticketId === null || flight.ticketAirfareCents === null) continue;
		const ticket = tickets.get(flight.ticketId);
		if (ticket === undefined) {
			tickets.set(flight.ticketId, {
				airfareCents: flight.ticketAirfareCents,
				flights: [flight]
			});
		} else if (ticket.airfareCents !== flight.ticketAirfareCents) {
			throw new RangeError('The flights of one ticket MUST have the same airfare.');
		} else {
			ticket.flights.push(flight);
		}
	}
	const shares = new Map<string, number>();
	for (const ticket of tickets.values()) {
		for (const [id, cents] of splitAirfare(ticket.airfareCents, ticket.flights)) {
			shares.set(id, cents);
		}
	}

	const prices = new Map<string, FlightPrice | null>();
	for (const flight of flights) {
		const share = shares.get(flight.id);
		if (share !== undefined) {
			prices.set(flight.id, { cents: share, source: 'ticket' });
		} else if (
			flight.priceCents !== null &&
			flight.priceCents > 0 &&
			flight.currency === CURRENCY
		) {
			prices.set(flight.id, { cents: flight.priceCents, source: 'typed' });
		} else {
			prices.set(flight.id, estimatedPrice(flight.pqp));
		}
	}
	return prices;
}
