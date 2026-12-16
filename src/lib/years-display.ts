// How a year's report is put into words on the years page.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - Every function here is pure, and takes a `YearReport` from `year-standing.ts` or a part of one.
//   Every PQP in a report is in whole tenths, and this file MUST show it with `formatPqp`, which
//   uses integer arithmetic only, never a float, so that a sum stays exact.
// - The wording is fixed here, and not in the page, so that a test can check it without a DOM:
//   - A year's PQP is a short sum (Terry, 2026-12-15, card #143): `PQP` on a line of its own, and
//     under it `Flights`, `Activity` and `Total`, each with its number. A tier's PQP against its
//     threshold has the same form, with `Needed` and `Earned`, and the page draws both by one
//     snippet. The words after a number, `of which 700 is booked` or `(62%, 4,500 PQP low)`, are
//     apart from it, so that they cannot move it out of line.
//   - `Earned` is followed by the share of the PQP needed that the year has, a whole percent rounded
//     down, so that a tier that is short never reads 100%, and then by how far it is: `(62%, 4,500
//     PQP low)`, `(125%, 1,500 PQP over)` or `(100%, exactly met)`. Over a threshold of zero, and for
//     a PQP below zero, there is no share.
//   - The combined path's line gives its PQP and its PQF, each with what the year has, the
//     threshold, then the difference and the difference as a share of the threshold (Terry,
//     2026-12-14, card #128): `PQP with PQF: 9,100 earned / 8,000 PQP needed (delta: +1,100,
//     +13.8%); 20 earned / 18 PQF needed (delta: +2, +11.1%)`. A positive difference or share
//     carries `+`, a negative one the minus sign U+2212, and zero reads `0` and `0.0%` with no
//     sign. The share has one decimal place, rounded half away from zero, so a share of 6.25%
//     reads `+6.3%` over the threshold and `−6.3%` under it. The share's sign is always the
//     difference's, so a share that rounds to zero reads `+0.1, +0.0%` or `−0.1, −0.0%`, and only
//     a difference of zero reads `0, 0.0%` (architect, 2026-12-14). A threshold of zero has no
//     share, and its line gives the difference alone.
//   - A PQP below zero carries the minus sign U+2212 too, wherever this page writes it.
//   - In a year with a pace, a tier's heading is its name and its badge, with its line under them,
//     from `reportTierStatus` in `pace-display.ts`, so that this page and the pace page cannot
//     disagree.
//   - The `Without booked flights` lines say how far a threshold is in words: `N over`, `exactly
//     met` or `short by N`, where N is the distance from the threshold, never negative.
//   - In any other year, and without the booked flights, a tier reads `met by PQP alone`, `met by
//     PQP and PQF` or `not met`. When both paths are met it is `PQP alone`, as `year-standing.ts`
//     decides.
//   - Nothing says `alone` in a year with no combined path, where there is no other path: the tier
//     reads `met`, and its PQP is `PQP` and not `PQP alone` (card #143). `hasCombinedPath` decides
//     it from the year's thresholds, and it MUST NOT be decided from the year itself. It is one
//     answer for the whole year, so a tier with no combined path, in a year whose other tier has
//     one, still says `alone`.
//   - The headline standing counts booked flights, as Terry counts them. A year that has a booked
//     flight says how much of its PQP and PQF and how many of its United-operated flights are
//     booked, and gives the standing on flown flights alone as one more line.
//   - The page shows one year at a time, chosen by a select (Terry, 2026-12-14: "Have year be a
//     dropdown, never need to show more than one a time"). `yearOptions` lists the years newest
//     first under their headings, and `shownYear` picks the year from the address's `?year=`, or,
//     when it names no year the page has, the year of today's date, or else the newest year.
// - What is detail for planning shows only on a computer, 1024 CSS pixels and wider (Terry,
//   2026-12-15: "only show it on PC"; cards #141 and #143): the United-operated flights, as a row of
//   the totals and as checks, how much of each total is booked, each tier's PQP against its
//   threshold, and the standing without the booked flights. This file marks the flights' row with
//   `computerOnly` and gives the words after a number, and the words of `asOfText` that name that
//   standing, apart, and the page hides them all by one rule.
// - This file MUST stay usable from both the client and the server, so it MUST NOT import anything
//   from `src/lib/server/`, and it MUST NOT import `airports.ts`.
import { formatPqp, formatPqpCell } from './activity-display.ts';
import {
	yearOf,
	type CountMargin,
	type PqpMargin,
	type TierStanding,
	type YearReport
} from './year-standing.ts';

