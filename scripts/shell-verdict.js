// Judges the raw HTML of each page, fetched with no JavaScript, for the shell check.
// scripts/check-shell.js uses it; scripts/shell-verdict.spec.js tests it.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - Server-side rendering is off for every page, so a page's address answers with the app shell
//   alone, and the shell MUST carry no data (README, Development). A page's own data arrives after
//   the shell loads, from the API, in the browser.
// - A page's HTML MUST answer 200 and carry both `PAGE_MARKS` of scripts/deploy-access-verdict.js,
//   which the deploy's checks use to recognise the app's page, and MUST carry none of `SEED_ONLY`.
// - `SEED_ONLY` is values that only `e2e/seed.sql` produces and that the shell's static text and
//   the airport table do not, so that finding one in a page is a leak and never a coincidence. Each
//   one MUST appear in `e2e/seed.sql`, which scripts/shell-verdict.spec.js checks, so that a change
//   to the seed cannot leave this list checking for a value that no longer exists. The exceptions
//   are `10,700.6`, `10700.6` and `10,700 PQP`, which pages and the API compute from the seed's
//   rows, so the file does not contain them: the spec checks that the seed's PQP adds up to
//   10,700.6.
// - `/pace` shows no seeded id, description or flight number, so it carries `10,700 PQP`, the
//   whole-PQP year-end projection that its date line, December 31, makes equal to the seed's total
//   (`yearEndTenths` in `src/lib/pace.ts` floors the total over the days gone of 365 or 366, and
//   the seed's latest flight pins the pace's date to December 31 on every day of the year, so it
//   does not move with the date the check runs). It appears only while a tier is not reached, which
//   holds while the seed year's Gold threshold is above it. When none is, the value is absent and
//   this check passes, so the phone guard (`e2e/phone.e2e.ts`) requires `10,700 PQP` on `/pace` and
//   fails loudly on that day.
// - A reason names the page and the check that failed, and for a seeded value, only its index in
//   `SEED_ONLY`, never the value or any other text of the page.
import { PAGE_MARKS } from './deploy-access-verdict.js';

/** Values only the seed produces. They are fictional, and the seed's file says so. */
export const SEED_ONLY = [
	// The phone guard's PQP total, as /years writes it, and as the API's JSON gives it.
	'10,700.6',
	'10700.6',
	// What /pace writes for the same total, which it shows as a whole number.
	'10,700 PQP',
	// The flights' unique ids, the first of which is the seeded flight's edit page.
	'00000000-0000-4000-8000-000000009990',
	'00000000-0000-4000-8000-000000009999',
	// The seeded activity rows' ids and descriptions.
	'00000000-0000-4000-8000-000000009890',
	'Fictional seat purchase with a long description for the phone guard',
	'Fictional card spend',
	// The seeded flights' numbers, written as the pages would write them.
	'9990',
	'9995'
];

/**
 * Whether a body carries the seeded value at `index`.
 * @param {string} body
 * @param {number} index
 */
function carries(body, index) {
	const value = SEED_ONLY[index];
	// A flight number is a whole number. It MUST NOT match next to a letter, a digit or a hyphen, so
	// the dev shell's absolute paths, such as a worktree named `agent-a9990b`, are not taken for
	// one, and MUST NOT match as the start or the end of a decimal number, such as `1.9995` or
	// `9990.5`, or before a comma and one to three digits, such as `9995,5`. A comma and four
	// digits is the next item of a list, so each item of `9990,9995,9993` is caught. A comma or a
	// full stop that ends a phrase, as in `"flightNumber":9995,`, does not stop it matching. The
	// flight form's help text says "1 to 9999", so 9999 is not listed.
	return /^\d+$/.test(value)
		? new RegExp(
				`(?<![A-Za-z0-9#-])(?<!\\d\\.)${value}(?![A-Za-z0-9-])(?!\\.\\d)(?!,\\d{1,3}(?!\\d))`
			).test(body)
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
