// The ticket page's form: reading the airfare the person typed, the flights they picked, and the share
// each picked flight is shown before the ticket is saved (card #184, epic v1.07).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - The airfare is typed in dollars and cents, US dollars only, as the flight form's price is. It MUST
//   be above zero: a blank, zero or negative airfare is refused in the browser, as the API refuses it.
//   The arithmetic is exact: dollars and cents are read with `BigInt`, never through a float.
// - A ticket MUST have at least one flight. The body the page sends is checked with `parseTicketJson`
//   as well, which the API reads it with, so that the page and the API cannot drift apart.
// - The share shown beside a picked flight is `splitAirfare`'s, exactly what the server works out when
//   it saves, and the total row's share is the airfare itself. A share is shown only for a picked flight,
//   and none while the airfare is not a valid amount.
// - This file MUST NOT import `flight-form.ts` or `flight-rules.ts`, which pull in the airport table,
//   because the ticket page has no use for it. It MUST stay usable from both the client and the
//   server, so it MUST NOT import anything from `src/lib/server/`.
import { formatCents } from './flight-format.ts';
import { parseTicketJson, type TicketInput } from './ticket-json.ts';
import { splitAirfare, type SplitFlight } from './ticket-split.ts';

/** The messages of the ticket form. */
export const TICKET_FORM_MESSAGES = {
	airfareEmpty: 'Enter the base airfare in dollars and cents, such as 1,284.50.',
	airfare: 'Enter the airfare in dollars and cents, such as 1,284.50.',
	airfareDecimals: 'Enter at most two decimal places, such as 1,284.50.',
	airfareNotAbove: 'Enter an airfare above zero.',
	airfareTooLarge: 'The airfare is too large.',
	noFlights: 'Pick at least one flight.'
} as const;

/** The form's fields that can carry a message. */
export type TicketFormField = 'airfare' | 'flights';

/** One message per field that failed. */
export type TicketFormErrors = Partial<Record<TicketFormField, string>>;

// A price in dollars: an optional `$`, a whole-number part with optional thousands commas, and an
// optional fraction of one or two digits. The whole-number part MAY be omitted when there is a fraction.
const AIRFARE = /^\$?(?:(0|[1-9]\d*|[1-9]\d{0,2}(?:,\d{3})+)(?:\.(\d{1,2}))?|\.(\d{1,2}))$/;

/** The airfare in whole cents above zero, or the message for what was typed. */
export function parseAirfareCents(raw: string): { cents: number } | { error: string } {
	const input = raw.trim();
	if (input === '') return { error: TICKET_FORM_MESSAGES.airfareEmpty };
	if (/^[-−(]/.test(input.replace(/^\$/, '')))
		return { error: TICKET_FORM_MESSAGES.airfareNotAbove };
	const match = AIRFARE.exec(input);
	if (!match) {
		return /^\$?[\d,]*\.\d{3,}$/.test(input)
			? { error: TICKET_FORM_MESSAGES.airfareDecimals }
			: { error: TICKET_FORM_MESSAGES.airfare };
	}
	const dollars = (match[1] ?? '0').replaceAll(',', '');
	const fraction = (match[2] ?? match[3] ?? '').padEnd(2, '0');
	const cents = BigInt(dollars) * 100n + BigInt(fraction);
	if (cents === 0n) return { error: TICKET_FORM_MESSAGES.airfareNotAbove };
	if (cents > BigInt(Number.MAX_SAFE_INTEGER))
		return { error: TICKET_FORM_MESSAGES.airfareTooLarge };
	return { cents: Number(cents) };
}

/** What a submit of the ticket form came to in the browser. */
export type TicketFormResult =
	{ ok: true; value: TicketInput } | { ok: false; errors: TicketFormErrors };

/**
 * Checks the airfare text and the ids of the picked flights. On success it gives the body the API
 * takes, `{ airfareCents, flightIds }`, with the ids sorted as `parseTicketJson` returns them.
 */
export function parseTicketForm(airfare: string, flightIds: readonly string[]): TicketFormResult {
	const parsed = parseAirfareCents(airfare);
	if ('error' in parsed || flightIds.length === 0) {
		const errors: TicketFormErrors = {};
		if ('error' in parsed) errors.airfare = parsed.error;
		if (flightIds.length === 0) errors.flights = TICKET_FORM_MESSAGES.noFlights;
		return { ok: false, errors };
	}
	// The API's own reading, for the rules that do not depend on the saved flights, such as the most
	// flights a ticket holds.
	const checked = parseTicketJson({ airfareCents: parsed.cents, flightIds });
	if (checked.ok) return { ok: true, value: checked.value };
	const errors: TicketFormErrors = {};
	if (checked.errors.flightIds !== undefined) errors.flights = checked.errors.flightIds;
	if (checked.errors.airfareCents !== undefined) errors.airfare = checked.errors.airfareCents;
	if (errors.airfare === undefined && errors.flights === undefined) errors.flights = checked.detail;
	return { ok: false, errors };
}

/** A flight as far as the preview needs it: the split's fields. */
export type PreviewFlight = SplitFlight;

/** What the page shows under the table before a ticket is saved. */
export interface TicketPreview {
	/** How many flights are picked. */
	flights: number;
	/** The picked flights' PQP added up. */
	pqp: number;
	/** Each picked flight's share in cents, keyed by id, or null while no share can be worked out. */
	shares: ReadonlyMap<string, number> | null;
	/** The airfare in cents, which is the sum of the shares, or null while there are no shares. */
	totalCents: number | null;
}

/**
 * The preview for the airfare typed and the flights picked, from `flights`, the ones the page offers.
 * An id of `picked` that is not among `flights` is not counted, and an id listed twice counts once.
 */
export function ticketPreview(
	airfare: string,
	flights: readonly PreviewFlight[],
	picked: readonly string[]
): TicketPreview {
	const chosen = flights.filter((flight) => picked.includes(flight.id));
	const pqp = chosen.reduce((sum, flight) => sum + flight.pqp, 0);
	const parsed = parseAirfareCents(airfare);
	if ('error' in parsed || chosen.length === 0) {
		return { flights: chosen.length, pqp, shares: null, totalCents: null };
	}
	return {
		flights: chosen.length,
		pqp,
		shares: splitAirfare(parsed.cents, chosen),
		totalCents: parsed.cents
	};
}

/** An airfare in cents as the text of the airfare field, such as `1284.50`. */
export function airfareText(airfareCents: number): string {
	return formatCents(airfareCents);
}
