// A flight as the JSON API sends it.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// The shape is the contract of API version `2026-12-09` (see `src/lib/api.ts`): a field MUST NOT
// be renamed, removed or given another type under that date, and a new optional field MAY be
// added to it. The fields are listed here by name, so that a field added to the stored `Flight`
// does not reach the API unseen.
//
// `flightNumber` is null for a flight saved before migration 0003, which added the column. A `GET`
// shows that null, and a `POST` or `PUT` MUST carry a flight number, so a `PUT` of such a flight's
// own body is a 400 keyed `flightNumber` until a number is supplied. The form refuses an empty
// flight number as well. A later version MAY accept null, which a caller of this one does not
// notice, whereas refusing it later would break a caller, so the stricter rule is the one frozen
// under `2026-12-09`.
//
// `cabin`, `fareClass` and `priceCents` are nullable in the table from migration 0005 on, and the
// stored `Flight` types them so. Under `2026-12-09` none of them is ever null in an answer, because
// the migration copied every row with its values and every write, from the form or the API,
// requires all three. A null in an answer is a change to the contract, so the code that first lets
// one be saved MUST serve it under a new API date.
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
