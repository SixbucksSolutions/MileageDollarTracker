// Validation of the flight form, which the add and edit pages run in the browser before they send
// the flight through the API.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// This file MUST stay usable from both the client and the server, so it MUST NOT import anything
// from `src/lib/server/`. This file reads the form's text, and the rules that decide whether a
// value is acceptable are in `flight-rules.ts`, which the JSON API uses as well. A rule MUST NOT
// be written here, because the form and the API would then drift apart.
//
// The airline and the currency are not fields of the form. They are `AIRLINE` and `CURRENCY` in
// `deployment.ts`, the form shows each disabled, and `parseFlightForm` MUST NOT read either from the
// submitted data.
import {
	MESSAGES,
	checkFlight,
	type FlightErrors,
	type FlightField,
	type FlightFields
} from './flight-rules.ts';

export { CABINS, isRealDate, type Cabin } from './flight-rules.ts';

/**
 * A flight's fields as the contract defines them, without the `id` a saved flight also has. A form
 * that passes has a flight number, which the form and the API both require, so it is a number here.
 */
export type FlightFormValue = FlightFields & { flightNumber: number };

export type FlightFormField = FlightField;

/** The form's text, one string per field, for showing in the form. A checked PQF box is `'on'`. */
export type FlightFormValues = Record<FlightFormField, string>;

/** One human-readable message per field that failed. */
export type FlightFormErrors = FlightErrors;

export type FlightFormResult =
	| { ok: true; value: FlightFormValue }
	| { ok: false; errors: FlightFormErrors; values: FlightFormValues };

/** The text for a form that has not been filled in: every field empty. */
export function emptyFlightFormValues(): FlightFormValues {
	return {
		departureDate: '',
		origin: '',
		destination: '',
		flightNumber: '',
		cabin: '',
		fareClass: '',
		priceCents: '',
		pqp: '',
		pqf: '',
		flownMiles: ''
	};
}

/**
 * The text to show for a saved flight, for the edit form. Money is formatted with integers only, and
 * a missing flight number, which an older row has, is shown as empty so that the form asks for it.
 */
export function flightToFormValues(flight: FlightFields): FlightFormValues {
	return {
		departureDate: flight.departureDate,
		origin: flight.origin,
		destination: flight.destination,
		flightNumber: flight.flightNumber === null ? '' : String(flight.flightNumber),
		cabin: flight.cabin,
		fareClass: flight.fareClass,
		priceCents: formatCents(flight.priceCents),
		pqp: String(flight.pqp),
		pqf: flight.pqf ? 'on' : '',
		flownMiles: flight.flownMiles === null ? '' : String(flight.flownMiles)
	};
}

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

// A whole number: `0`, or digits with no leading zero. Thousands commas are optional, and when
// present they MUST be in groups of exactly three after a first group of one to three digits.
const WHOLE_NUMBER = /^(0|[1-9]\d*|[1-9]\d{0,2}(?:,\d{3})+)$/;

// A price in dollars: an optional `$`, a whole-number part as above, and an optional fraction of
// one or two digits. The whole-number part MAY be omitted when there is a fraction (`.5`).
const PRICE = /^\$?(?:(0|[1-9]\d*|[1-9]\d{0,2}(?:,\d{3})+)(?:\.(\d{1,2}))?|\.(\d{1,2}))$/;

// A flight number as text: digits with no leading zero. `[0-9]` is ASCII only. Whether the number is
// from 1 to 9999 is a rule, in `flight-rules.ts`.
const FLIGHT_NUMBER = /^[1-9][0-9]*$/;

function text(form: FormData, name: FlightFormField): string {
	const entry = form.get(name);
	return typeof entry === 'string' ? entry : '';
}

type Parsed<T> = { value: T } | { error: string };

/**
 * Converts a price in dollars to integer cents with integer arithmetic only, never through a
 * float. It accepts an optional leading `$`, thousands commas in groups of three, and zero, one or
 * two decimal places: `123.45`, `$1,234.50`, `0`, `12`, `12.5`, `.5`. It rejects a leading zero
 * (`007`), a trailing point (`12.`), more than two decimal places, a negative sign, malformed
 * commas (`1,23`, `,123`, `1234,567`) and any other character. The amount is not limited here: one
 * above `Number.MAX_SAFE_INTEGER` cents comes back as a number too large to be exact, which the
 * rule for the price in `flight-rules.ts` refuses.
 */
