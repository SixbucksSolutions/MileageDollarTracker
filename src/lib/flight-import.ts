// Reads the body of a bulk import, `POST .../flights/imports`, and finds the flights and the PQP
// activity rows in it that repeat one another.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - The body is `{ "flights": [ ... ], "activity": [ ... ], "updates": [ ... ] }`. Each flight is
//   read by `parseFlightJson`, exactly as a `POST` of one flight is, and each activity row by
//   `parsePqpActivityJson`, exactly as a `POST` of one row is, so that neither can drift apart.
//   Any other key of the body MUST be refused.
// - `flights` is required and MAY be empty. `activity` and `updates` are optional, and a missing or
//   `null` one is an empty list, so that a body that was valid before either existed still is.
//   Together the three MUST hold at least one item and at most `MAX_IMPORT_ITEMS`.
// - Each update corrects a saved flight's PQP and PQF (card #66): `{ "id", "pqp", "pqf",
//   "previousPqp", "previousPqf" }`, the saved flight's id, the values to save, and the saved values
//   the caller read when it chose to send the update. `pqp` and `previousPqp` MUST pass the flight
//   rules' `checkPqp`, `pqf` and `previousPqf` MUST be JSON booleans, as a flight's are, and `id`
//   MUST be a lower-case UUIDv4. Every key is required, any other key MUST be refused, and so MUST
//   an id that an earlier update of the body already names, because a flight is corrected once.
//   The rule that uses the previous values is in `src/lib/server/flights.ts`.
// - An import is all or nothing: one item that fails refuses the whole import, and the answer
//   names every item that failed, by its index in its own list, with its field errors.
// - Two flights are the same flight when their departure date, flight number, origin and
//   destination are equal, after each is read into its canonical form. The airline is the
//   deployment's constant, so it is not compared.
// - Two activity rows are copies of one key when their date, description and PQP are equal, after
//   each is read into its canonical form: the description trimmed and the PQP in tenths. The PQF and
//   `annualRecurring` are not compared, so a file's row is a copy of a saved row that Terry has
//   marked, and the import leaves that row and its mark alone (card #149). Copies in one body MUST
//   NOT be treated as duplicates of each other, because United's file can hold two real purchases
//   that look alike (Terry, 2026-12-10: "Save every copy"). Each activity row MAY carry
//   `savedCopies`, the number of saved rows of its key that the caller counted when it chose what to
//   send, a whole number from 0 to `MAX_SAVED_COPIES`; a missing or `null` one is 0. Every copy of a
//   key in one body MUST carry the same `savedCopies`, and a copy that differs from the first copy's
//   is invalid. `savedCopies` is read here and removed before the row is read by
//   `parsePqpActivityJson`, which refuses any key that is not a field of a row. The rule that uses
//   it is in `src/lib/server/pqp-activity.ts`.
// - This file MUST stay usable from both the client and the server, so that the import page can
//   apply the same limits and the same duplicate keys before it sends anything. It MUST NOT import
//   anything from `src/lib/server/`.
import { JSON_MESSAGES, MAX_UNKNOWN_FIELDS, parseFlightJson } from './flight-json.ts';
import { checkPqp, type FlightFields } from './flight-rules.ts';
import { PQP_ACTIVITY_JSON_MESSAGES, parsePqpActivityJson } from './pqp-activity-json.ts';
import { pqpFromTenths, type PqpActivityFields } from './pqp-activity-rules.ts';
import { isLowerCaseUuidV4 } from './uuid.ts';

/**
 * The most items, flights, activity rows and updates together, that one import holds. Terry's
 * history is a few hundred items, so it fits in one import with room to spare.
 */
export const MAX_IMPORT_ITEMS = 1000;

/**
 * The most bytes of an import's body the API reads, 1 MiB. A flight's JSON and an activity row's
 * JSON, as `JSON.stringify` writes them, are each at most about 1 KiB: a description of 200
 * characters is at most 800 bytes of UTF-8, because `JSON.stringify` does not escape a printable
 * character. So `MAX_IMPORT_ITEMS` items, as the import page sends them, fit. A caller that escapes
 * every character as `\u` can need more, up to about 2.4 KB a row, and then has to send fewer rows.
 */
export const MAX_IMPORT_BODY_BYTES = 1024 * 1024;

/**
 * The largest `savedCopies` an activity row MAY carry. No key has anywhere near this many saved
 * rows, and the bound keeps the value a small whole number in SQL.
 */
export const MAX_SAVED_COPIES = 1_000_000;

