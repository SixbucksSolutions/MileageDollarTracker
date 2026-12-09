// How a saved flight is shown in the flight list.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// This file MUST stay usable from both the client and the server, so it MUST NOT import anything
// from `src/lib/server/`. Money MUST be formatted from integer cents with `formatCents`, and a
// departure date MUST be shown as the text it was stored as, never through a `Date`, which would
// shift it by the time zone.

import { CABINS, DEFAULT_CURRENCY, formatCents } from '#lib/flight-form.ts';
import type { Cabin } from '#lib/flight-form.ts';

/** The label the form shows for a cabin, such as `Premium economy`. */
export function cabinLabel(cabin: Cabin): string {
	return CABINS.find((c) => c.value === cabin)?.label ?? cabin;
}

/**
 * A price as money: `$123.45` for US dollars, and the amount followed by the currency code for any
 * other currency, such as `123.45 EUR`.
 */
export function formatPrice(priceCents: number, currency: string): string {
	const amount = formatCents(priceCents);
	return currency === DEFAULT_CURRENCY ? `$${amount}` : `${amount} ${currency}`;
}

/** Flown miles with thousands commas, or a dash when they are not known. */
export function formatFlownMiles(flownMiles: number | null): string {
	return flownMiles === null ? '—' : String(flownMiles).replace(/\B(?=(\d{3})+$)/g, ',');
}