/** A count with thousands separators: `1,200`. */
export function formatCount(count: number): string {
	if (!Number.isSafeInteger(count)) throw new RangeError('The count is not a safe integer.');
	return `${count < 0 ? '-' : ''}${String(Math.abs(count)).replace(/\B(?=(\d{3})+$)/g, ',')}`;
}

/** How far a margin is from its threshold, in words, given its distance already formatted. */
function marginWords(difference: number, distance: string): string {
	if (difference > 0) return `${distance} over`;
	if (difference === 0) return 'exactly met';
	return `short by ${distance}`;
}

/** A PQP threshold's margin: `1,234.5 over`, `exactly met` or `short by 800`. */
export function pqpMarginText(margin: PqpMargin): string {
	return marginWords(margin.differenceTenths, formatPqp(Math.abs(margin.differenceTenths)));
}

/** A count threshold's margin: `3 over`, `exactly met` or `short by 1`. */
export function countMarginText(margin: CountMargin): string {
	return marginWords(margin.difference, formatCount(Math.abs(margin.difference)));
}

/**
 * The words for the path of PQP and nothing else: `PQP alone` in a year whose thresholds have a
 * combined path, and `PQP` in any other, which has no other path to tell it from.
 */
function pqpPathName(report: YearReport): string {
	return hasCombinedPath(report) ? 'PQP alone' : 'PQP';
}

/**
 * The verdict of one of a report's tiers in words: `Silver: met by PQP alone`, `Silver: met by PQP
 * and PQF` or `Silver: not met`, and `Silver: met` in a year with no combined path.
 */
export function tierHeadline(report: YearReport, tier: TierStanding): string {
	if (tier.path === null) return `${tier.name}: not met`;
	if (!hasCombinedPath(report)) return `${tier.name}: met`;
	return `${tier.name}: met by ${tier.path === 'pqp' ? 'PQP alone' : 'PQP and PQF'}`;
}

/** The minus sign, U+2212, that a negative difference or share carries in place of a hyphen. */
export const MINUS_SIGN = '\u2212';

/** A value written without its sign, given the sign: `+100`, `−100`, or `0` with none. */
function signed(sign: number, magnitude: string): string {
	if (sign > 0) return `+${magnitude}`;
	if (sign < 0) return `${MINUS_SIGN}${magnitude}`;
	return magnitude;
}

/** `numerator / denominator` rounded down, for a numerator of 0 or more and a positive denominator. */
function floorDiv(numerator: number, denominator: number): number {
	return (numerator - (numerator % denominator)) / denominator;
}

/**
 * The difference as a share of the threshold, to one decimal place, with its sign: `+6.3%`,
 * `−6.3%` or `0.0%`. Both are in the same unit, tenths of a PQP or whole counts. The share is
 * worked out in integers, in tenths of a percent, and rounded half away from zero, so `6.25%`
 * reads `6.3%` whichever its sign. The sign is the difference's, so a share that rounds to zero
 * reads `+0.0%` or `−0.0%`, and only a difference of zero reads `0.0%`. It is null when the
 * threshold is zero, which no share can be taken of.
 */
export function sharePercentText(difference: number, required: number): string | null {
	if (!Number.isSafeInteger(difference) || !Number.isSafeInteger(required) || required < 0) {
		throw new RangeError('The difference and the threshold are not whole numbers of 0 or more.');
	}
	if (required === 0) return null;
	// Tenths of a percent are |difference| x 1000 / required, and adding half the divisor before
	// the division rounds a half up, away from zero.
	const tenths = floorDiv(Math.abs(difference) * 2000 + required, required * 2);
	const whole = floorDiv(tenths, 10);
	return signed(Math.sign(difference), `${formatCount(whole)}.${tenths % 10}%`);
}

/** The PQP difference and its share: `+100, +1.1%`, `−800, −13.3%` or `0, 0.0%`. */
export function pqpDeltaText(margin: PqpMargin): string {
	const difference = signed(
		Math.sign(margin.differenceTenths),
		formatPqp(Math.abs(margin.differenceTenths))
	);
	const share = sharePercentText(margin.differenceTenths, margin.requiredTenths);
	return share === null ? difference : `${difference}, ${share}`;
}

/** A count's difference and its share: `+2, +11.1%`, `−1, −25.0%` or `0, 0.0%`. */
export function countDeltaText(margin: CountMargin): string {
	const difference = signed(Math.sign(margin.difference), formatCount(Math.abs(margin.difference)));
	const share = sharePercentText(margin.difference, margin.required);
	return share === null ? difference : `${difference}, ${share}`;
}

/** One row of a number list: `Flights` and `7,000`, with the words after the number when it has some. */
export interface NumberRow {
	label: string;
	/** The number alone, which lines up at its right edge with the list's other numbers. */
	value: string;
	/** What stands after the number, in a place of its own, or null for nothing. */
	note: string | null;
}