/** The messages for a body that is not an import. */
export const IMPORT_MESSAGES = {
	notObject:
		'Send the import as a JSON object with a "flights" array and optional "activity" and "updates" arrays.',
	notArray: 'Send the flights as a JSON array.',
	activityNotArray: 'Send the PQP activity as a JSON array.',
	updatesNotArray: 'Send the updates as a JSON array.',
	empty: 'Send at least one flight, PQP activity row or update.',
	tooMany: `An import holds at most ${MAX_IMPORT_ITEMS} flights, PQP activity rows and updates in all.`,
	unknown: 'This field is not part of an import.',
	invalidFlights: 'Some flights are not valid, so none was saved.',
	invalidItems: 'Some flights, PQP activity rows or updates are not valid, so nothing was saved.',
	updateNotObject: 'Send the update as a JSON object.',
	invalidUpdate: 'The update has fields that are not valid.',
	updateUnknown: 'This field is not part of an update.',
	updateId: 'Send the id of a saved flight, a lower-case UUIDv4.',
	updateIdRepeated: (first: number) =>
		`Send each flight's id once. The update at index ${first} has this id.`,
	savedCopies: `Send this field as a whole number from 0 to ${MAX_SAVED_COPIES}.`,
	savedCopiesDiffer: (first: number) =>
		`Send the same value as the row at index ${first}, which has the same date, description and PQP.`,
	duplicates:
		'Some flights are already saved or repeat another flight in the import, so none was saved.',
	duplicateItems:
		'Some flights or PQP activity rows are already saved or repeat another in the import, so nothing was saved.',
	updateConflicts:
		'The PQP or PQF of some flights to correct changed, or the flights were deleted, after the caller read them, so nothing was saved.',
	conflicts:
		'Some items are already saved or repeat another in the import, and the PQP or PQF of some flights to correct changed, or the flights were deleted, after the caller read them, so nothing was saved.'
} as const;

/** A flight that passed every rule, as `parseFlightJson` returns it. */
export type ImportFlight = FlightFields & { flightNumber: number };

/** An item of the import that failed: its index in its own list, and why. */
export interface InvalidImportItem {
	index: number;
	/** A sentence for the whole item. */
	detail: string;
	/** One message per field that failed, keyed by the name the item used. */
	errors: Record<string, string>;
}

/**
 * An activity row of an import that passed every rule, with `savedCopies`: the number of saved
 * rows of its key that the caller counted, 0 when the body gave none.
 */
export type ImportActivity = PqpActivityFields & { savedCopies: number };

/**
 * An update of an import that passed every rule: the saved flight's id, the PQP and PQF to save,
 * and the saved PQP and PQF that the caller read.
 */
export interface ImportUpdate {
	id: string;
	pqp: number;
	pqf: boolean;
	previousPqp: number;
	previousPqf: boolean;
}

/** The keys of an update, each required. */
export const UPDATE_FIELDS = ['id', 'pqp', 'pqf', 'previousPqp', 'previousPqf'] as const;

export type ImportJsonResult =
	| { ok: true; flights: ImportFlight[]; activity: ImportActivity[]; updates: ImportUpdate[] }
	/** The body is not an import: `errors` is keyed by the body's own keys. */
	| { ok: false; status: 400; detail: string; errors: Record<string, string> }
	/** Some items failed. Each is listed under its own list's name, which is empty when none did. */
	| {
			ok: false;
			status: 400;
			detail: string;
			invalid: InvalidImportItem[];
			invalidActivity: InvalidImportItem[];
			invalidUpdates: InvalidImportItem[];
	  }
	/** The import holds more than `MAX_IMPORT_ITEMS` items. */
	| { ok: false; status: 413; detail: string };

/**
 * Takes `savedCopies` out of an activity row of the body. It returns the row without it, for
 * `parsePqpActivityJson`, the value, 0 when the row has none or it is `null`, and the message for
 * a value that is not a whole number from 0 to `MAX_SAVED_COPIES`, or null. A row that is not an
 * object is returned as it is, for `parsePqpActivityJson` to refuse.
 */
function readSavedCopies(row: unknown): {
	row: unknown;
	savedCopies: number;
	error: string | null;
} {
	if (typeof row !== 'object' || row === null || Array.isArray(row)) {
		return { row, savedCopies: 0, error: null };
	}
	const value = member(row, 'savedCopies');
	const rest = Object.fromEntries(Object.entries(row).filter(([key]) => key !== 'savedCopies'));
	if (value === undefined) return { row: rest, savedCopies: 0, error: null };
	if (
		typeof value !== 'number' ||
		!Number.isInteger(value) ||
		value < 0 ||
		value > MAX_SAVED_COPIES
	) {
		return { row: rest, savedCopies: 0, error: IMPORT_MESSAGES.savedCopies };
	}
	return { row: rest, savedCopies: value, error: null };
}

