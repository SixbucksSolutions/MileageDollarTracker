// Judges the raw HTML of each page, fetched with no JavaScript, for the shell check. scripts/check-shell.js
// uses it; scripts/shell-verdict.spec.js tests it.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - Server-side rendering is off for every page, so a page's address answers with the app shell alone,
//   and the shell MUST carry no data (README, Development). A page's own data arrives after the shell
//   loads, from the API, in the browser.
// - A page's HTML MUST answer 200 and carry both `PAGE_MARKS` of scripts/deploy-access-verdict.js,
//   which the deploy's checks use to recognise the app's page, and MUST carry none of `SEED_ONLY`.
// - `SEED_ONLY` is values that only `e2e/seed.sql` produces and that the shell's static text and the
//   airport table do not, so that finding one in a page is a leak and never a coincidence. Each one
//   MUST appear in `e2e/seed.sql`, which scripts/shell-verdict.spec.js checks, so that a change to
//   the seed cannot leave this list checking for a value that no longer exists.
// - A reason names the page and the check that failed, and for a seeded value, only its index in
//   `SEED_ONLY`, never the value or any other text of the page.
import { PAGE_MARKS } from './deploy-access-verdict.js';

/** Values only the seed produces. They are fictional, and the seed's file says so. */
export const SEED_ONLY = [
	// The phone guard's PQP total.
	'10,700.6',
	// The flights' unique ids, the first of which is the seeded flight's edit page.
	'00000000-0000-4000-8000-000000009990',
	'00000000-0000-4000-8000-000000009999',
	// The seeded activity rows' ids and descriptions.
	'00000000-0000-4000-8000-000000009890',
	'Fictional seat purchase with a long description for the phone guard',
	'Fictional card spend',
	// The seeded flights' numbers, written as the pages would write them.
	'9990',
	'9995',
	'9999'
];

/**
 * Whether a body carries the seeded value at `index`.
 * @param {string} body
 * @param {number} index
 */
function carries(body, index) {
	const value = SEED_ONLY[index];
	// A flight number is a whole number, so it MUST NOT match inside a longer run of digits.
	return /^\d+$/.test(value)
		? new RegExp(`(?<![\\d.,#-])${value}(?![\\d.,-])`).test(body)
		: body.includes(value);
}

/**
 * Returns { ok, reasons } for one page's answer. The reasons are empty when it is ok.
 * @param {{ path: string, status: number, body: string }} page
 * @returns {{ ok: boolean, reasons: string[] }}
 */
export function judgeShell({ path, status, body }) {
	/** @type {string[]} */
	const reasons = [];
	if (status !== 200) reasons.push(`${path} answered ${status}, not 200.`);
	for (const mark of PAGE_MARKS) {
		if (!body.includes(mark)) reasons.push(`${path} lacks the page mark ${JSON.stringify(mark)}.`);
	}
	SEED_ONLY.forEach((_, index) => {
		if (carries(body, index)) {
			reasons.push(
				`${path} carries seeded value number ${index} of SEED_ONLY, so the shell has data.`
			);
		}
	});
	return { ok: reasons.length === 0, reasons };
}
