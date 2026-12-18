// A flight as the JSON API sends it.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// The shape is the contract of API version `2026-12-10`, which every later date to
// `2026-12-21` keeps unchanged (see `src/lib/api.ts`): a field MUST NOT be renamed, removed or given
// another type under the served date, and a new optional field MAY be added to it. The fields are
// listed here by name, so that a field added to the stored `Flight` does not reach the API unseen.
// A field MUST NOT take a new value under the served date either where the pages' reader checks it
// against a list, as it does `cabin`: `2026-12-19` was set for the cabin `premium_plus` (card #168).
//
// `flightNumber` is null for a flight saved before migration 0003, which added the column. A `GET`
// shows that null, and a `POST` or `PUT` MUST carry a flight number, so a `PUT` of such a flight's
// own body is a 400 keyed `flightNumber` until a number is supplied. The form refuses an empty
// flight number as well. A later version MAY accept null, which a caller of this one does not
// notice, whereas refusing it later would break a caller, so the stricter rule is the one frozen
// under `2026-12-10` and kept under every later date to `2026-12-21`.
//
// `cabin`, `fareClass` and `priceCents` are null in an answer when they are not known. Version
// `2026-12-10` is the first that lets a write leave them out, which is why it replaced
// `2026-12-09`, under which none of them was ever null.
//
// Version `2026-12-21` gives each flight its price, its ticket and its flown miles as v1.07 works them
// out (card #181; Terry, 2026-12-18, Q1 to Q3 and Q6 on #86):
//
// - `priceCents` MUST be the flight's real price: its share of its ticket, from
//   `src/lib/ticket-split.ts`, or else its typed price above zero, or else null. A typed price of zero
//   counts as no price, so it is null here. A typed price in a currency other than `CURRENCY`, which
//   only a row saved before the currency became a constant can have, is still shown, in its
//   `currency`, so that the API never hides a saved price, though `flightPrices` does not count it.
// - `currency` is the currency of `priceCents`: `CURRENCY` for a share, because a ticket's airfare is
//   in US dollars, and the flight's own otherwise.
// - `estimatedPriceCents` MUST be the estimate, the flight's PQP in dollars, for a flight with no real
//   price and PQP above zero, and null otherwise, so that at most one of the two is a number.
// - `ticketId` is the id of the saved ticket the flight is on, or null.
// - `flownMiles` MUST be the great-circle miles between the two airports, from `src/lib/flown-miles.ts`,
//   for every flight, in place of the miles typed before v1.07, or null when an airport has no
//   coordinates. All four are read-only: a body's values are ignored (`src/lib/flight-json.ts`).
import { CURRENCY } from '#lib/deployment.ts';
import { flownMilesOf } from '#lib/flown-miles.ts';
import type { Flight } from './flights.ts';

/** The message, keyed `priceCents`, of a `PUT` that gives a price for a flight on a ticket. */
export const PRICE_ON_TICKET =
	'This flight is on a ticket, so its price comes from the ticket. Leave the price out, or take the flight off its ticket.';

/** The detail of the 409 for a `DELETE` of a flight on a ticket. */
export const DELETE_ON_TICKET =
	'This flight is on a ticket, so it cannot be deleted. Take it off its ticket, or delete the ticket, first.';

/** The real price of a flight, in hundredths of its JSON `currency`, or null when it has none. */
function realPriceCents(flight: Flight): number | null {
	if (flight.price !== null && flight.price.source !== 'estimate') return flight.price.cents;
	// A price in another currency is not counted by the split's rules, but it is still the price saved.
	if (flight.ticketId === null && flight.priceCents !== null && flight.priceCents > 0) {
		return flight.priceCents;
	}
	return null;
}

/**
 * The JSON of one flight: numbers are JSON numbers, `pqf` is a boolean and a missing value is null.
 * The price, the estimate, the ticket and the flown miles are as this file's rules say.
 */
export function flightJson(flight: Flight) {
	const priceCents = realPriceCents(flight);
	const estimate =
		priceCents === null && flight.price?.source === 'estimate' ? flight.price.cents : null;
	return {
		id: flight.id,
		departureDate: flight.departureDate,
		origin: flight.origin,
		destination: flight.destination,
		airline: flight.airline,
		flightNumber: flight.flightNumber,
		cabin: flight.cabin,
		fareClass: flight.fareClass,
		priceCents,
		currency: flight.price?.source === 'ticket' ? CURRENCY : flight.currency,
		pqp: flight.pqp,
		pqf: flight.pqf,
		flownMiles: flownMilesOf(flight),
		estimatedPriceCents: estimate,
		ticketId: flight.ticketId
	};
}
