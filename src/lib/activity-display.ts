// How a saved PQP activity row is shown in the activity list and on the edit form.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - PQP is held as a whole number of tenths, and this file MUST format it with integer arithmetic
//   only, never through a float, so that a value near the limit stays exact.
// - A date MUST be shown as the text it was stored as, never through a `Date`, which would shift it
//   by the time zone.
// - This file MUST stay usable from both the client and the server, so it MUST NOT import anything
//   from `src/lib/server/`, and it MUST NOT import `airports.ts`.
import type { ActivityFormValues } from './activity-form.ts';
import { withMinusSign } from './components/list-table.ts';

/** A saved PQP activity row's fields as the pages receive them. */
export interface SavedActivityFields {
	activityDate: string;
	description: string;
	pqpTenths: number;
	pqf: boolean;
	annualRecurring: boolean;
}

// A local copy of `flight-display.ts`'s helper, so that the activity pages import no flight code.
// Puts a comma between each group of three digits in a string of digits.
function groupDigits(digits: string): string {
	return digits.replace(/\B(?=(\d{3})+$)/g, ',');
}

// The parts of a whole number of tenths: its sign, its whole PQP and its tenths digit.
function partsOf(tenths: number): { negative: boolean; whole: string; tenth: number } {
	if (!Number.isSafeInteger(tenths)) throw new RangeError('Tenths is not a safe integer.');
	const big = BigInt(tenths);
	const absolute = big < 0n ? -big : big;
	return { negative: big < 0n, whole: String(absolute / 10n), tenth: Number(absolute % 10n) };
}

/**
 * PQP in a sentence or a dialog, with thousands commas, one decimal place only when it has one, and a
 * hyphen before a negative value: `250`, `1,250.5` and `-12.5`. The edit form's text comes from it.
 */
export function formatPqp(tenths: number): string {
	const { negative, whole, tenth } = partsOf(tenths);
	const fraction = tenth === 0 ? '' : `.${tenth}`;
	return `${negative ? '-' : ''}${groupDigits(whole)}${fraction}`;
}

/**
 * PQP in a number column, the activity list's and the import preview's (card #130), and on the years
 * page (card #143): as `formatPqp` writes it, with the minus sign U+2212 for a negative value, such as
 * `−12.5`.
 */
export function formatPqpCell(tenths: number): string {
	return withMinusSign(formatPqp(tenths));
}

/** PQP as the edit form shows it: as `formatPqp` writes it, without thousands commas. */
export function pqpToInputText(tenths: number): string {
	return formatPqp(tenths).replaceAll(',', '');
}

/**
 * The PQF as the list shows it, as the flight list does. It is a local copy, so that the activity
 * pages import no flight code.
 */
export function formatActivityPqf(pqf: boolean): string {
	return pqf ? 'Yes' : 'No';
}

/** The annual recurring mark as the list shows it, in the PQF's words. */
export function formatAnnualRecurring(annualRecurring: boolean): string {
	return annualRecurring ? 'Yes' : 'No';
}

/** The text to show for a saved row, for the edit form. */
export function activityToFormValues(activity: SavedActivityFields): ActivityFormValues {
	return {
		activityDate: activity.activityDate,
		description: activity.description,
		pqp: pqpToInputText(activity.pqpTenths),
		pqf: activity.pqf ? 'on' : '',
		annualRecurring: activity.annualRecurring ? 'on' : ''
	};
}

/**
 * Names one row in words, for a link's accessible name: `PQP activity Fictional seat purchase on
 * 2199-11-30`. A caller puts a verb in front, such as `Edit` or `Delete`.
 */
export function describeActivity(activity: { activityDate: string; description: string }): string {
	return `PQP activity ${activity.description} on ${activity.activityDate}`;
}
