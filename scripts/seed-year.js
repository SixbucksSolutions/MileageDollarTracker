// The year the phone guard seeds and checks, shared by scripts/db-seed-e2e.js and e2e/phone.e2e.ts.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - The year is the activity year that contains the time a day from now in UTC (`SEED_LEAD_MS`), if
//   `src/lib/qualification-years.json` has thresholds for it, and otherwise the earliest later year
//   that has them. Only a year with thresholds is paced, and a year from today on keeps its pace
//   once it has a flight, so a year that ends does not break CI or a deploy.
// - The day's lead is for a run that crosses midnight UTC on December 31 (card #134). The server has
//   its own today, and drops the pace of a year that has ended, so a seed in the year that is
//   ending would leave `/pace` part-way through the run. On December 31 the seed is therefore in the
//   next year, which the server paces both before and after midnight, because the seed has a flight
//   in it. So no check needs to set the server's today, and no way to set it exists.
// - When no year from a day from now on has thresholds and today's year has them, which is
//   December 31 of the last year in the file, the year is today's, so that the guard does not fail
//   a day early. A run that crosses that midnight fails, because /pace then shows nothing.
// - The date makes the guard fail only when no year from today on has thresholds, which is a gap in
//   the product, because /pace would show nothing. The message names the year to add. The seed
//   script writes the year it used to `.cloudflare/e2e-seed-year.txt`, and the test reads it.
import { readFileSync } from 'node:fs';

/**
 * How far ahead of the clock the seed's year is taken, one day. It MUST be longer than any run that
 * reads the seed, and CI's job ends within its `timeout-minutes`, 20.
 */
export const SEED_LEAD_MS = 24 * 60 * 60 * 1000;

/**
 * The earliest year from `fromYear` on that has thresholds, or null when there is none.
 * @param {number} fromYear The first year to look at: today's in UTC, or the one `SEED_LEAD_MS` ahead.
 * @param {readonly number[]} activityYears The activity years that have thresholds.
 * @returns {number | null}
 */
export function seedYear(fromYear, activityYears) {
	const later = activityYears.filter((year) => year >= fromYear);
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
 * The activity years that have thresholds, read from the committed file.
 * @returns {number[]}
 */
function committedYears() {
	const file = new URL('../src/lib/qualification-years.json', import.meta.url);
	/** @type {{ years: { activityYear: number }[] }} */
	// eslint-disable-next-line @typescript-eslint/no-unsafe-assignment -- JSON.parse is any, and the file is checked by qualification-years.ts
	const data = JSON.parse(readFileSync(file, 'utf8'));
	return data.years.map((entry) => entry.activityYear);
}

/**
 * The year to seed now, `SEED_LEAD_MS` ahead of the clock, or today's when nothing that far ahead
 * has thresholds. Throws the message above when there is none.
 * @param {Date} [now] The clock, which a test MAY set.
 * @param {readonly number[]} [activityYears] The activity years that have thresholds, which a test
 * MAY set; the committed file's by default.
 * @returns {number}
 */
export function currentSeedYear(now = new Date(), activityYears = committedYears()) {
	const todayYear = now.getUTCFullYear();
	const leadYear = new Date(now.getTime() + SEED_LEAD_MS).getUTCFullYear();
	const year = seedYear(leadYear, activityYears) ?? seedYear(todayYear, activityYears);
	if (year === null) throw new Error(missingYearMessage(todayYear, activityYears));
	return year;
}
