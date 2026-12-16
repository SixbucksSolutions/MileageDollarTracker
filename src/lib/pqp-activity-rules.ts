// The rules a PQP activity row's fields must satisfy, shared by the activity form and the JSON API.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - A PQP activity row is PQP that does not come from a United flight: a purchase, card spend,
//   starter PQP or a partner flight, kept in the `pqp_activity` table of migration 0006.
// - `annualRecurring` marks a row whose PQP comes once a year, such as starter PQP (card #149). It
//   MUST NOT change any total or standing: a marked row's PQP counts in full.
// - Every rule that decides whether a field's value is acceptable MUST live in this file, so that
//   the form and the API cannot drift apart, as `flight-rules.ts` does for flights. Each caller turns
//   its own input into a `PqpActivityCandidate`, and `checkPqpActivity` decides. How an input is read
//   stays with the caller, and a failure to read a value has its own message there.
// - PQP is stored and summed as a whole number of tenths of a PQP, `pqpTenths`, so that a sum is
//   exact. `PQP_TENTHS_PER_PQP`, `pqpToTenths` and `pqpFromTenths` are the only conversions, and code
//   that adds PQP MUST add tenths and convert the total, never add PQP values as floats.
// - This file MUST stay usable from both the client and the server, so it MUST NOT import anything
//   from `src/lib/server/`, and it MUST NOT import `flight-rules.ts` or `airports.ts`, which would
//   load the airport table into every page that checks an activity row.
import { isRealDate } from './calendar-date.ts';

/** The number of stored units in one PQP: PQP is stored as a whole number of tenths. */
export const PQP_TENTHS_PER_PQP = 10;

/** The most characters a description holds, counted in Unicode code points as SQLite counts them. */
export const MAX_DESCRIPTION_LENGTH = 200;

/**
 * The largest PQP, positive or negative, that one row holds. It is far above any real posting, and
 * low enough that a sum of many rows' tenths stays a safe integer and within SQLite's integer range.
 */
export const MAX_PQP = 1_000_000;

/** `MAX_PQP` in tenths, the largest absolute value of `pqp_tenths` that the table accepts. */
export const MAX_PQP_TENTHS = MAX_PQP * PQP_TENTHS_PER_PQP;

/** A PQP activity row's editable fields in their canonical form, without the `id` a saved row has. */
export interface PqpActivityFields {
	/** The date United posted the activity, `YYYY-MM-DD`. */
	activityDate: string;
	/** The activity as United or Terry wrote it, trimmed, of 1 to 200 printable characters. */
	description: string;
	/** The PQP in tenths: a whole number other than 0, which MAY be negative. 12.5 PQP is 125. */
	pqpTenths: number;
	/** True only for a partner flight that earned a PQF. */
	pqf: boolean;
	/** True for PQP that comes once a year, such as starter PQP. */
	annualRecurring: boolean;
}

export type PqpActivityField = 'activityDate' | 'description' | 'pqp' | 'pqf' | 'annualRecurring';

/**
 * One human-readable message per field that failed. The PQP's message is keyed `pqp`, the name a
 * person and the API see, not `pqpTenths`.
 */
export type PqpActivityErrors = Partial<Record<PqpActivityField, string>>;

/** The messages of the rules. */
export const PQP_ACTIVITY_MESSAGES = {
	activityDate: 'Enter a real date as YYYY-MM-DD, such as 2199-11-30.',
	descriptionEmpty: 'Enter a description, such as Seat purchase.',
	descriptionTooLong: `Enter a description of at most ${MAX_DESCRIPTION_LENGTH} characters.`,
	descriptionCharacters:
		'Enter a description without tabs, line breaks or other control characters.',
	pqpEmpty: 'Enter the PQP, a number other than 0, such as 250 or -12.5.',
	pqp: 'Enter the PQP as a number with at most one decimal place, such as 250 or -12.5.',
	pqpZero: 'Enter a PQP other than 0.',
	pqpTooLarge: 'Enter a PQP between -1,000,000 and 1,000,000.',
	pqf: 'Enter a PQF of 0 or 1: 1 only for a partner flight that earned one.',
	annualRecurring: 'Enter true or false: true only for PQP that comes once a year.'
} as const;

/** The outcome of one rule: the accepted value, or the message for a refusal. */
export type Check<T> = { value: T } | { error: string };

/**
 * The PQP as a whole number of tenths, or null when it is not a finite number with at most one
 * decimal place, or its tenths are beyond `MAX_PQP_TENTHS`. It does not refuse 0; `checkPqp` does.
 *
 * A number such as 12.3 is accepted because the tenths divided by ten give back exactly the same
 * number, so a JSON number with one decimal place always converts, and 0.1 + 0.2 does not.
 */
export function pqpToTenths(pqp: number): number | null {
	if (!Number.isFinite(pqp)) return null;
	const tenths = Math.round(pqp * PQP_TENTHS_PER_PQP);
	if (Math.abs(tenths) > MAX_PQP_TENTHS) return null;
	if (tenths / PQP_TENTHS_PER_PQP !== pqp) return null;
	// Adding zero turns -0 into 0.
	return tenths + 0;
}

/** The PQP that a whole number of tenths stands for, such as 12.5 for 125. */
export function pqpFromTenths(tenths: number): number {
	return tenths / PQP_TENTHS_PER_PQP;
}