export function parsePriceCents(raw: string): Parsed<number> {
	const input = raw.trim();
	if (input === '') return { error: MESSAGES.priceEmpty };
	if (/^[-−(]/.test(input.replace(/^\$/, ''))) return { error: MESSAGES.priceNegative };
	const match = PRICE.exec(input);
	if (!match) {
		return /^\$?[\d,]*\.\d{3,}$/.test(input)
			? { error: MESSAGES.priceDecimals }
			: { error: MESSAGES.price };
	}
	const dollars = (match[1] ?? '0').replaceAll(',', '');
	const fraction = (match[2] ?? match[3] ?? '').padEnd(2, '0');
	const cents = BigInt(dollars) * 100n + BigInt(fraction);
	return { value: Number(cents) };
}

/**
 * Parses a whole number: `0`, or digits with no leading zero, with optional thousands commas in
 * groups of three. It rejects a sign, a decimal point, an exponent, a hex prefix and spaces. The
 * value is not limited here: one above `Number.MAX_SAFE_INTEGER` comes back as a number too large
 * to be exact, which the rule for the field in `flight-rules.ts` refuses.
 */
export function parseWholeNumber(raw: string): { value: number } | { error: 'syntax' } {
	const input = raw.trim();
	if (!WHOLE_NUMBER.test(input)) return { error: 'syntax' };
	return { value: Number(BigInt(input.replaceAll(',', ''))) };
}

/**
 * Validates the submitted flight form. On success it returns the contract's fields, without `id`.
 * On failure it returns one message per bad field and the submitted text, to fill the form again.
 *
 * This function reads each field's text into the values `checkFlight` takes, and a text that cannot
 * be read as a number has its own message here. `checkFlight` applies every rule.
 */
export function parseFlightForm(form: FormData): FlightFormResult {
	const values: FlightFormValues = {
		departureDate: text(form, 'departureDate'),
		origin: text(form, 'origin'),
		destination: text(form, 'destination'),
		flightNumber: text(form, 'flightNumber'),
		cabin: text(form, 'cabin'),
		fareClass: text(form, 'fareClass'),
		priceCents: text(form, 'priceCents'),
		pqp: text(form, 'pqp'),
		pqf: form.has('pqf') ? 'on' : '',
		flownMiles: text(form, 'flownMiles')
	};
	// The messages for text that cannot be read as a number. A field with one is passed to
	// `checkFlight` as missing, and the message here replaces the one it gives a missing value.
	const readErrors: FlightFormErrors = {};

	let flightNumber: number | null = null;
	const flightNumberText = values.flightNumber.trim();
	if (flightNumberText !== '') {
		if (FLIGHT_NUMBER.test(flightNumberText)) flightNumber = Number(flightNumberText);
		else readErrors.flightNumber = MESSAGES.flightNumber;
	}

	let priceCents: number | null = null;
	const price = parsePriceCents(values.priceCents);
	if ('error' in price) readErrors.priceCents = price.error;
	else priceCents = price.value;

	let pqp: number | null = null;
	if (values.pqp.trim() !== '') {
		const parsed = parseWholeNumber(values.pqp);
		if ('error' in parsed) readErrors.pqp = MESSAGES.pqp;
		else pqp = parsed.value;
	}

	let flownMiles: number | null = null;
	if (values.flownMiles.trim() !== '') {
		const parsed = parseWholeNumber(values.flownMiles);
		if ('error' in parsed) readErrors.flownMiles = MESSAGES.flownMiles;
		else flownMiles = parsed.value;
	}

	const checked = checkFlight({
		departureDate: values.departureDate,
		origin: values.origin,
		destination: values.destination,
		flightNumber,
		cabin: values.cabin,
		fareClass: values.fareClass,
		priceCents,
		pqp,
		pqf: form.has('pqf'),
		flownMiles
	});

	if (!checked.ok) return { ok: false, errors: { ...checked.errors, ...readErrors }, values };
	if (Object.keys(readErrors).length > 0) return { ok: false, errors: readErrors, values };
	return { ok: true, value: checked.value };
}
