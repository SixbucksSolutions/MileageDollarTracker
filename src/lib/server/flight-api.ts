// A flight as the JSON API sends it.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// The shape is the contract of API version `2026-12-09` (see `src/lib/api.ts`): a field MUST NOT
// be renamed, removed or given another type under that date, and a new optional field MAY be
// added to it. The fields are listed here by name, so that a field added to the stored `Flight`
// does not reach the API unseen.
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