/**
 * Reads one update of the body. It returns the update, or the message for every field that failed.
 * The id is checked for its form only, here; whether a saved flight has it is the server's question.
 */
function readUpdate(
	update: unknown
):
	| { ok: true; value: ImportUpdate }
	| { ok: false; detail: string; errors: Record<string, string> } {
	if (typeof update !== 'object' || update === null || Array.isArray(update)) {
		return { ok: false, detail: IMPORT_MESSAGES.updateNotObject, errors: {} };
	}
	// A Map, so that a key such as `__proto__` is an ordinary entry.
	const errors = new Map<string, string>();
	const fields: ReadonlySet<string> = new Set(UPDATE_FIELDS);
	let unknownCount = 0;
	for (const key of Object.keys(update)) {
		if (fields.has(key)) continue;
		if (unknownCount++ < MAX_UNKNOWN_FIELDS) errors.set(key, IMPORT_MESSAGES.updateUnknown);
	}
	const id = member(update, 'id');
	if (id === undefined) errors.set('id', JSON_MESSAGES.required);
	else if (typeof id !== 'string') errors.set('id', JSON_MESSAGES.notString);
	else if (!isLowerCaseUuidV4(id)) errors.set('id', IMPORT_MESSAGES.updateId);
	const pqp = (name: 'pqp' | 'previousPqp'): number => {
		const value = member(update, name);
		if (typeof value !== 'number') {
			errors.set(name, value === undefined ? JSON_MESSAGES.required : JSON_MESSAGES.notNumber);
			return 0;
		}
		const checked = checkPqp(value);
		if ('error' in checked) {
			errors.set(name, checked.error);
			return 0;
		}
		return checked.value;
	};
	const pqf = (name: 'pqf' | 'previousPqf'): boolean => {
		const value = member(update, name);
		if (typeof value === 'boolean') return value;
		errors.set(name, value === undefined ? JSON_MESSAGES.required : JSON_MESSAGES.notBoolean);
		return false;
	};
	const value: ImportUpdate = {
		id: typeof id === 'string' ? id : '',
		pqp: pqp('pqp'),
		pqf: pqf('pqf'),
		previousPqp: pqp('previousPqp'),
		previousPqf: pqf('previousPqf')
	};
	if (errors.size > 0) {
		return { ok: false, detail: IMPORT_MESSAGES.invalidUpdate, errors: Object.fromEntries(errors) };
	}
	return { ok: true, value };
}

/** The value of a key of the body, or undefined when the body has none or it is `null`. */
function member(body: object, key: string): unknown {
	const value: unknown = Object.hasOwn(body, key)
		? (body as Record<string, unknown>)[key]
		: undefined;
	return value === null ? undefined : value;
}

/**
 * Reads a parsed JSON body as an import. It checks the body's shape and the number of items before
 * it reads any item, and then reads every item and reports every one that failed.
 */
