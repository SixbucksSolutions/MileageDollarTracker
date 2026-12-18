// A ticket as the JSON API sends it, the 409 for a ticket's flights, and the reading of a ticket's id
// from a route (card #181).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - A ticket's JSON is `{ "id", "airfareCents", "flights" }`, and each of its flights is
//   `{ "id", "shareCents" }`: the flight's id and its share of the airfare in whole US cents, in the
//   order of the split, by date, then flight number, then id. The shares add up to the airfare. The
//   fields are listed here by name, so that a field added to the stored `Ticket` does not reach the
//   API unseen, and they are the contract of API version `2026-12-21`, as a flight's are.
// - Every route that takes a ticket's id MUST read it with `parseTicketId`, so that a missing or
//   malformed id is answered as a flight's is, with 404.
import { error } from '@sveltejs/kit';
import { isLowerCaseUuidV4 } from '#lib/uuid.ts';
import { problem } from './api-response.ts';
import type { FlightConflict, Ticket } from './tickets.ts';

/** The message of the 404 for a ticket that is not there or whose id is malformed. */
export const TICKET_NOT_FOUND = 'Ticket not found.';

/** Reads the route's `id` as a ticket's UUIDv4, or answers 404, by the same test as a flight's id. */
export function parseTicketId(raw: string | undefined): string {
	if (raw === undefined || !isLowerCaseUuidV4(raw)) error(404, TICKET_NOT_FOUND);
	return raw;
}

/** The JSON of one ticket. */
export function ticketJson(ticket: Ticket) {
	return {
		id: ticket.id,
		airfareCents: ticket.airfareCents,
		flights: ticket.flights.map((flight) => ({ id: flight.id, shareCents: flight.shareCents }))
	};
}

/**
 * The 409 for a ticket's body whose flights cannot all be put on it: each such flight under
 * `flightConflicts`, `{ "id", "reason" }`, where `reason` is `not-found` or `on-another-ticket`, in the
 * order the server read them. Nothing was saved.
 */
export function flightConflictProblem(conflicts: readonly FlightConflict[]): Response {
	return problem(
		409,
		'A flight of this ticket is not saved, or is on another ticket, so nothing was saved. Take it off its ticket first, or leave it out.',
		{ extensions: { flightConflicts: conflicts.map(({ id, reason }) => ({ id, reason })) } }
	);
}
