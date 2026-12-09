// Reads a flight from the JSON body of an API request.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - The values are typed in JSON: a number is a JSON number, `priceCents` is a whole number of
//   cents and `pqf` is a boolean. A value of the wrong type is refused with a message for its
//   field, and nothing is converted: `"5"` is not 5, and `1` is not `true`.
// - `cabin`, `fareClass`, `priceCents` and `flownMiles` are optional: a missing or `null` value is
//   read as missing, which the rules accept and the server saves as null. Any other value MUST be
//   of the field's type and pass its rule, so an empty string is refused, as it was before the
//   fields were optional.
// - Every rule that decides whether a value is acceptable is in `flight-rules.ts`, which the form
//   uses as well. This file reads JSON types and nothing else.
// - `id`, `airline` and `currency` are read-only. They MUST be ignored when a body carries them,
//   whatever their value, because the server writes its own. Any other key that is not an editable
//   field MUST be refused.
// - This file MUST stay usable from both the client and the server, so it MUST NOT import anything
//   from `src/lib/server/`.
import { checkFlight, type FlightErrors, type FlightFields } from './flight-rules.ts';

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

/** The fields of a flight that the server writes, so a body's value for one is ignored. */
export const READ_ONLY_FIELDS = ['id', 'airline', 'currency'] as const;

/** The most unknown keys one answer reports, so that a body of many cannot make a larger answer. */
export const MAX_UNKNOWN_FIELDS = 20;

/** The messages for a value that is not read as the type its field takes. */
export const JSON_MESSAGES = {
	notObject: 'Send the flight as a JSON object.',
	required: 'This field is required.',
	notString: 'Send this field as a JSON string.',
	notNumber: 'Send this field as a JSON number.',
	notBoolean: 'Send this field as true or false.',
	unknown: 'This field is not part of a flight.'
} as const;

export type FlightJsonResult =
	| { ok: true; value: FlightFields & { flightNumber: number } }
	| {
			ok: false;
			/** A sentence for the whole body, when it is not an object. */
			detail: string;
			/** One message per field that failed, keyed by the name the body used. */
			errors: Record<string, string>;
	  };

const editable: ReadonlySet<string> = new Set(EDITABLE_FIELDS);
const readOnly: ReadonlySet<string> = new Set(READ_ONLY_FIELDS);

/**
 * Validates a parsed JSON body as a flight's editable fields. A required field that is missing or
 * `null` is refused, an optional one (`cabin`, `fareClass`, `priceCents` and `flownMiles`) that is
 * missing or `null` becomes `null`, and a field of the wrong JSON type is refused. It returns every
 * refusal at once, one per field.
 */
export function parseFlightJson(body: unknown): FlightJsonResult {
	if (typeof body !== 'object' || body === null || Array.isArray(body)) {
		return { ok: false, detail: JSON_MESSAGES.notObject, errors: {} };
	}

	// A Map, so that a key such as `__proto__` is an ordinary entry.
	const readErrors = new Map<string, string>();
	let unknownCount = 0;
	for (const key of Object.keys(body)) {
		if (editable.has(key) || readOnly.has(key)) continue;
		// Only the first `MAX_UNKNOWN_FIELDS` are named, but any one of them refuses the body.
		if (unknownCount++ < MAX_UNKNOWN_FIELDS) readErrors.set(key, JSON_MESSAGES.unknown);
	}

	/** The value of an editable field, or undefined when the body has none. */
	const raw = (name: (typeof EDITABLE_FIELDS)[number]): unknown => {
		const value: unknown = Object.hasOwn(body, name)
			? (body as Record<string, unknown>)[name]
			: undefined;
		return value === null ? undefined : value;
	};

	// Each of these reads a field as one JSON type. A missing or null value is refused, and so is a
	// value of another type, except that a missing optional value is `null`.
	const text = (name: (typeof EDITABLE_FIELDS)[number]): string => {
		const value = raw(name);
		if (typeof value === 'string') return value;
		readErrors.set(name, value === undefined ? JSON_MESSAGES.required : JSON_MESSAGES.notString);
		return '';
	};
	const optionalText = (name: (typeof EDITABLE_FIELDS)[number]): string | null => {
		const value = raw(name);
		if (typeof value === 'string') return value;
		if (value !== undefined) readErrors.set(name, JSON_MESSAGES.notString);
		return null;
	};
	const number = (name: (typeof EDITABLE_FIELDS)[number], optional = false): number | null => {
		const value = raw(name);
		if (typeof value === 'number') return value;
		if (value === undefined) {
			if (!optional) readErrors.set(name, JSON_MESSAGES.required);
		} else {
			readErrors.set(name, JSON_MESSAGES.notNumber);
		}
		return null;
	};
	const flag = (name: (typeof EDITABLE_FIELDS)[number]): boolean => {
		const value = raw(name);
		if (typeof value === 'boolean') return value;
		readErrors.set(name, value === undefined ? JSON_MESSAGES.required : JSON_MESSAGES.notBoolean);
		return false;
	};

	const checked = checkFlight({
		departureDate: text('departureDate'),
		origin: text('origin'),
		destination: text('destination'),
		flightNumber: number('flightNumber'),
		cabin: optionalText('cabin'),
		fareClass: optionalText('fareClass'),
		priceCents: number('priceCents', true),
		pqp: number('pqp'),
		pqf: flag('pqf'),
		flownMiles: number('flownMiles', true)
	});

	// A field that could not be read was passed to `checkFlight` as empty or missing, so the message
	// for how it was read replaces the rule's message for it. Unknown keys add to the errors.
	if (checked.ok && readErrors.size === 0) return { ok: true, value: checked.value };
	const ruleErrors: FlightErrors = checked.ok ? {} : checked.errors;
	return {
		ok: false,
		detail: 'The flight has fields that are not valid.',
		errors: { ...ruleErrors, ...Object.fromEntries(readErrors) }
	};
}
