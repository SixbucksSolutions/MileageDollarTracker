// What the flight pages read from the API: the flight list, and one flight for the edit page.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - A read MUST go through `readJson` in `api-client.ts`, with the `fetch` SvelteKit gives the
//   `load` and a path from `api.ts`, so that a failure reaches the error page.
// - A flight's page MUST read its ticket, when it has one, with one more read, `GET` of the ticket, for
//   the link `Set by its ticket: $1,284.50, 2 flights` (card #185). The flight list MUST NOT read the
//   tickets: it works each ticket's airfare and number of flights out from the flights it has.
// - `parseFlight` MUST check every field the pages use, so that an answer of another shape is a
//   502 on the error page and not a blank cell or a thrown exception in the page.
// - This file MUST stay usable from both the client and the server, so it MUST NOT import anything
//   from `src/lib/server/`. It MUST NOT import `airports.ts`, directly or through another file,
//   because the flight list MUST NOT load the airport table: it imports `flight-display.ts` and
//   `flight-format.ts`, and not `flight-form.ts` or `flight-rules.ts`.
//
// A flight is as `src/lib/server/flight-api.ts` documents it. The fields the pages use are, each one
// by name: `id`, `departureDate`, `origin`, `destination`, `airline`, `flightNumber`, `cabin`,
// `fareClass`, `priceCents`, `currency`, `pqp`, `pqf`, `flownMiles`, `estimatedPriceCents` and
// `ticketId`. A number is a JSON number, `pqf` is a boolean, and a value that is not known is null,
// which the list shows blank and the edit form shows empty.
//
// `parseFlight` MUST check the rules of v1.07's fields (card #181) as well as their types, so that an
// answer that breaks them is refused and not drawn: `priceCents` is a real price of zero or more, or
// null; `estimatedPriceCents` is an estimate above zero, or null, and is null whenever `priceCents` is
// not; `ticketId` is a lower-case UUIDv4 or null, and a flight on a ticket has its share as its price
// and no estimate; and `flownMiles` is a whole number of zero or more, or null.
import { error } from '@sveltejs/kit';
import { flightPath, flightsPath, ticketPath } from './api.ts';
import { readJson, type ApiFetch } from './api-client.ts';
import {
	flightToFormValues,
	formatTicket,
	ratiosOfFlight,
	type TicketSummary
} from './flight-display.ts';
import { CABINS, type Cabin } from './flight-format.ts';
import type { FlightFormValues } from './flight-form.ts';
import { isLowerCaseUuidV4 } from './uuid.ts';

/** One flight as the pages use it, which is what the API sends. */
export interface ReadFlight {
	id: string;
	departureDate: string;
	origin: string;
	destination: string;
	airline: string;
	flightNumber: number | null;
	cabin: Cabin | null;
	fareClass: string | null;
	priceCents: number | null;
	currency: string;
	pqp: number;
	pqf: boolean;
	/** The great-circle miles between the airports, or null when an airport has no coordinates. */
	flownMiles: number | null;
	/** The estimate of a flight with no real price, its PQP in dollars, in cents, or null. */
	estimatedPriceCents: number | null;
	/** The id of the ticket the flight is on, or null. */
	ticketId: string | null;
}

/**
 * The fields of a flight that its delete dialog shows, which a flight as the pages read it and a
 * stored flight both have.
 */
export type FlightSummary = Pick<
	ReadFlight,
	'id' | 'departureDate' | 'origin' | 'destination' | 'airline' | 'flightNumber'
>;

/** The message of the edit page's 404, for a flight that is not there and for an id that cannot be one. */
export const FLIGHT_NOT_FOUND = 'Flight not found.';

const CABIN_VALUES: readonly string[] = CABINS.map((cabin) => cabin.value);

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(record: Record<string, unknown>, key: string): string {
	const value = record[key];
	if (typeof value !== 'string') throw new TypeError(`${key} is not text`);
	return value;
}

function textOrNull(record: Record<string, unknown>, key: string): string | null {
	return record[key] === null ? null : text(record, key);
}

function integer(record: Record<string, unknown>, key: string): number {
	const value = record[key];
	if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
		throw new TypeError(`${key} is not a whole number`);
	}
	return value;
}

function integerOrNull(record: Record<string, unknown>, key: string): number | null {
	return record[key] === null ? null : integer(record, key);
}

/** A whole number of `min` or more, or null. */
function atLeastOrNull(record: Record<string, unknown>, key: string, min: number): number | null {
	const value = integerOrNull(record, key);
	if (value !== null && value < min) throw new TypeError(`${key} is below ${min}`);
	return value;
}

/**
 * Reads one flight from the API's JSON, and throws a `TypeError` when a field is missing or has
 * another type. `readJson` turns that into the unexpected-answer error. A key the API adds later
 * is ignored, because the contract lets it add an optional one.
 */
