// What the flight list needs to show a flight, apart from the rules.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// This file MUST NOT import `airports.ts`, directly or through another file, because the airport
// table is large and the flight list MUST NOT load it. `flight-display.ts` imports this file and
// not `flight-form.ts` or `flight-rules.ts`, which do import the table.

/** The cabins, in the order the form lists them, with the labels it shows. */
export const CABINS = [
	{ value: 'economy', label: 'Economy' },
	{ value: 'premium_economy', label: 'Premium economy' },
	{ value: 'business', label: 'Business' },
	{ value: 'first', label: 'First' }
] as const;

export type Cabin = (typeof CABINS)[number]['value'];

/**
 * Formats integer cents as dollars and cents, such as `123.45`, with integer arithmetic only. It
 * throws a `RangeError` for a value that is not a non-negative safe integer.
 */
export function formatCents(cents: number): string {
	if (!Number.isSafeInteger(cents) || cents < 0) {
		throw new RangeError('Cents is not a non-negative safe integer.');
	}
	const big = BigInt(cents);
	return `${big / 100n}.${String(big % 100n).padStart(2, '0')}`;
}

/** The editable fields, which are the only keys a body MAY carry besides the read-only ones. */
export const EDITABLE_FIELDS = [
	'departureDate',
	'origin',
	'destination',
	'flightNumber',
	'cabin',
	'fareClass',
	'priceCents',
	'pqp',
	'pqf',
	'flownMiles'
] as const;
