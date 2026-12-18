// What the ticket pages read from the API: the flights a ticket can hold, and for the edit page the
// ticket itself (card #184, epic v1.07).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - A read MUST go through `readJson` in `api-client.ts`, with the `fetch` SvelteKit gives the `load`
//   and a path from `api.ts`, so that a failure reaches the error page.
// - `parseTicket` MUST check every field the pages use, so that an answer of another shape is a 502 on
//   the error page and not a blank cell or a thrown exception in the page.
// - A ticket is as `src/lib/server/ticket-api.ts` documents it: `{ "id", "airfareCents", "flights" }`,
//   and each flight of it `{ "id", "shareCents" }`.
// - The picker MUST offer the flights that have no ticket, and on the edit page also the ticket's own,
//   and no flight that is on another ticket, because the API refuses such a flight with a 409.
// - This file MUST stay usable from both the client and the server, so it MUST NOT import anything
//   from `src/lib/server/`. It MUST NOT import `airports.ts`, directly or through another file.
import { error } from '@sveltejs/kit';
import { ticketPath } from './api.ts';
import { readJson, type ApiFetch } from './api-client.ts';
import { readFlights, type ReadFlight } from './flight-reads.ts';
import { isLowerCaseUuidV4 } from './uuid.ts';

/** The message of the edit page's 404, for a ticket that is not there and for an id that cannot be one. */
export const TICKET_NOT_FOUND = 'Ticket not found.';

/** One ticket as the pages use it, which is what the API sends. */
export interface ReadTicket {
	id: string;
	airfareCents: number;
	/** Each flight's id and its share of the airfare in cents, in the order of the split. */
	flights: { id: string; shareCents: number }[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function safeInteger(record: Record<string, unknown>, key: string, min: number): number {
	const value = record[key];
	if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min) {
		throw new TypeError(`${key} is not a whole number of ${min} or more`);
	}
	return value;
}

/**
 * Reads one ticket from the API's JSON, and throws a `TypeError` when a field is missing or has
 * another type. `readJson` turns that into the unexpected-answer error. A key the API adds later is
 * ignored, because the contract lets it add an optional one.
 */
export function parseTicket(body: unknown): ReadTicket {
	if (!isRecord(body)) throw new TypeError('A ticket is not an object');
	const id = body.id;
	if (typeof id !== 'string' || !isLowerCaseUuidV4(id)) {
		throw new TypeError('id is not a lower-case UUIDv4');
	}
	const flights = body.flights;
	if (!Array.isArray(flights)) throw new TypeError('flights is not an array');
	return {
		id,
		airfareCents: safeInteger(body, 'airfareCents', 1),
		flights: flights.map((flight): { id: string; shareCents: number } => {
			if (!isRecord(flight) || typeof flight.id !== 'string') {
				throw new TypeError('A flight of a ticket has no id');
			}
			return { id: flight.id, shareCents: safeInteger(flight, 'shareCents', 0) };
		})
	};
}

/**
 * The flights the picker offers: those on no ticket, and those on `ticketId`, in the order given,
 * which is the API's, the newest departure first. `ticketId` is null for a ticket not yet made.
 */
export function pickableFlights(
	flights: readonly ReadFlight[],
	ticketId: string | null
): ReadFlight[] {
	return flights.filter((flight) => flight.ticketId === null || flight.ticketId === ticketId);
}

/** What the new ticket page draws. */
export interface NewTicketData {
	/** The flights that have no ticket yet. */
	flights: ReadFlight[];
}

/** Reads the flights for the new ticket page. */
export async function readNewTicket(fetchFn: ApiFetch): Promise<NewTicketData> {
	return { flights: pickableFlights(await readFlights(fetchFn), null) };
}

/** What the edit page draws. */
export interface EditTicketData {
	ticket: ReadTicket;
	/** The ticket's own flights and those that have no ticket. */
	flights: ReadFlight[];
}

/**
 * Reads one ticket and the flights for the edit page. An id that is not a lower-case UUIDv4 is the
 * same 404 as a ticket that is not there, as it is on the API, and it is not sent, so that an id such
 * as `..` cannot make the request another path.
 */
export async function readEditTicket(fetchFn: ApiFetch, id: string): Promise<EditTicketData> {
	if (!isLowerCaseUuidV4(id)) error(404, TICKET_NOT_FOUND);
	const [ticket, flights] = await Promise.all([
		readJson(fetchFn, ticketPath(id), { notFound: TICKET_NOT_FOUND, parse: parseTicket }),
		readFlights(fetchFn)
	]);
	return { ticket, flights: pickableFlights(flights, ticket.id) };
}