/** Numbers that a reader compares, one under the other, under a heading such as `PQP`. */
export interface NumberList {
	heading: string;
	rows: NumberRow[];
}

/**
 * What follows the PQP a year has earned toward a threshold: `(62%, 4,500 PQP low)`, `(125%, 1,500
 * PQP over)` or `(100%, exactly met)`. The share is worked out in integers and rounded down, so it
 * reads 100% only when the threshold is reached. A threshold of zero has no share, and neither has
 * a PQP below zero.
 */
function earnedNote(margin: PqpMargin): string {
	const { requiredTenths: required, differenceTenths: difference } = margin;
	const earned = required + difference;
	const share =
		required > 0 && earned >= 0 ? `${formatCount(floorDiv(earned * 100, required))}%, ` : '';
	const distance = `${formatPqp(Math.abs(difference))} PQP`;
	if (difference === 0) return `(${share}exactly met)`;
	return `(${share}${distance} ${difference > 0 ? 'over' : 'low'})`;
}

/**
 * A tier's PQP against its threshold: `Needed` and `Earned`, under `PQP alone` in a year with a
 * combined path and `PQP` in any other.
 */
export function tierPqp(report: YearReport, tier: TierStanding): NumberList {
	const { requiredTenths, differenceTenths } = tier.pqp;
	return {
		heading: pqpPathName(report),
		rows: [
			{ label: 'Needed', value: formatPqpCell(requiredTenths), note: null },
			{
				label: 'Earned',
				value: formatPqpCell(requiredTenths + differenceTenths),
				note: earnedNote(tier.pqp)
			}
		]
	};
}

/**
 * The line of a tier's combined path, its PQP and then its PQF, each with what the year has, its
 * threshold, and the difference with its share, or null for a tier with no combined path. The
 * United-operated flights are not a line but a row of checks; see `reportFlightRows` in
 * `pace-display.ts`.
 */
export function combinedLine(tier: TierStanding): string | null {
	if (tier.combined === null) return null;
	const { pqp, pqf } = tier.combined;
	return (
		`PQP with PQF: ${formatPqpCell(pqp.requiredTenths + pqp.differenceTenths)} earned / ` +
		`${formatPqp(pqp.requiredTenths)} PQP needed (delta: ${pqpDeltaText(pqp)}); ` +
		`${formatCount(pqf.required + pqf.difference)} earned / ` +
		`${formatCount(pqf.required)} PQF needed (delta: ${countDeltaText(pqf)})`
	);
}

/**
 * The heading of a year, which `/pace` and `/years` share: `2028 Status (2027 Activity)`, the status
 * year first, or `2099 Activity` for a year without thresholds (Terry, 2026-12-14: "it reads a bit
 * cleaner").
 */
export function yearHeading(report: YearReport): string {
	return report.thresholds
		? `${report.thresholds.statusYear} Status (${report.year} Activity)`
		: `${report.year} Activity`;
}

/** True when the year has a flight dated after the day the report counted as today. */
export function hasBookedFlights(report: YearReport): boolean {
	return report.totals.booked.flights > 0;
}

/** True when any of the year's tiers has a combined path, so that its PQF counts toward status. */
export function hasCombinedPath(report: YearReport): boolean {
	return report.tiers.some((tier) => tier.combined !== null);
}

/**
 * The year's PQP as a sum: from flights, from activity and in all. When the year has booked flights,
 * the flights' number is followed by how much of it is booked.
 */
export function pqpSum(report: YearReport): NumberList {
	const { flights, booked, activity, all } = report.totals;
	const note = hasBookedFlights(report)
		? `of which ${formatPqpCell(booked.pqpTenths)} is booked`
		: null;
	return {
		heading: 'PQP',
		rows: [
			{ label: 'Flights', value: formatPqpCell(flights.pqpTenths), note },
			{ label: 'Activity', value: formatPqpCell(activity.pqpTenths), note: null },
			{ label: 'Total', value: formatPqpCell(all.pqpTenths), note: null }
		]
	};
}

/** A count of a year's totals, which stands in a row of its own after the PQP. */
export interface CountRow extends NumberRow {
	/** True for a row that the page shows only on a computer's width. */
	computerOnly: boolean;
}

/**
 * The year's counts: its PQF, where the year has a combined path, and its United-operated flights,
 * which show only on a computer. When the year has booked flights, each is followed by how many of
 * them are booked: `is booked` for one, and `are booked` for any other number.
 */