export function parseFlight(body: unknown): ReadFlight {
	if (!isRecord(body)) throw new TypeError('A flight is not an object');
	const cabin = textOrNull(body, 'cabin');
	if (cabin !== null && !CABIN_VALUES.includes(cabin)) throw new TypeError('cabin is not known');
	const pqf = body.pqf;
	if (typeof pqf !== 'boolean') throw new TypeError('pqf is not true or false');
	const priceCents = atLeastOrNull(body, 'priceCents', 0);
	const estimatedPriceCents = atLeastOrNull(body, 'estimatedPriceCents', 1);
	if (priceCents !== null && estimatedPriceCents !== null) {
		throw new TypeError('A flight has both a price and an estimate');
	}
	const ticketId = textOrNull(body, 'ticketId');
	if (ticketId !== null) {
		if (!isLowerCaseUuidV4(ticketId)) throw new TypeError('ticketId is not a lower-case UUIDv4');
		if (priceCents === null) throw new TypeError('A flight on a ticket has no share');
	}
	return {
		id: text(body, 'id'),
		departureDate: text(body, 'departureDate'),
		origin: text(body, 'origin'),
		destination: text(body, 'destination'),
		airline: text(body, 'airline'),
		flightNumber: integerOrNull(body, 'flightNumber'),
		cabin: cabin as Cabin | null,
		fareClass: textOrNull(body, 'fareClass'),
		priceCents,
		currency: text(body, 'currency'),
		pqp: integer(body, 'pqp'),
		pqf,
		flownMiles: atLeastOrNull(body, 'flownMiles', 0),
		estimatedPriceCents,
		ticketId
	};
}

/** Reads the flight list from the API's JSON, which is an array of flights. */
export function parseFlights(body: unknown): ReadFlight[] {
	if (!Array.isArray(body)) throw new TypeError('The flight list is not an array');
	return body.map(parseFlight);
}

/** Reads every flight, in the API's order: the newest departure first, then the most recently saved. */
export function readFlights(fetchFn: ApiFetch): Promise<ReadFlight[]> {
	return readJson(fetchFn, flightsPath(), { parse: parseFlights });
}

/**
 * The ticket a flight is on, as the flight's page names it: its id, its airfare and the number of its
 * flights, which `GET` of the ticket gives as the shares of its flights. The page links to it by `id`.
 */
export interface FlightTicket extends TicketSummary {
	id: string;
	/** The ticket as the page names it, such as `$1,284.50, 2 flights`. */
	label: string;
}

/**
 * Reads one ticket from the API's JSON, for the link on a flight's page: `{ "id", "airfareCents",
 * "flights" }`, each flight `{ "id", "shareCents" }`. It throws a `TypeError` when a field is missing or
 * has another type, or the airfare is not above zero, and `readJson` turns that into the
 * unexpected-answer error.
 */
export function parseFlightTicket(body: unknown): FlightTicket {
	if (!isRecord(body)) throw new TypeError('A ticket is not an object');
	const id = text(body, 'id');
	if (!isLowerCaseUuidV4(id)) throw new TypeError('A ticket’s id is not a lower-case UUIDv4');
	const airfareCents = integer(body, 'airfareCents');
	if (airfareCents < 1) throw new TypeError('airfareCents is below 1');
	const flights = body.flights;
	if (!Array.isArray(flights) || flights.length === 0) {
		throw new TypeError('A ticket has no flights');
	}
	for (const flight of flights) {
		if (!isRecord(flight)) throw new TypeError('A ticket’s flight is not an object');
		text(flight, 'id');
		if (integer(flight, 'shareCents') < 0) throw new TypeError('shareCents is below 0');
	}
	return {
		id,
		airfareCents,
		flights: flights.length,
		label: formatTicket(airfareCents, flights.length)
	};
}

/** The ratios a flight's page shows, each null where nothing is behind it. */
export interface EditFlightRatios {
	flownMiles: number | null;
	pqpPerDollarHundredths: number | null;
	centsPerMile: number | null;
}

/**
 * What the edit page draws: the form's text for the saved flight and the flight's own currency, the
 * ticket the flight is on or null, and the flight's ratios. The estimate of a flight with no real
 * price is not in `values`, so that the form never fills the price with it.
 */
export interface EditFlightData {
	values: FlightFormValues;
	currency: string;
	ticket: FlightTicket | null;
	ratios: EditFlightRatios;
}

/**
 * Reads one flight for the edit page, and its ticket with a second read when it is on one. An id that
 * is not a lower-case UUIDv4 is the same 404 as a flight that is not there, as it is on the API, and
 * it is not sent, so that an id such as `..` cannot make the request another path.
 */
export async function readEditFlight(fetchFn: ApiFetch, id: string): Promise<EditFlightData> {
	if (!isLowerCaseUuidV4(id)) error(404, FLIGHT_NOT_FOUND);
	const flight = await readJson(fetchFn, flightPath(id), {
		notFound: FLIGHT_NOT_FOUND,
		parse: parseFlight
	});
	const ticket =
		flight.ticketId === null
			? null
			: await readJson(fetchFn, ticketPath(flight.ticketId), {
					notFound: 'Ticket not found.',
					parse: parseFlightTicket
				});
	const { pqpPerDollarHundredths, centsPerMile } = ratiosOfFlight(flight);
	return {
		values: flightToFormValues(flight),
		currency: flight.currency,
		ticket,
		ratios: { flownMiles: flight.flownMiles, pqpPerDollarHundredths, centsPerMile }
	};
}
