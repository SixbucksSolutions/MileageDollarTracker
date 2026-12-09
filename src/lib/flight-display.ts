// How a saved flight is shown in the flight list.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// This file MUST stay usable from both the client and the server, so it MUST NOT import anything
// from `src/lib/server/`. Money MUST be formatted from integer cents with `formatCents`, and a
// departure date MUST be shown as the text it was stored as, never through a `Date`, which would
// shift it by the time zone.

import { CURRENCY } from '#lib/deployment.ts';
import { CABINS, formatCents } from '#lib/flight-form.ts';
import type { Cabin } from '#lib/flight-form.ts';

/** The label the form shows for a cabin, such as `Premium economy`. */
export function cabinLabel(cabin: Cabin): string {
	return CABINS.find((c) => c.value === cabin)?.label ?? cabin;
}

// Puts a comma between each group of three digits in a string of digits, with string operations
// only, so that a value near `Number.MAX_SAFE_INTEGER` stays exact.
function groupDigits(digits: string): string {
	return digits.replace(/\B(?=(\d{3})+$)/g, ',');
}

/** A whole number with thousands commas, such as `1,234`. */
export function formatCount(count: number): string {
	return groupDigits(String(count));
}

/**
 * A price as money, with thousands commas in the whole-dollar part: `$1,234.50` for US dollars, and
 * the amount followed by the currency code for any other currency, such as `1,234.50 EUR`, which only a
 * row saved before the currency became a constant can have. The
 * ungrouped `formatCents` stays the text of the edit form.
 */
export function formatPrice(priceCents: number, currency: string): string {
	const [dollars, cents] = formatCents(priceCents).split('.');
	const amount = `${groupDigits(dollars)}.${cents}`;
	return currency === CURRENCY ? `$${amount}` : `${amount} ${currency}`;
}

/** Flown miles with thousands commas, or a dash when they are not known. */
export function formatFlownMiles(flownMiles: number | null): string {
	return flownMiles === null ? '—' : formatCount(flownMiles);
}

/** A flight number as plain digits, with no thousands comma, or a dash when it is not known. */
export function formatFlightNumber(flightNumber: number | null): string {
	return flightNumber === null ? '—' : String(flightNumber);
}

/**
 * Names one flight in words, for a link's accessible name: `flight 4321 on 2199-11-30 from ZZA to
 * ZZB`, or `the flight on 2199-11-30 from ZZA to ZZB` when it has no number. A caller puts a verb in
 * front, such as `Edit` or `Delete`.
 */
export function describeFlight(flight: {
	departureDate: string;
	origin: string;
	destination: string;
	flightNumber: number | null;
}): string {
	const which = flight.flightNumber === null ? 'the flight' : `flight ${flight.flightNumber}`;
	return `${which} on ${flight.departureDate} from ${flight.origin} to ${flight.destination}`;
}
