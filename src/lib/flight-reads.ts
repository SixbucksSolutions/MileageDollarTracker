// What the flight pages read from the API: the flight list, and one flight for the edit page.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - A read MUST go through `readJson` in `api-client.ts`, with the `fetch` SvelteKit gives the
//   `load` and a path from `api.ts`, so that a failure reaches the error page.
// - `parseFlight` MUST check every field the pages use, so that an answer of another shape is a
//   502 on the error page and not a blank cell or a thrown exception in the page.
// - This file MUST stay usable from both the client and the server, so it MUST NOT import anything
//   from `src/lib/server/`. It MUST NOT import `airports.ts`, directly or through another file,
//   because the flight list MUST NOT load the airport table: it imports `flight-display.ts` and
//   `flight-format.ts`, and not `flight-form.ts` or `flight-rules.ts`.
//
// A flight is as `src/lib/server/flight-api.ts` documents it. The fields the pages use are the
// same as the stored flight's, each one by name: `id`, `departureDate`, `origin`, `destination`,
// `airline`, `flightNumber`, `cabin`, `fareClass`, `priceCents`, `currency`, `pqp`, `pqf` and
// `flownMiles`. A number is a JSON number, `pqf` is a boolean, and a value that is not known is
// null, which the list shows blank and the edit form shows empty.
import { error } from '@sveltejs/kit';
import { flightPath, flightsPath } from './api.ts';
import { readJson, type ApiFetch } from './api-client.ts';
import { flightToFormValues } from './flight-display.ts';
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
	flownMiles: number | null;
}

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
	return {
		id: text(body, 'id'),
		departureDate: text(body, 'departureDate'),
		origin: text(body, 'origin'),
		destination: text(body, 'destination'),
		airline: text(body, 'airline'),
		flightNumber: integerOrNull(body, 'flightNumber'),
		cabin: cabin as Cabin | null,
		fareClass: textOrNull(body, 'fareClass'),
		priceCents: integerOrNull(body, 'priceCents'),
		currency: text(body, 'currency'),
		pqp: integer(body, 'pqp'),
		pqf,
		flownMiles: integerOrNull(body, 'flownMiles')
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

/** What the edit page draws: the form's text for the saved flight and the flight's own currency. */
export interface EditFlightData {
	values: FlightFormValues;
	currency: string;
}

/**
 * Reads one flight for the edit page. An id that is not a lower-case UUIDv4 is the same 404 as a
 * flight that is not there, as it is on the API, and it is not sent, so that an id such as `..`
 * cannot make the request another path.
 */
export async function readEditFlight(fetchFn: ApiFetch, id: string): Promise<EditFlightData> {
	if (!isLowerCaseUuidV4(id)) error(404, FLIGHT_NOT_FOUND);
	const flight = await readJson(fetchFn, flightPath(id), {
		notFound: FLIGHT_NOT_FOUND,
		parse: parseFlight
	});
	return { values: flightToFormValues(flight), currency: flight.currency };
}
