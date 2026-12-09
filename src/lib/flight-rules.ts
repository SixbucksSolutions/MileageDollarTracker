// The rules a flight's fields must satisfy, shared by the flight form and the JSON API.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - Every rule that decides whether a field's value is acceptable MUST live in this file, so that
//   the form (`flight-form.ts`) and the API (`flight-json.ts`) cannot drift apart. Each of them
//   turns its own input into the typed values of a `FlightCandidate`, and `checkFlight` decides.
// - What stays outside this file is only how an input is read: the form's text syntax (thousands
//   commas, a `$`, dollars instead of cents) and the API's JSON types. A failure to read a value
//   has its own message in the caller. A rule's failure has its message here, so the same rule
//   gives the same message on both paths.
// - This file MUST stay usable from both the client and the server, so it MUST NOT import anything
//   from `src/lib/server/`. The rules follow the flight contract of epic v0.02, which the
//   database's CHECK constraints enforce as well.

/** The cabins, in the order the form lists them, with the labels it shows. */
export const CABINS = [
	{ value: 'economy', label: 'Economy' },
	{ value: 'premium_economy', label: 'Premium economy' },
	{ value: 'business', label: 'Business' },
	{ value: 'first', label: 'First' }
] as const;

export type Cabin = (typeof CABINS)[number]['value'];

/** A flight's editable fields as the contract defines them, without the `id` a saved flight has. */
export interface FlightFields {
	/** Calendar date in the departure airport's local time, `YYYY-MM-DD`. */
	departureDate: string;
	origin: string;
	destination: string;
	/**
	 * A whole number from 1 to 9999. It is required on the form and in the API, but a flight saved
	 * before the field existed has none, so a saved flight's value MAY be null.
	 */
	flightNumber: number | null;
	cabin: Cabin;
	fareClass: string;
	/** Integer cents. */
	priceCents: number;
	pqp: number;
	pqf: boolean;
	/** A whole number greater than zero, or null when it was left empty. */
	flownMiles: number | null;
}

export type FlightField = keyof FlightFields;

/** One human-readable message per field that failed. */
export type FlightErrors = Partial<Record<FlightField, string>>;

/** The largest whole number a JavaScript number holds exactly. */
export const MAX_SAFE = Number.MAX_SAFE_INTEGER;

/** The messages of the rules, and the messages of the form's text syntax, which only it uses. */
export const MESSAGES = {
	departureDate: 'Enter a real date as YYYY-MM-DD, such as 2199-11-30.',
	airport: 'Enter a three-letter airport code, such as AAA.',
	sameAirport: 'The destination is the same as the origin.',
	flightNumberEmpty: 'Enter the flight number, a whole number from 1 to 9999.',
	flightNumber: 'Enter the flight number as a whole number from 1 to 9999, with no leading zero.',
	cabin: 'Choose a cabin.',
	fareClass: 'Enter a one-letter fare class, such as Y.',
	priceEmpty: 'Enter the price in dollars and cents, such as 123.45.',
	price: 'Enter the price in dollars and cents, such as 123.45 or $1,234.50.',
	priceDecimals: 'Enter at most two decimal places, such as 123.45.',
	priceNegative: 'Enter a price of zero or more.',
	priceTooLarge: 'The price is too large.',
	// The one message of the price that only a typed value can need: cents that are not whole.
	priceCentsWhole: 'Enter the price as a whole number of cents, such as 12345.',
	pqpEmpty: 'Enter the PQP earned, as a whole number. Use 0 if none.',
	pqp: 'Enter PQP as a whole number of zero or more, such as 1250.',
	pqpTooLarge: 'The PQP is too large.',
	flownMiles: 'Enter flown miles as a whole number above zero, or leave it empty.',
	flownMilesZero: 'Enter flown miles above zero, or leave it empty.',
	flownMilesTooLarge: 'The flown miles are too large.'
} as const;

/** The outcome of one rule: the accepted value, or the message for a refusal. */
export type Check<T> = { value: T } | { error: string };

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

// Trims a code and upper-cases ASCII letters only, so that `ß` does not become `SS` and `ı` does
// not become `I`.
function code(raw: string): string {
	return raw.trim().replace(/[a-z]/g, (c) => c.toUpperCase());
}

/** The departure date: a real date, surrounding spaces ignored. */
export function checkDepartureDate(raw: string): Check<string> {
	const date = raw.trim();
	return isRealDate(date) ? { value: date } : { error: MESSAGES.departureDate };
}

/** An airport code: three ASCII letters, upper-cased, surrounding spaces ignored. */
export function checkAirport(raw: string): Check<string> {
	const airport = code(raw);
	return /^[A-Z]{3}$/.test(airport) ? { value: airport } : { error: MESSAGES.airport };
}

/** The route: each code is an airport, and the destination is not the origin. */
export function checkRoute(
	origin: string,
	destination: string
): { origin: Check<string>; destination: Check<string> } {
	const checkedOrigin = checkAirport(origin);
	let checkedDestination = checkAirport(destination);
	if (
		'value' in checkedDestination &&
		'value' in checkedOrigin &&
		checkedOrigin.value === checkedDestination.value
	) {
		checkedDestination = { error: MESSAGES.sameAirport };
	}
	return { origin: checkedOrigin, destination: checkedDestination };
}

