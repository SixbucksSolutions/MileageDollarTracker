// Validation of the flight form, shared by the add and edit pages.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// This file MUST stay usable from both the client and the server, so it MUST NOT import anything
// from `src/lib/server/`. The field names and rules follow the flight contract of epic v0.02, which
// the database's CHECK constraints enforce as well.

/** The cabins, in the order the form lists them, with the labels it shows. */
export const CABINS = [
	{ value: 'economy', label: 'Economy' },
	{ value: 'premium_economy', label: 'Premium economy' },
	{ value: 'business', label: 'Business' },
	{ value: 'first', label: 'First' }
] as const;

export type Cabin = (typeof CABINS)[number]['value'];

/** A flight's fields as the contract defines them, without the `id` a saved flight also has. */
export interface FlightFormValue {
	/** Calendar date in the departure airport's local time, `YYYY-MM-DD`. */
	departureDate: string;
	origin: string;
	destination: string;
	operatingCarrier: string;
	marketingCarrier: string;
	cabin: Cabin;
	fareClass: string;
	/** Integer cents. */
	priceCents: number;
	currency: string;
	pqp: number;
	pqf: boolean;
	/** A whole number greater than zero, or null when it was left empty. */
	flownMiles: number | null;
}

export type FlightFormField = keyof FlightFormValue;

/** The form's text, one string per field, for showing in the form. A checked PQF box is `'on'`. */
export type FlightFormValues = Record<FlightFormField, string>;

/** One human-readable message per field that failed. */
export type FlightFormErrors = Partial<Record<FlightFormField, string>>;

export type FlightFormResult =
	| { ok: true; value: FlightFormValue }
	| { ok: false; errors: FlightFormErrors; values: FlightFormValues };

/** The currency a flight has when the field is left empty. */
export const DEFAULT_CURRENCY = 'USD';

/** The text for a form that has not been filled in: every field empty, except the currency. */
export function emptyFlightFormValues(): FlightFormValues {
	return {
		departureDate: '',
		origin: '',
		destination: '',
		operatingCarrier: '',
		marketingCarrier: '',
		cabin: '',
		fareClass: '',
		priceCents: '',
		currency: DEFAULT_CURRENCY,
		pqp: '',
		pqf: '',
		flownMiles: ''
	};
}

/** The text to show for a saved flight, for the edit form. Money is formatted with integers only. */
export function flightToFormValues(flight: FlightFormValue): FlightFormValues {
	return {
		departureDate: flight.departureDate,
		origin: flight.origin,
		destination: flight.destination,
		operatingCarrier: flight.operatingCarrier,
		marketingCarrier: flight.marketingCarrier,
		cabin: flight.cabin,
		fareClass: flight.fareClass,
		priceCents: formatCents(flight.priceCents),
		currency: flight.currency,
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
		throw new RangeError('Cents must be a non-negative safe integer.');
	}
	const big = BigInt(cents);
	return `${big / 100n}.${String(big % 100n).padStart(2, '0')}`;
}

const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);

// A whole number: `0`, or digits with no leading zero. Thousands commas are optional, and when
// present they MUST be in groups of exactly three after a first group of one to three digits.
const WHOLE_NUMBER = /^(0|[1-9]\d*|[1-9]\d{0,2}(?:,\d{3})+)$/;

// A price in dollars: an optional `$`, a whole-number part as above, and an optional fraction of
// one or two digits. The whole-number part MAY be omitted when there is a fraction (`.5`).
const PRICE = /^\$?(?:(0|[1-9]\d*|[1-9]\d{0,2}(?:,\d{3})+)(?:\.(\d{1,2}))?|\.(\d{1,2}))$/;

const MESSAGES = {
	departureDate: 'Enter a real date as YYYY-MM-DD, such as 2199-11-30.',
	airport: 'Enter a three-letter airport code, such as AAA.',
	sameAirport: 'The destination must differ from the origin.',
	carrier: 'Enter a two-character airline code of letters or digits, such as ZZ.',
	cabin: 'Choose a cabin.',
	fareClass: 'Enter a one-letter fare class, such as Y.',
	priceEmpty: 'Enter the price in dollars and cents, such as 123.45.',
	price: 'Enter the price in dollars and cents, such as 123.45 or $1,234.50.',
	priceDecimals: 'Enter at most two decimal places, such as 123.45.',
	priceNegative: 'The price must not be negative.',
	priceTooLarge: 'The price is too large.',
	currency: 'Enter a three-letter currency code, such as USD.',
	pqpEmpty: 'Enter the PQP earned, as a whole number. Use 0 if none.',
	pqp: 'Enter PQP as a whole number of zero or more, such as 1250.',
	pqpTooLarge: 'The PQP is too large.',
	flownMiles: 'Enter flown miles as a whole number above zero, or leave it empty.',
	flownMilesZero: 'Flown miles must be above zero. Leave it empty if unknown.',
	flownMilesTooLarge: 'The flown miles are too large.'
} as const;

function text(form: FormData, name: FlightFormField): string {
	const entry = form.get(name);
	return typeof entry === 'string' ? entry : '';
}

// Upper-cases ASCII letters only, so that `ß` does not become `SS` and `ı` does not become `I`.
function code(raw: string): string {
	return raw.trim().replace(/[a-z]/g, (c) => c.toUpperCase());
}

