// How a saved flight is shown in the flight list and on the edit form.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// This file MUST stay usable from both the client and the server, so it MUST NOT import anything
// from `src/lib/server/`. Money MUST be formatted from integer cents with `formatCents`, and a
// departure date MUST be shown as the text it was stored as, never through a `Date`, which would
// shift it by the time zone. A saved flight's cabin, fare class and price can be unknown, from
// migration 0005 on, and each MUST then be shown blank, in the list and on the edit form.

import { CURRENCY } from '#lib/deployment.ts';
import { CABINS, formatCents, type Cabin } from '#lib/flight-format.ts';
import type { FlightFormValues } from '#lib/flight-form.ts';
import type { FlightFields } from '#lib/flight-rules.ts';

/**
 * A saved flight's editable fields as the pages receive them. The cabin, the fare class and the
 * price are null when they are not known.
 */
export type SavedFlightFields = Omit<FlightFields, 'cabin' | 'fareClass' | 'priceCents'> & {
	cabin: Cabin | null;
	fareClass: string | null;
	priceCents: number | null;
};

/**
 * The text to show for a saved flight, for the edit form. Money is formatted with integers only. A
 * missing flight number, which an older row has, and an unknown cabin, fare class or price are
 * shown as empty, so that the form asks for them.
 */
export function flightToFormValues(flight: SavedFlightFields): FlightFormValues {
	return {
		departureDate: flight.departureDate,
		origin: flight.origin,
		destination: flight.destination,
		flightNumber: flight.flightNumber === null ? '' : String(flight.flightNumber),
		cabin: flight.cabin ?? '',
		fareClass: flight.fareClass ?? '',
		priceCents: flight.priceCents === null ? '' : formatCents(flight.priceCents),
		pqp: String(flight.pqp),
		pqf: flight.pqf ? 'on' : '',
		flownMiles: flight.flownMiles === null ? '' : String(flight.flownMiles)
	};
}

/** The label the form shows for a cabin, such as `Premium economy`, or blank when it is not known. */
export function cabinLabel(cabin: Cabin | null): string {
	if (cabin === null) return '';
	return CABINS.find((c) => c.value === cabin)?.label ?? cabin;
}

/** A fare class as stored, or blank when it is not known. */
export function formatFareClass(fareClass: string | null): string {
	return fareClass ?? '';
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
 * row saved before the currency became a constant can have, or blank when the price is not known.
 * The ungrouped `formatCents` stays the text of the edit form.
 */
export function formatPrice(priceCents: number | null, currency: string): string {
	if (priceCents === null) return '';
	const [dollars, cents] = formatCents(priceCents).split('.');
	const amount = `${groupDigits(dollars)}.${cents}`;
	return currency === CURRENCY ? `$${amount}` : `${amount} ${currency}`;
}

/**
 * The text `formatPrice` writes, in three parts: the mark before the figures, such as `$`, the
 * figures, such as `1,234.50`, and the mark after them, such as ` EUR`. The parts join to the text
 * unchanged, so that a cell drawn from them reads and copies as `formatPrice` wrote it. A text with
 * no figures, such as a blank price, is all `figures`.
 */
export function splitPrice(text: string): { before: string; figures: string; after: string } {
	const match = /^(\D*)(\d[\d,]*(?:\.\d+)?)(\D*)$/.exec(text);
	if (match === null) return { before: '', figures: text, after: '' };
	return { before: match[1], figures: match[2], after: match[3] };
}

/** The calendar year of a departure date stored as `YYYY-MM-DD`, such as `2199`. */
export function departureYear(departureDate: string): string {
	return departureDate.slice(0, 4);
}

/**
 * The flights in runs of consecutive flights that depart in the same calendar year, in the order
 * given, which the list keeps. A year that came back after another year's flights would start a
 * second run, so the order never changes.
 */
export function groupByYear<T extends { departureDate: string }>(
	flights: readonly T[]
): { year: string; flights: T[] }[] {
	const groups: { year: string; flights: T[] }[] = [];
	for (const flight of flights) {
		const year = departureYear(flight.departureDate);
		const last = groups.at(-1);
		if (last?.year === year) last.flights.push(flight);
		else groups.push({ year, flights: [flight] });
	}
	return groups;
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
