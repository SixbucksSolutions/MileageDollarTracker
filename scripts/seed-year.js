// The year the phone guard seeds and checks, shared by scripts/db-seed-e2e.js and e2e/phone.e2e.ts.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - The year is the activity year that contains today in UTC, if `src/lib/qualification-years.json`
//   has thresholds for it, and otherwise the earliest later year that has them. Only a year with
//   thresholds is paced, and a year from today on keeps its pace once it has a flight, so a year
//   that ends does not break CI or a deploy.
// - The date makes the guard fail only when no year from today on has thresholds, which is a gap in
//   the product, because /pace would show nothing. The message names the year to add. The seed
//   script writes the year it used to `.cloudflare/e2e-seed-year.txt`, and the test reads it.
import { readFileSync } from 'node:fs';

/**
 * The year to seed, or null when no year from `todayYear` on has thresholds.
 * @param {number} todayYear The year of today's UTC date.
 * @param {readonly number[]} activityYears The activity years that have thresholds.
 * @returns {number | null}
 */
export function seedYear(todayYear, activityYears) {
	const later = activityYears.filter((year) => year >= todayYear);
	return later.length === 0 ? null : Math.min(...later);
}

/**
 * The message for a missing year: the activity year that `qualification-years.json` needs next.
 * @param {number} todayYear The year of today's UTC date.
 * @param {readonly number[]} activityYears The activity years that have thresholds.
 * @returns {string}
 */
export function missingYearMessage(todayYear, activityYears) {
	const need = Math.max(todayYear, ...activityYears.map((year) => year + 1));
	return `No activity year from ${todayYear} on has thresholds, so /pace would show nothing: add the next activity year, ${need}, to src/lib/qualification-years.json.`;
}

/**
 * The year to seed today, read from the committed thresholds file. Throws the message above when
 * there is none.
 * @param {Date} [now] The clock, which a test MAY set.
 * @returns {number}
 */
export function currentSeedYear(now = new Date()) {
	const file = new URL('../src/lib/qualification-years.json', import.meta.url);
	/** @type {{ years: { activityYear: number }[] }} */
	// eslint-disable-next-line @typescript-eslint/no-unsafe-assignment -- JSON.parse is any, and the file is checked by qualification-years.ts
	const data = JSON.parse(readFileSync(file, 'utf8'));
	const activityYears = data.years.map((entry) => entry.activityYear);
	const todayYear = now.getUTCFullYear();
	const year = seedYear(todayYear, activityYears);
	if (year === null) throw new Error(missingYearMessage(todayYear, activityYears));
	return year;
}