/** True for a real calendar date written as `YYYY-MM-DD` with a four-digit year from 1000 on. */
export function isRealDate(date: string): boolean {
	const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
	if (!match) return false;
	const year = Number(match[1]);
	const month = Number(match[2]);
	const day = Number(match[3]);
	if (year < 1000 || month < 1 || month > 12 || day < 1) return false;
	const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
	const lengths = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
	return day <= lengths[month - 1];
}

type Parsed<T> = { value: T } | { error: string };

/**
 * Converts a price in dollars to integer cents with integer arithmetic only, never through a
 * float. It accepts an optional leading `$`, thousands commas in groups of three, and zero, one or
 * two decimal places: `123.45`, `$1,234.50`, `0`, `12`, `12.5`, `.5`. It rejects a leading zero
 * (`007`), a trailing point (`12.`), more than two decimal places, a negative sign, malformed
 * commas (`1,23`, `,123`, `1234,567`), any other character, and an amount above
 * `Number.MAX_SAFE_INTEGER` cents.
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
	if (cents > MAX_SAFE) return { error: MESSAGES.priceTooLarge };
	return { value: Number(cents) };
}

/**
 * Parses a whole number: `0`, or digits with no leading zero, with optional thousands commas in
 * groups of three. It rejects a sign, a decimal point, an exponent, a hex prefix, spaces and any
 * value above `Number.MAX_SAFE_INTEGER`. The error is `'syntax'` or `'range'`.
 */
export function parseWholeNumber(raw: string): { value: number } | { error: 'syntax' | 'range' } {
	const input = raw.trim();
	if (!WHOLE_NUMBER.test(input)) return { error: 'syntax' };
	const big = BigInt(input.replaceAll(',', ''));
	if (big > MAX_SAFE) return { error: 'range' };
	return { value: Number(big) };
}

/**
 * Validates the submitted flight form. On success it returns the contract's fields, without `id`.
 * On failure it returns one message per bad field and the submitted text, to fill the form again.
 */
export function parseFlightForm(form: FormData): FlightFormResult {
	const values: FlightFormValues = {
		departureDate: text(form, 'departureDate'),
		origin: text(form, 'origin'),
		destination: text(form, 'destination'),
		operatingCarrier: text(form, 'operatingCarrier'),
		marketingCarrier: text(form, 'marketingCarrier'),
		cabin: text(form, 'cabin'),
		fareClass: text(form, 'fareClass'),
		priceCents: text(form, 'priceCents'),
		currency: text(form, 'currency'),
		pqp: text(form, 'pqp'),
		pqf: form.has('pqf') ? 'on' : '',
		flownMiles: text(form, 'flownMiles')
	};
	const errors: FlightFormErrors = {};

	const departureDate = values.departureDate.trim();
	if (!isRealDate(departureDate)) errors.departureDate = MESSAGES.departureDate;

	const origin = code(values.origin);
	if (!/^[A-Z]{3}$/.test(origin)) errors.origin = MESSAGES.airport;
	const destination = code(values.destination);
	if (!/^[A-Z]{3}$/.test(destination)) errors.destination = MESSAGES.airport;
	else if (!errors.origin && origin === destination) errors.destination = MESSAGES.sameAirport;

	const operatingCarrier = code(values.operatingCarrier);
	if (!/^[A-Z0-9]{2}$/.test(operatingCarrier)) errors.operatingCarrier = MESSAGES.carrier;
	const marketingCarrier = code(values.marketingCarrier);
	if (!/^[A-Z0-9]{2}$/.test(marketingCarrier)) errors.marketingCarrier = MESSAGES.carrier;

	const cabin = CABINS.find((c) => c.value === values.cabin.trim())?.value;
	if (cabin === undefined) errors.cabin = MESSAGES.cabin;

	const fareClass = code(values.fareClass);
	if (!/^[A-Z]$/.test(fareClass)) errors.fareClass = MESSAGES.fareClass;

	const price = parsePriceCents(values.priceCents);
	if ('error' in price) errors.priceCents = price.error;

	const currency = code(values.currency) || DEFAULT_CURRENCY;
	if (!/^[A-Z]{3}$/.test(currency)) errors.currency = MESSAGES.currency;

	let pqp = 0;
	if (values.pqp.trim() === '') {
		errors.pqp = MESSAGES.pqpEmpty;
	} else {
		const parsed = parseWholeNumber(values.pqp);
		if ('error' in parsed) {
			errors.pqp = parsed.error === 'range' ? MESSAGES.pqpTooLarge : MESSAGES.pqp;
		} else {
			pqp = parsed.value;
		}
	}

	let flownMiles: number | null = null;
	if (values.flownMiles.trim() !== '') {
		const parsed = parseWholeNumber(values.flownMiles);
		if ('error' in parsed) {
			errors.flownMiles =
				parsed.error === 'range' ? MESSAGES.flownMilesTooLarge : MESSAGES.flownMiles;
		} else if (parsed.value === 0) {
			errors.flownMiles = MESSAGES.flownMilesZero;
		} else {
			flownMiles = parsed.value;
		}
	}

	if (Object.keys(errors).length > 0 || cabin === undefined || 'error' in price) {
		return { ok: false, errors, values };
	}

	return {
		ok: true,
		value: {
			departureDate,
			origin,
			destination,
			operatingCarrier,
			marketingCarrier,
			cabin,
			fareClass,
			priceCents: price.value,
			currency,
			pqp,
			pqf: form.has('pqf'),
			flownMiles
		}
	};
}
