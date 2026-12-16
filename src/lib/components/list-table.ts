// What the tables that ListTable draws share in code: the grouping of a list's rows by calendar year,
// for its Year column (card #129), and the sign of a negative number in a number column (card #130).
//
// RFC 2119 keywords; the capitals are load-bearing. A date MUST be read as the text it was stored
// as, `YYYY-MM-DD`, never through a `Date`, which would shift it by the time zone. This file MUST
// stay usable from both the client and the server, and MUST NOT import anything, so that the
// activity pages import no flight code through it.

/**
 * The rows in runs of consecutive rows whose dates fall in the same calendar year, in the order
 * given, which the list keeps. A year that came back after another year's rows would start a second
 * run, so the order never changes.
 */
export function groupByYear<T>(
	rows: readonly T[],
	dateOf: (row: T) => string
): { year: string; rows: T[] }[] {
	const groups: { year: string; rows: T[] }[] = [];
	for (const row of rows) {
		const year = dateOf(row).slice(0, 4);
		const last = groups.at(-1);
		if (last?.year === year) last.rows.push(row);
		else groups.push({ year, rows: [row] });
	}
	return groups;
}

/**
 * A formatted number with the minus sign U+2212 in place of the hyphen: `-1,250.5` becomes
 * `−1,250.5`. It is for a number that a page only shows: in a number column (card #130), where Inter's
 * tabular figures widen a hyphen to a figure's width, so that it reads as a dash and a gap, and
 * anywhere on `/years`, its words and its headings included (card #143), so that a negative PQP is
 * written one way on the page. A form field, the API and an export MUST keep the hyphen.
 */
export function withMinusSign(number: string): string {
	return number.replace(/^-/, '\u2212');
}
