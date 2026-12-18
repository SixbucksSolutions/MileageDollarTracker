// What the flight list needs to show a flight, apart from the rules.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// This file MUST NOT import `airports.ts`, directly or through another file, because the airport
// table is large and the flight list MUST NOT load it. `flight-display.ts` imports this file and
// not `flight-form.ts` or `flight-rules.ts`, which do import the table.

/**
 * The cabins, in the order the form lists them, each with the name that the app shows for it. This is
 * the one table of those names: every page MUST take a cabin's name from here, so that two pages cannot
 * name a cabin differently (Terry, 2026-12-17; card #167). `value` is what is stored and what the API,
 * the import and the export carry, so a change of name MUST NOT change it. The cabin `Economy Plus` is
 * not the `Economy Plus` of a PQP activity row, which is the purchase of a seat (`estimate.ts`).
 * `premium_economy` MUST stay the value of Economy Plus, because Terry's Economy Plus flights are saved
 * with it, and United's Premium Plus is `premium_plus` (card #168), listed after Economy Plus.
 */
export const CABINS = [
	{ value: 'economy', label: 'Economy' },
	{ value: 'premium_economy', label: 'Economy Plus' },
	{ value: 'premium_plus', label: 'Premium Plus' },
	{ value: 'business', label: 'Polaris' },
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

/**
 * The editable fields, which are the only keys a body MAY carry besides the read-only ones. Flown
 * miles are not among them from v1.07, because the server works them out from the airports (card
 * #181).
 */
export const EDITABLE_FIELDS = [
	'departureDate',
	'origin',
	'destination',
	'flightNumber',
	'cabin',
	'fareClass',
	'priceCents',
	'pqp',
	'pqf'
] as const;
