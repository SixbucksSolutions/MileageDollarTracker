// Reads a ticket from the JSON body of an API request (card #181).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - A body is `{ "airfareCents", "flightIds" }`: the ticket's base airfare in whole US cents, and the
//   ids of its flights. Both are required, and a missing or `null` one is refused.
// - `airfareCents` MUST be a JSON number that is a whole number of cents above zero, and no larger
//   than `Number.MAX_SAFE_INTEGER`, as the `tickets` table's CHECK and `splitAirfare` require it.
// - `flightIds` MUST be a JSON array of 1 to `MAX_TICKET_FLIGHTS` flight ids, each a lower-case
//   UUIDv4 as a flight's id is, with no id twice, because a ticket MUST have at least one flight and
//   holds each flight once. Whether each flight exists and is on no other ticket depends on the
//   saved flights, which `src/lib/server/tickets.ts` checks, not this file.
// - `id` and `flights` are read-only, as a ticket's JSON gives them, and MUST be ignored whatever
//   their value, so that a caller MAY send back what it read with `flightIds` added. Any other key
//   MUST be refused, as a flight's body refuses one.
// - The value it returns has the ids sorted, so that two bodies that list the same flights in another
//   order are the same ticket, to the `Idempotency-Key`'s hash as well.
// - This file MUST stay usable from both the client and the server, so that the ticket page can
//   check a body before it sends it. It MUST NOT import anything from `src/lib/server/`.
import { isLowerCaseUuidV4 } from './uuid.ts';

/** The fields a ticket's body MAY carry and the server saves. */
export const TICKET_EDITABLE_FIELDS = ['airfareCents', 'flightIds'] as const;

/** The fields of a ticket that the server writes or works out, so a body's value for one is ignored. */
export const TICKET_READ_ONLY_FIELDS = ['id', 'flights'] as const;

/** The most flights one ticket holds. A real ticket has a handful; this only bounds the work. */
export const MAX_TICKET_FLIGHTS = 100;

/** The most unknown keys one answer reports, as a flight's body does. */
const MAX_UNKNOWN_FIELDS = 20;

/** The messages for a ticket's body. */
export const TICKET_MESSAGES = {
	notObject: 'Send the ticket as a JSON object.',
	invalid: 'The ticket has fields that are not valid.',
	required: 'This field is required.',
	unknown: 'This field is not part of a ticket.',
	airfareNotNumber: 'Send the airfare as a JSON number of cents.',
	airfare: 'Enter the airfare as a whole number of cents above zero, such as 123456.',
	airfareTooLarge: 'The airfare is too large.',
	flightIdsNotArray: 'Send the flights as a JSON array of flight ids.',
	flightIdsEmpty: 'A ticket needs at least one flight.',
	flightIdsTooMany: `A ticket holds at most ${MAX_TICKET_FLIGHTS} flights.`,
	flightId: 'Each flight id is a flight’s id, a lower-case UUID.',
	flightIdTwice: 'A flight is listed more than once.'
} as const;

/** A ticket's body after it is read: the airfare, and the flights' ids sorted. */
export interface TicketInput {
	airfareCents: number;
	flightIds: string[];
}

export type TicketJsonResult =
	| { ok: true; value: TicketInput }
	| {
			ok: false;
			/** A sentence for the whole body. */
			detail: string;
			/** One message per field that failed, keyed by the name the body used. */
			errors: Record<string, string>;
	  };

const known: ReadonlySet<string> = new Set([...TICKET_EDITABLE_FIELDS, ...TICKET_READ_ONLY_FIELDS]);

/** Checks the airfare, and returns its message, or null when it is valid. */
function airfareError(value: unknown): string | null {
	if (value === undefined || value === null) return TICKET_MESSAGES.required;
	if (typeof value !== 'number') return TICKET_MESSAGES.airfareNotNumber;
	if (value > Number.MAX_SAFE_INTEGER) return TICKET_MESSAGES.airfareTooLarge;
	if (!Number.isInteger(value) || value <= 0) return TICKET_MESSAGES.airfare;
	return null;
}

/** Checks the list of flight ids, and returns its message, or null when it is valid. */
function flightIdsError(value: unknown): string | null {
	if (value === undefined || value === null) return TICKET_MESSAGES.required;
	if (!Array.isArray(value)) return TICKET_MESSAGES.flightIdsNotArray;
	if (value.length === 0) return TICKET_MESSAGES.flightIdsEmpty;
	if (value.length > MAX_TICKET_FLIGHTS) return TICKET_MESSAGES.flightIdsTooMany;
	if (!value.every((id) => typeof id === 'string' && isLowerCaseUuidV4(id))) {
		return TICKET_MESSAGES.flightId;
	}
	if (new Set(value).size !== value.length) return TICKET_MESSAGES.flightIdTwice;
	return null;
}

/**
 * Validates a parsed JSON body as a ticket's fields. It returns every refusal at once, one per field,
 * with an unknown key refused under its own name.
 */
export function parseTicketJson(body: unknown): TicketJsonResult {
	if (typeof body !== 'object' || body === null || Array.isArray(body)) {
		return { ok: false, detail: TICKET_MESSAGES.notObject, errors: {} };
	}
	const record = body as Record<string, unknown>;
	const field = (name: string): unknown => (Object.hasOwn(record, name) ? record[name] : undefined);

	// A Map, so that a key such as `__proto__` is an ordinary entry.
	const errors = new Map<string, string>();
	let unknownCount = 0;
	for (const key of Object.keys(record)) {
		if (known.has(key)) continue;
		// Only the first `MAX_UNKNOWN_FIELDS` are named, but any one of them refuses the body.
		if (unknownCount++ < MAX_UNKNOWN_FIELDS) errors.set(key, TICKET_MESSAGES.unknown);
	}
	const airfare = airfareError(field('airfareCents'));
	if (airfare !== null) errors.set('airfareCents', airfare);
	const flightIds = flightIdsError(field('flightIds'));
	if (flightIds !== null) errors.set('flightIds', flightIds);

	if (errors.size > 0) {
		return { ok: false, detail: TICKET_MESSAGES.invalid, errors: Object.fromEntries(errors) };
	}
	return {
		ok: true,
		value: {
			airfareCents: field('airfareCents') as number,
			flightIds: [...(field('flightIds') as string[])].sort()
		}
	};
}