export function parseImportJson(body: unknown): ImportJsonResult {
	if (typeof body !== 'object' || body === null || Array.isArray(body)) {
		return { ok: false, status: 400, detail: IMPORT_MESSAGES.notObject, errors: {} };
	}

	// A Map, so that a key such as `__proto__` is an ordinary entry.
	const errors = new Map<string, string>();
	let unknownCount = 0;
	for (const key of Object.keys(body)) {
		if (key === 'flights' || key === 'activity' || key === 'updates') continue;
		if (unknownCount++ < MAX_UNKNOWN_FIELDS) errors.set(key, IMPORT_MESSAGES.unknown);
	}
	const flights = member(body, 'flights');
	const activity = member(body, 'activity') ?? [];
	const updates = member(body, 'updates') ?? [];
	if (flights === undefined) errors.set('flights', JSON_MESSAGES.required);
	else if (!Array.isArray(flights)) errors.set('flights', IMPORT_MESSAGES.notArray);
	if (!Array.isArray(activity)) errors.set('activity', IMPORT_MESSAGES.activityNotArray);
	if (!Array.isArray(updates)) errors.set('updates', IMPORT_MESSAGES.updatesNotArray);
	if (
		Array.isArray(flights) &&
		Array.isArray(activity) &&
		Array.isArray(updates) &&
		flights.length === 0 &&
		activity.length === 0 &&
		updates.length === 0
	) {
		errors.set('flights', IMPORT_MESSAGES.empty);
	}
	if (
		errors.size > 0 ||
		!Array.isArray(flights) ||
		!Array.isArray(activity) ||
		!Array.isArray(updates)
	) {
		return {
			ok: false,
			status: 400,
			detail: 'The import is not valid.',
			errors: Object.fromEntries(errors)
		};
	}

	if (flights.length + activity.length + updates.length > MAX_IMPORT_ITEMS) {
		return { ok: false, status: 413, detail: IMPORT_MESSAGES.tooMany };
	}

	const validFlights: ImportFlight[] = [];
	const invalid: InvalidImportItem[] = [];
	flights.forEach((flight: unknown, index) => {
		const parsed = parseFlightJson(flight);
		if (parsed.ok) validFlights.push(parsed.value);
		else invalid.push({ index, detail: parsed.detail, errors: parsed.errors });
	});
	const validActivity: ImportActivity[] = [];
	const invalidActivity: InvalidImportItem[] = [];
	/** The index and `savedCopies` of the first valid copy of each key. */
	const firstCopy = new Map<string, { index: number; savedCopies: number }>();
	activity.forEach((row: unknown, index) => {
		const read = readSavedCopies(row);
		const parsed = parsePqpActivityJson(read.row);
		if (!parsed.ok || read.error !== null) {
			const errors = parsed.ok ? {} : { ...parsed.errors };
			if (read.error !== null) errors.savedCopies = read.error;
			const detail = parsed.ok ? PQP_ACTIVITY_JSON_MESSAGES.invalid : parsed.detail;
			invalidActivity.push({ index, detail, errors });
			return;
		}
		const key = activityDuplicateKey(parsed.value);
		const first = firstCopy.get(key);
		if (first === undefined) {
			firstCopy.set(key, { index, savedCopies: read.savedCopies });
		} else if (first.savedCopies !== read.savedCopies) {
			invalidActivity.push({
				index,
				detail: PQP_ACTIVITY_JSON_MESSAGES.invalid,
				errors: { savedCopies: IMPORT_MESSAGES.savedCopiesDiffer(first.index) }
			});
			return;
		}
		validActivity.push({ ...parsed.value, savedCopies: read.savedCopies });
	});
	const validUpdates: ImportUpdate[] = [];
	const invalidUpdates: InvalidImportItem[] = [];
	/** The index of the first valid update with each id. */
	const firstId = new Map<string, number>();
	updates.forEach((update: unknown, index) => {
		const read = readUpdate(update);
		if (!read.ok) {
			invalidUpdates.push({ index, detail: read.detail, errors: read.errors });
			return;
		}
		const first = firstId.get(read.value.id);
		if (first !== undefined) {
			invalidUpdates.push({
				index,
				detail: IMPORT_MESSAGES.invalidUpdate,
				errors: { id: IMPORT_MESSAGES.updateIdRepeated(first) }
			});
			return;
		}
		firstId.set(read.value.id, index);
		validUpdates.push(read.value);
	});
	if (invalid.length > 0 || invalidActivity.length > 0 || invalidUpdates.length > 0) {
		const detail =
			invalidActivity.length === 0 && invalidUpdates.length === 0
				? IMPORT_MESSAGES.invalidFlights
				: IMPORT_MESSAGES.invalidItems;
		return { ok: false, status: 400, detail, invalid, invalidActivity, invalidUpdates };
	}
	return { ok: true, flights: validFlights, activity: validActivity, updates: validUpdates };
}

/**
 * An activity row as the import page's body carries it: PQP as a number of PQP, and PQF as 0 or 1. It
 * has no `annualRecurring`, because United's file says nothing of it, so the API saves the row as not
 * annual recurring (card #149).
 */
export function importActivityJson(activity: PqpActivityFields) {
	return {
		activityDate: activity.activityDate,
		description: activity.description,
		pqp: pqpFromTenths(activity.pqpTenths),
		pqf: activity.pqf ? 1 : 0
	};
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

/**
 * The key that makes two activity rows copies of one key: date, PQP in tenths and description. The
 * description is last because it is the only one that MAY hold a space, so no two rows that differ
 * share a key.
 */
export function activityDuplicateKey(activity: {
	activityDate: string;
	description: string;
	pqpTenths: number;
}): string {
	return [activity.activityDate, activity.pqpTenths, activity.description].join(' ');
}

/** An item of an import that repeats an earlier one of its list: its index, and the earlier one's. */
export interface RepeatedImportItem {
	index: number;
	duplicateOf: number;
}

/**
 * Finds every flight that repeats an earlier flight of the same list, in the list's order. Each
 * names the first flight it repeats, so three of one flight give two entries that name the first.
 * Activity rows have no such check, because copies of one key in an import are each saved.
 */
export function findRepeats(
	flights: readonly Parameters<typeof duplicateKey>[0][]
): RepeatedImportItem[] {
	const first = new Map<string, number>();
	const repeats: RepeatedImportItem[] = [];
	flights.forEach((flight, index) => {
		const key = duplicateKey(flight);
		const earlier = first.get(key);
		if (earlier === undefined) first.set(key, index);
		else repeats.push({ index, duplicateOf: earlier });
	});
	return repeats;
}