/** The activity date: a real date, surrounding spaces ignored. */
export function checkActivityDate(raw: string): Check<string> {
	const date = raw.trim();
	return isRealDate(date) ? { value: date } : { error: PQP_ACTIVITY_MESSAGES.activityDate };
}

// Control characters, line and paragraph separators, a lone surrogate, which a JavaScript string can
// hold and UTF-8 cannot, and format characters, such as a zero-width space or a right-to-left
// override, which are invisible or reorder the text. A tab or a line break is refused, because a
// description is one line. The zero-width non-joiner and joiner, U+200C and U+200D, are allowed,
// because some scripts and emoji need them.
const UNPRINTABLE = /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]|(?![\u200C\u200D])\p{Cf}/u;

/**
 * The description: trimmed, then 1 to `MAX_DESCRIPTION_LENGTH` characters counted in code points,
 * with no control character, line separator, lone surrogate or format character other than U+200C
 * and U+200D. Null is a missing value.
 */
export function checkDescription(raw: string | null): Check<string> {
	if (raw === null) return { error: PQP_ACTIVITY_MESSAGES.descriptionEmpty };
	const description = raw.trim();
	if (description === '') return { error: PQP_ACTIVITY_MESSAGES.descriptionEmpty };
	if (UNPRINTABLE.test(description)) return { error: PQP_ACTIVITY_MESSAGES.descriptionCharacters };
	if ([...description].length > MAX_DESCRIPTION_LENGTH) {
		return { error: PQP_ACTIVITY_MESSAGES.descriptionTooLong };
	}
	return { value: description };
}

/**
 * The PQP, as a number of PQP: at most one decimal place, positive or negative, not 0, and returned
 * as tenths. Null is a missing value.
 */
export function checkPqp(value: number | null): Check<number> {
	if (value === null) return { error: PQP_ACTIVITY_MESSAGES.pqpEmpty };
	if (Number.isFinite(value) && Math.abs(value) > MAX_PQP) {
		return { error: PQP_ACTIVITY_MESSAGES.pqpTooLarge };
	}
	const tenths = pqpToTenths(value);
	if (tenths === null) return { error: PQP_ACTIVITY_MESSAGES.pqp };
	if (tenths === 0) return { error: PQP_ACTIVITY_MESSAGES.pqpZero };
	return { value: tenths };
}

/**
 * The PQF: 1 is a PQF, 0 is none, and null or undefined, a missing value, is none, the default.
 * Anything else, a boolean included, is refused, because the contract is 0 or 1; a form turns its
 * checkbox into 0 or 1 itself.
 */
export function checkPqf(value: unknown): Check<boolean> {
	if (value === null || value === undefined || value === 0) return { value: false };
	if (value === 1) return { value: true };
	return { error: PQP_ACTIVITY_MESSAGES.pqf };
}

/**
 * Whether the PQP comes once a year: null or undefined, a missing value, is false, the default.
 * Anything but a boolean, 0 and 1 included, is refused, because the contract is a boolean.
 */
export function checkAnnualRecurring(value: unknown): Check<boolean> {
	if (value === null || value === undefined) return { value: false };
	if (typeof value === 'boolean') return { value };
	return { error: PQP_ACTIVITY_MESSAGES.annualRecurring };
}

/**
 * A row's fields as a caller has read them, before any rule is applied. Text is whatever the caller
 * was given, a number is a value it could read as a number, and `null` is a value it found missing.
 * `pqp` is in PQP, not tenths.
 */
export interface PqpActivityCandidate {
	activityDate: string;
	description: string | null;
	pqp: number | null;
	/** 0, 1, or null or undefined when missing. Any other value is kept here so the rule refuses it. */
	pqf?: unknown;
	/** A boolean, or null or undefined when missing. Any other value is kept for the rule to refuse. */
	annualRecurring?: unknown;
}

export type PqpActivityCheck =
	{ ok: true; value: PqpActivityFields } | { ok: false; errors: PqpActivityErrors };

/**
 * Applies every rule to a candidate. It returns the row's fields in their canonical form, with the
 * PQP in tenths, or one message for each field that a rule refused.
 */
export function checkPqpActivity(candidate: PqpActivityCandidate): PqpActivityCheck {
	const activityDate = checkActivityDate(candidate.activityDate);
	const description = checkDescription(candidate.description);
	const pqp = checkPqp(candidate.pqp);
	const pqf = checkPqf(candidate.pqf);
	const annualRecurring = checkAnnualRecurring(candidate.annualRecurring);

	if (
		'error' in activityDate ||
		'error' in description ||
		'error' in pqp ||
		'error' in pqf ||
		'error' in annualRecurring
	) {
		const errors: PqpActivityErrors = {};
		if ('error' in activityDate) errors.activityDate = activityDate.error;
		if ('error' in description) errors.description = description.error;
		if ('error' in pqp) errors.pqp = pqp.error;
		if ('error' in pqf) errors.pqf = pqf.error;
		if ('error' in annualRecurring) errors.annualRecurring = annualRecurring.error;
		return { ok: false, errors };
	}

	return {
		ok: true,
		value: {
			activityDate: activityDate.value,
			description: description.value,
			pqpTenths: pqp.value,
			pqf: pqf.value,
			annualRecurring: annualRecurring.value
		}
	};
}
