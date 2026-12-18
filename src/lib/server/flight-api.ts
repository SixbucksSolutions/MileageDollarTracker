// A flight as the JSON API sends it.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// The shape is the contract of API version `2026-12-10`, which every later date to
// `2026-12-20` keeps unchanged (see `src/lib/api.ts`): a field MUST NOT be renamed, removed or given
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
// under `2026-12-10` and kept under every later date to `2026-12-20`.
//
// `cabin`, `fareClass` and `priceCents` are null in an answer when they are not known. Version
// `2026-12-10` is the first that lets a write leave them out, which is why it replaced
// `2026-12-09`, under which none of them was ever null.
import type { Flight } from './flights.ts';

/** The JSON of one flight: numbers are JSON numbers, `pqf` is a boolean and a missing value is null. */
export function flightJson(flight: Flight) {
	return {
		id: flight.id,
		departureDate: flight.departureDate,
		origin: flight.origin,
		destination: flight.destination,
		airline: flight.airline,
		flightNumber: flight.flightNumber,
		cabin: flight.cabin,
		fareClass: flight.fareClass,
		priceCents: flight.priceCents,
		currency: flight.currency,
		pqp: flight.pqp,
		pqf: flight.pqf,
		flownMiles: flight.flownMiles
	};
}