/** The flight number: a whole number from 1 to 9999. Null is a missing value. */
export function checkFlightNumber(value: number | null): Check<number> {
	if (value === null) return { error: MESSAGES.flightNumberEmpty };
	return Number.isInteger(value) && value >= 1 && value <= 9999
		? { value }
		: { error: MESSAGES.flightNumber };
}

/** The cabin: one of `CABINS`, surrounding spaces ignored. */
export function checkCabin(raw: string): Check<Cabin> {
	const cabin = CABINS.find((c) => c.value === raw.trim())?.value;
	return cabin === undefined ? { error: MESSAGES.cabin } : { value: cabin };
}

/** The fare class: one ASCII letter, upper-cased, surrounding spaces ignored. */
export function checkFareClass(raw: string): Check<string> {
	const fareClass = code(raw);
	return /^[A-Z]$/.test(fareClass) ? { value: fareClass } : { error: MESSAGES.fareClass };
}

/**
 * The price in integer cents: zero or more, a whole number, and no larger than
 * `Number.MAX_SAFE_INTEGER`. Null is a missing value.
 */
export function checkPriceCents(value: number | null): Check<number> {
	if (value === null) return { error: MESSAGES.priceEmpty };
	if (value < 0) return { error: MESSAGES.priceNegative };
	if (value > MAX_SAFE) return { error: MESSAGES.priceTooLarge };
	if (!Number.isInteger(value)) return { error: MESSAGES.priceCentsWhole };
	// Adding zero turns the JSON number -0 into 0.
	return { value: value + 0 };
}

/**
 * The PQP earned: a whole number of zero or more, no larger than `Number.MAX_SAFE_INTEGER`. Null is
 * a missing value.
 */
export function checkPqp(value: number | null): Check<number> {
	if (value === null) return { error: MESSAGES.pqpEmpty };
	if (!Number.isInteger(value) || value < 0) return { error: MESSAGES.pqp };
	if (value > MAX_SAFE) return { error: MESSAGES.pqpTooLarge };
	return { value: value + 0 };
}

/**
 * The flown miles: a whole number above zero, no larger than `Number.MAX_SAFE_INTEGER`, or null
 * when the value is left out, which is allowed.
 */
export function checkFlownMiles(value: number | null): Check<number | null> {
	if (value === null) return { value: null };
	if (!Number.isInteger(value) || value < 0) return { error: MESSAGES.flownMiles };
	if (value === 0) return { error: MESSAGES.flownMilesZero };
	if (value > MAX_SAFE) return { error: MESSAGES.flownMilesTooLarge };
	return { value };
}

/**
 * A flight's fields as a caller has read them, before any rule is applied. Text is whatever the
 * caller was given, a number or `null` is a value it could read as a number or found missing, and
 * `pqf` is already a boolean.
 */
export interface FlightCandidate {
	departureDate: string;
	origin: string;
	destination: string;
	flightNumber: number | null;
	cabin: string;
	fareClass: string;
	priceCents: number | null;
	pqp: number | null;
	pqf: boolean;
	flownMiles: number | null;
}

export type FlightCheck =
	| { ok: true; value: FlightFields & { flightNumber: number } }
	| { ok: false; errors: FlightErrors };

/**
 * Applies every rule to a candidate. It returns the flight's fields in their canonical form, or one
 * message for each field that a rule refused. Both the form and the API call it, and it is the only
 * place that decides whether a flight's values are acceptable.
 */
export function checkFlight(candidate: FlightCandidate): FlightCheck {
	const errors: FlightErrors = {};

	const departureDate = checkDepartureDate(candidate.departureDate);
	if ('error' in departureDate) errors.departureDate = departureDate.error;

	const route = checkRoute(candidate.origin, candidate.destination);
	if ('error' in route.origin) errors.origin = route.origin.error;
	if ('error' in route.destination) errors.destination = route.destination.error;

	const flightNumber = checkFlightNumber(candidate.flightNumber);
	if ('error' in flightNumber) errors.flightNumber = flightNumber.error;

	const cabin = checkCabin(candidate.cabin);
	if ('error' in cabin) errors.cabin = cabin.error;

	const fareClass = checkFareClass(candidate.fareClass);
	if ('error' in fareClass) errors.fareClass = fareClass.error;

	const priceCents = checkPriceCents(candidate.priceCents);
	if ('error' in priceCents) errors.priceCents = priceCents.error;

	const pqp = checkPqp(candidate.pqp);
	if ('error' in pqp) errors.pqp = pqp.error;

	const flownMiles = checkFlownMiles(candidate.flownMiles);
	if ('error' in flownMiles) errors.flownMiles = flownMiles.error;

	if (
		'error' in departureDate ||
		'error' in route.origin ||
		'error' in route.destination ||
		'error' in flightNumber ||
		'error' in cabin ||
		'error' in fareClass ||
		'error' in priceCents ||
		'error' in pqp ||
		'error' in flownMiles
	) {
		return { ok: false, errors };
	}

	return {
		ok: true,
		value: {
			departureDate: departureDate.value,
			origin: route.origin.value,
			destination: route.destination.value,
			flightNumber: flightNumber.value,
			cabin: cabin.value,
			fareClass: fareClass.value,
			priceCents: priceCents.value,
			pqp: pqp.value,
			pqf: candidate.pqf,
			flownMiles: flownMiles.value
		}
	};
}
