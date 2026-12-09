// Reads the body of a bulk import, `POST .../flights/imports`, and finds the flights in it that
// repeat one another.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - The body is `{ "flights": [ ... ] }`, and each flight is read by `parseFlightJson`, exactly as
//   a `POST` of one flight is, so the two cannot drift apart. Any other key of the body MUST be
//   refused.
// - An import is all or nothing: one flight that fails refuses the whole import, and the answer
//   names every flight that failed, by its index in `flights`, with its field errors.
// - Two flights are the same flight when their departure date, flight number, origin and
//   destination are equal, after each is read into its canonical form. The airline is the
//   deployment's constant, so it is not compared.
// - This file MUST stay usable from both the client and the server, so that the import page can
//   apply the same limits and the same duplicate key before it sends anything. It MUST NOT import
//   anything from `src/lib/server/`.
import { JSON_MESSAGES, MAX_UNKNOWN_FIELDS, parseFlightJson } from './flight-json.ts';
import type { FlightFields } from './flight-rules.ts';

/**
 * The most flights one import holds. Terry's history is a few hundred flights, so it fits in one
 * import with room to spare.
 */
export const MAX_IMPORT_FLIGHTS = 1000;

/**
 * The most bytes of an import's body the API reads, 1 MiB. A flight's JSON is under 300 bytes, so
 * `MAX_IMPORT_FLIGHTS` flights fit with room for whitespace and read-only fields.
 */
export const MAX_IMPORT_BODY_BYTES = 1024 * 1024;

/** The messages for a body that is not an import. */
export const IMPORT_MESSAGES = {
	notObject: 'Send the import as a JSON object with a "flights" array.',
	notArray: 'Send the flights as a JSON array.',
	empty: 'Send at least one flight.',
	tooMany: `An import holds at most ${MAX_IMPORT_FLIGHTS} flights.`,
	unknown: 'This field is not part of an import.',
	invalidFlights: 'Some flights are not valid, so none was saved.',
	duplicates:
		'Some flights are already saved or repeat another flight in the import, so none was saved.'
} as const;

/** A flight that passed every rule, as `parseFlightJson` returns it. */
export type ImportFlight = FlightFields & { flightNumber: number };

/** A flight of the import that failed: its index in `flights`, and why. */
export interface InvalidImportFlight {
	index: number;
	/** A sentence for the whole flight. */
	detail: string;
	/** One message per field that failed, keyed by the name the flight used. */
	errors: Record<string, string>;
}

export type ImportJsonResult =
	| { ok: true; flights: ImportFlight[] }
	/** The body is not an import: `errors` is keyed by the body's own keys. */
	| { ok: false; status: 400; detail: string; errors: Record<string, string> }
	/** Some flights failed, and each is listed. */
	| { ok: false; status: 400; detail: string; invalid: InvalidImportFlight[] }
	/** The import holds more than `MAX_IMPORT_FLIGHTS` flights. */
	| { ok: false; status: 413; detail: string };

/**
 * Reads a parsed JSON body as an import. It checks the body's shape and the number of flights
 * before it reads any flight, and then reads every flight and reports every one that failed.
 */
export function parseImportJson(body: unknown): ImportJsonResult {
	if (typeof body !== 'object' || body === null || Array.isArray(body)) {
		return { ok: false, status: 400, detail: IMPORT_MESSAGES.notObject, errors: {} };
	}

	// A Map, so that a key such as `__proto__` is an ordinary entry.
	const errors = new Map<string, string>();
	let unknownCount = 0;
	for (const key of Object.keys(body)) {
		if (key === 'flights') continue;
		if (unknownCount++ < MAX_UNKNOWN_FIELDS) errors.set(key, IMPORT_MESSAGES.unknown);
	}
	const flights: unknown = Object.hasOwn(body, 'flights')
		? (body as Record<string, unknown>).flights
		: undefined;
	if (flights === undefined || flights === null) errors.set('flights', JSON_MESSAGES.required);
	else if (!Array.isArray(flights)) errors.set('flights', IMPORT_MESSAGES.notArray);
	else if (flights.length === 0) errors.set('flights', IMPORT_MESSAGES.empty);
	if (errors.size > 0 || !Array.isArray(flights)) {
		return {
			ok: false,
			status: 400,
			detail: 'The import is not valid.',
			errors: Object.fromEntries(errors)
		};
	}

	if (flights.length > MAX_IMPORT_FLIGHTS) {
		return { ok: false, status: 413, detail: IMPORT_MESSAGES.tooMany };
	}

	const valid: ImportFlight[] = [];
	const invalid: InvalidImportFlight[] = [];
	flights.forEach((flight: unknown, index) => {
		const parsed = parseFlightJson(flight);
		if (parsed.ok) valid.push(parsed.value);
		else invalid.push({ index, detail: parsed.detail, errors: parsed.errors });
	});
	if (invalid.length > 0) {
		return { ok: false, status: 400, detail: IMPORT_MESSAGES.invalidFlights, invalid };
	}
	return { ok: true, flights: valid };
}

/** The key that makes two flights the same flight: date, flight number, origin and destination. */
export function duplicateKey(flight: {
	departureDate: string;
	flightNumber: number | null;
	origin: string;
	destination: string;
}): string {
	return [flight.departureDate, flight.flightNumber, flight.origin, flight.destination].join(' ');
}

/** A flight of an import that repeats an earlier one: its index, and the earlier one's index. */
export interface RepeatedImportFlight {
	index: number;
	duplicateOf: number;
}

/**
 * Finds every flight that repeats an earlier flight of the same list, in the list's order. Each
 * names the first flight it repeats, so three of one flight give two entries that name the first.
 */
export function findRepeats(
	flights: readonly Parameters<typeof duplicateKey>[0][]
): RepeatedImportFlight[] {
	const first = new Map<string, number>();
	const repeats: RepeatedImportFlight[] = [];
	flights.forEach((flight, index) => {
		const key = duplicateKey(flight);
		const earlier = first.get(key);
		if (earlier === undefined) first.set(key, index);
		else repeats.push({ index, duplicateOf: earlier });
	});
	return repeats;
}