export function countRows(report: YearReport): CountRow[] {
	const { all, booked } = report.totals;
	const row = (label: string, count: number, ahead: number, computerOnly: boolean): CountRow => ({
		label,
		value: formatCount(count),
		note: hasBookedFlights(report)
			? `of which ${formatCount(ahead)} ${ahead === 1 ? 'is' : 'are'} booked`
			: null,
		computerOnly
	});
	return [
		...(hasCombinedPath(report) ? [row('PQF', all.pqf, booked.pqf, false)] : []),
		row('United-operated flights', all.unitedFlights, booked.unitedFlights, true)
	];
}

/**
 * A tier's standing without the booked flights, in a line's words: `tierHeadline`'s, and for a tier
 * that is not met, what it is short of. The shortfall of PQP and nothing else comes first, then the
 * combined path's PQP and PQF when the year has one and it is not met either, then the
 * United-operated flights. A tier whose PQP is met and whose flights are short says only the flights.
 */
function flownTierText(report: YearReport, tier: TierStanding): string {
	const headline = tierHeadline(report, tier);
	if (tier.path !== null) return headline;
	const reasons: string[] = [];
	if (!tier.pqp.met) {
		reasons.push(`${pqpPathName(report)} ${pqpMarginText(tier.pqp)}`);
		if (tier.combined && !(tier.combined.pqp.met && tier.combined.pqf.met)) {
			const parts: string[] = [];
			if (!tier.combined.pqp.met) parts.push(`PQP ${pqpMarginText(tier.combined.pqp)}`);
			if (!tier.combined.pqf.met) parts.push(`PQF ${countMarginText(tier.combined.pqf)}`);
			reasons.push(`PQP with PQF: ${parts.join(', ')}`);
		}
	}
	if (!tier.unitedFlights.met) {
		reasons.push(`United-operated flights ${countMarginText(tier.unitedFlights)}`);
	}
	return `${headline} (${reasons.join('; ')})`;
}

/** The standing of a year without its booked flights, as a heading and one line for each tier. */
export interface FlownSection {
	/** `Without booked flights: 812.5 PQP`, the PQP of the flown flights and the activity. */
	heading: string;
	lines: string[];
}

/**
 * The secondary standing of a year with booked flights: the standing on flown flights and activity
 * alone. It is null for a year with no booked flight, and for one with no thresholds, which has no
 * standing.
 */
export function flownSection(report: YearReport): FlownSection | null {
	if (!hasBookedFlights(report) || report.flownTiers.length === 0) return null;
	return {
		heading: `Without booked flights: ${formatPqpCell(report.totals.flownAndActivity.pqpTenths)} PQP`,
		lines: report.flownTiers.map((tier) => flownTierText(report, tier))
	};
}

/** The line of `asOfText`, in the parts the page draws one after the other. */
export interface AsOfText {
	text: string;
	/** The words that name the standing without the booked flights, shown only where it shows. */
	computerOnly: string;
	end: string;
}

/**
 * The line that says which day counted as today, so that the split into booked is understood. On a
 * narrow window the page has no heading without the booked flights, so the words about that heading
 * are apart, and the rest reads as a sentence without them.
 */
export function asOfText(asOf: string): AsOfText {
	return {
		text:
			`Booked: flights dated after ${asOf}, which is today in UTC. ` +
			'Booked flights count in every total and standing below',
		computerOnly: ', except under the heading that says without them',
		end: '.'
	};
}

/** One choice of the page's Year select: the activity year, and its heading as the option's text. */
export interface YearOption {
	year: number;
	label: string;
}

/** The choices of the Year select, newest first, each under its year's heading. */
export function yearOptions(reports: readonly YearReport[]): YearOption[] {
	return [...reports]
		.sort((a, b) => b.year - a.year)
		.map((report) => ({ year: report.year, label: yearHeading(report) }));
}

/**
 * The year that the address asks for, from the text of its `?year=`: four digits and nothing else,
 * or null for any other text and for none.
 */
export function requestedYear(text: string | null): number | null {
	return text !== null && /^\d{4}$/.test(text) ? Number(text) : null;
}

/**
 * The year the page shows: the one `?year=` names, when the page has it; otherwise the year of
 * today's date, each report's `asOf`, when the page has that; otherwise the newest year. It is null
 * only when there is no year at all. A `?year=` that names no year of the page falls back without
 * an error.
 */
export function shownYear(
	reports: readonly YearReport[],
	requested: string | null
): YearReport | null {
	const asked = requestedYear(requested);
	const named = reports.find((report) => report.year === asked);
	if (named) return named;
	const today = reports.find((report) => report.year === yearOf(report.asOf));
	if (today) return today;
	return reports.reduce<YearReport | null>(
		(newest, report) => (newest === null || report.year > newest.year ? report : newest),
		null
	);
}
