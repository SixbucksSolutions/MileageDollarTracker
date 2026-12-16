// Reads a PQP activity row from the JSON body of an API request.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - The values are typed in JSON: `activityDate` and `description` are JSON strings, `pqp` is a
//   JSON number of PQP, not tenths, whose value has at most one decimal place (`12.50` is read as
//   12.5, and `12.25` is refused), `pqf` is the JSON number 0 or 1, and `annualRecurring` is a JSON
//   boolean. A value of the wrong type is refused with a message for its field, and nothing is
//   converted: `"12.5"` is not 12.5, `true` is not 1 and 1 is not `true`.
// - `pqf` and `annualRecurring` are optional: a missing or `null` one is 0 or `false`. A `PUT`
//   replaces every field, so one that leaves `annualRecurring` out clears the mark. The other three
//   are required, and a missing or `null` one is refused.
// - Every rule that decides whether a value is acceptable is in `pqp-activity-rules.ts`, which the
//   activity form uses as well. This file reads JSON types and nothing else, except `pqf` and
//   `annualRecurring`, whose rules already take any value and accept only their own type and a
//   missing one.
// - `id` is read-only. It MUST be ignored when a body carries it, whatever its value, because the
//   server writes its own. Any other key that is not an editable field MUST be refused.
// - This file MUST stay usable from both the client and the server, so it MUST NOT import anything
//   from `src/lib/server/`.
import { checkPqpActivity, type PqpActivityFields } from './pqp-activity-rules.ts';

/** The fields of a PQP activity row that a body MAY carry, besides the read-only ones. */
export const PQP_ACTIVITY_EDITABLE_FIELDS = [
	'activityDate',
	'description',
	'pqp',
	'pqf',
	'annualRecurring'
] as const;

/** The fields of a PQP activity row that the server writes, so a body's value for one is ignored. */
export const PQP_ACTIVITY_READ_ONLY_FIELDS = ['id'] as const;

/** The most unknown keys one answer reports, so that a body of many cannot make a larger answer. */
export const MAX_UNKNOWN_PQP_ACTIVITY_FIELDS = 20;

/** The messages for a value that is not read as the type its field takes. */
export const PQP_ACTIVITY_JSON_MESSAGES = {
	notObject: 'Send the PQP activity as a JSON object.',
	invalid: 'The PQP activity has fields that are not valid.',
	required: 'This field is required.',
	notString: 'Send this field as a JSON string.',
	notNumber: 'Send this field as a JSON number.',
	unknown: 'This field is not part of a PQP activity row.'
} as const;

export type PqpActivityJsonResult =
	| { ok: true; value: PqpActivityFields }
	| {
			ok: false;
			/** A sentence for the whole body. */
			detail: string;
			/** One message per field that failed, keyed by the name the body used. */
			errors: Record<string, string>;
	  };

type Field = (typeof PQP_ACTIVITY_EDITABLE_FIELDS)[number];

const editable: ReadonlySet<string> = new Set(PQP_ACTIVITY_EDITABLE_FIELDS);
const readOnly: ReadonlySet<string> = new Set(PQP_ACTIVITY_READ_ONLY_FIELDS);

/**
 * Validates a parsed JSON body as a PQP activity row's editable fields, and returns them with the
 * PQP in tenths. It returns every refusal at once, one per field.
 */
export function parsePqpActivityJson(body: unknown): PqpActivityJsonResult {
	if (typeof body !== 'object' || body === null || Array.isArray(body)) {
		return { ok: false, detail: PQP_ACTIVITY_JSON_MESSAGES.notObject, errors: {} };
	}

	// A Map, so that a key such as `__proto__` is an ordinary entry.
	const readErrors = new Map<string, string>();
	let unknownCount = 0;
	for (const key of Object.keys(body)) {
		if (editable.has(key) || readOnly.has(key)) continue;
		// Only the first `MAX_UNKNOWN_PQP_ACTIVITY_FIELDS` are named, but any one refuses the body.
		if (unknownCount++ < MAX_UNKNOWN_PQP_ACTIVITY_FIELDS) {
			readErrors.set(key, PQP_ACTIVITY_JSON_MESSAGES.unknown);
		}
	}

	/** The value of an editable field, or undefined when the body has none or it is `null`. */
	const raw = (name: Field): unknown => {
		const value: unknown = Object.hasOwn(body, name)
			? (body as Record<string, unknown>)[name]
			: undefined;
		return value === null ? undefined : value;
	};

	const text = (name: Field): string | null => {
		const value = raw(name);
		if (typeof value === 'string') return value;
		readErrors.set(
			name,
			value === undefined
				? PQP_ACTIVITY_JSON_MESSAGES.required
				: PQP_ACTIVITY_JSON_MESSAGES.notString
		);
		return null;
	};
	const number = (name: Field): number | null => {
		const value = raw(name);
		if (typeof value === 'number') return value;
		readErrors.set(
			name,
			value === undefined
				? PQP_ACTIVITY_JSON_MESSAGES.required
				: PQP_ACTIVITY_JSON_MESSAGES.notNumber
		);
		return null;
	};

	const checked = checkPqpActivity({
		activityDate: text('activityDate') ?? '',
		description: text('description'),
		pqp: number('pqp'),
		pqf: raw('pqf'),
		annualRecurring: raw('annualRecurring')
	});

	// A field that could not be read was passed to `checkPqpActivity` as empty or missing, so the
	// message for how it was read replaces the rule's message for it. Unknown keys add to the errors.
	if (checked.ok && readErrors.size === 0) return { ok: true, value: checked.value };
	const ruleErrors: Record<string, string> = checked.ok ? {} : { ...checked.errors };
	return {
		ok: false,
		detail: PQP_ACTIVITY_JSON_MESSAGES.invalid,
		errors: { ...ruleErrors, ...Object.fromEntries(readErrors) }
	};
}
