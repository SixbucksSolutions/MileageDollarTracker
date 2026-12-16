// Reading the PQP activity form, which the add and edit pages run in the browser before they send
// the row through the API.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - This file MUST stay usable from both the client and the server, so it MUST NOT import anything
//   from `src/lib/server/`, and it MUST NOT import `flight-rules.ts` or `airports.ts`, which would
//   load the airport table into the activity pages.
// - This file reads the form's text. Every rule that decides whether a value is acceptable is in
//   `pqp-activity-rules.ts`, which the JSON API uses as well, and a rule MUST NOT be written here,
//   because the form and the API would then drift apart. The one thing decided here is how the PQP's
//   text is read as a number, with its own message when it cannot be.
// - The PQP is typed in PQP, such as `250`, `1,250.5` or `-12.5`, with at most one decimal place.
//   A sign is a minus only. The request body carries the PQP as a number of PQP and the PQF as
//   the number 0 or 1, as the API's contract says, and a checkbox is turned into 0 or 1 here.
// - `annualRecurring` is read as a checkbox is, `'on'` or absent, and the body carries it as a
//   boolean. The form has no control for it yet (E1.04-T02-S07 adds one) and MUST carry a saved
//   row's mark through unchanged, because the API reads a `PUT` without the field as false.
import {
	PQP_ACTIVITY_MESSAGES,
	checkPqpActivity,
	pqpFromTenths,
	type PqpActivityErrors,
	type PqpActivityField
} from './pqp-activity-rules.ts';

export type ActivityFormField = PqpActivityField;

/** The form's text, one string per field, for showing in the form. A checked box is `'on'`. */
export type ActivityFormValues = Record<ActivityFormField, string>;

/** One human-readable message per field that failed. */
export type ActivityFormErrors = PqpActivityErrors;

/** What the API takes in a `POST` or `PUT`: the five editable fields, in the API's own types. */
export interface ActivityFormValue {
	activityDate: string;
	description: string;
	/** The PQP in PQP, with at most one decimal place and never 0. */
	pqp: number;
	/** 1 for a partner flight that earned a PQF, 0 otherwise. */
	pqf: 0 | 1;
	/** True for PQP that comes once a year. */
	annualRecurring: boolean;
}

export type ActivityFormResult =
	| { ok: true; value: ActivityFormValue }
	| { ok: false; errors: ActivityFormErrors; values: ActivityFormValues };

/** The text for a form that has not been filled in: every field empty. */
export function emptyActivityFormValues(): ActivityFormValues {
	return { activityDate: '', description: '', pqp: '', pqf: '', annualRecurring: '' };
}

// A PQP as typed: an optional minus, then a whole part, `0` or digits with no leading zero and with
// optional thousands commas in groups of exactly three, and an optional fraction. The whole part MAY
// be left out when there is a fraction (`.5`), and the fraction MAY be any number of digits here,
// because the rule for the field refuses more than one and gives its own message.
const PQP_TEXT = /^(-)?(?:(0|[1-9]\d*|[1-9]\d{0,2}(?:,\d{3})+)(?:\.(\d*))?|\.(\d+))$/;

/**
 * Reads the PQP's text as a number of PQP. A blank text is `{ value: null }`, which the rule reads
 * as a missing value. Text that is not a number with at most one decimal place is the rule's
 * message for it. The text MAY carry thousands commas and MAY start with a minus. A number too large
 * to be finite is given the message for a PQP out of range.
 */
export function parsePqpText(raw: string): { value: number | null } | { error: string } {
	const input = raw.trim().replace(/^−/, '-');
	if (input === '') return { value: null };
	const match = PQP_TEXT.exec(input);
	if (!match) return { error: PQP_ACTIVITY_MESSAGES.pqp };
	const [, minus, whole, wholeFraction, onlyFraction] = match;
	const fraction = wholeFraction ?? onlyFraction ?? '';
	// A trailing point (`12.`) is not a number, and more than one decimal place is refused.
	if (wholeFraction === '' || fraction.length > 1) return { error: PQP_ACTIVITY_MESSAGES.pqp };
	const number = Number(`${minus ?? ''}${(whole ?? '0').replaceAll(',', '')}.${fraction || '0'}`);
	if (!Number.isFinite(number)) return { error: PQP_ACTIVITY_MESSAGES.pqpTooLarge };
	return { value: number };
}

function text(form: FormData, name: 'activityDate' | 'description' | 'pqp'): string {
	const entry = form.get(name);
	return typeof entry === 'string' ? entry : '';
}

/**
 * Validates the submitted activity form. On success it returns the API's fields, with the PQP in
 * PQP, the PQF as 0 or 1 and the annual recurring mark as a boolean. On failure it returns one
 * message per bad field and the submitted text, to fill the form again.
 */
export function parseActivityForm(form: FormData): ActivityFormResult {
	const values: ActivityFormValues = {
		activityDate: text(form, 'activityDate'),
		description: text(form, 'description'),
		pqp: text(form, 'pqp'),
		pqf: form.has('pqf') ? 'on' : '',
		annualRecurring: form.has('annualRecurring') ? 'on' : ''
	};

	// The message for a PQP that cannot be read as a number replaces the rule's message for it, and
	// the PQP is passed to the rule as missing.
	const readErrors: ActivityFormErrors = {};
	let pqp: number | null = null;
	const read = parsePqpText(values.pqp);
	if ('error' in read) readErrors.pqp = read.error;
	else pqp = read.value;

	const checked = checkPqpActivity({
		activityDate: values.activityDate,
		description: values.description,
		pqp,
		pqf: form.has('pqf') ? 1 : 0,
		annualRecurring: form.has('annualRecurring')
	});

	if (!checked.ok) return { ok: false, errors: { ...checked.errors, ...readErrors }, values };
	if (Object.keys(readErrors).length > 0) return { ok: false, errors: readErrors, values };
	const { activityDate, description, pqpTenths, pqf, annualRecurring } = checked.value;
	return {
		ok: true,
		value: {
			activityDate,
			description,
			pqp: pqpFromTenths(pqpTenths),
			pqf: pqf ? 1 : 0,
			annualRecurring
		}
	};
}
