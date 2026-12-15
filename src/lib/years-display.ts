// How a year's report is put into words on the years page.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - Every function here is pure, and takes a `YearReport` from `year-standing.ts` or a part of one.
//   Every PQP in a report is in whole tenths, and this file MUST show it with `formatPqp`, which
//   uses integer arithmetic only, never a float, so that a sum stays exact.
// - The wording is fixed here, and not in the page, so that a test can check it without a DOM:
//   - A threshold's line under a tier reads `PQP alone: 9,100 earned / 9,000 needed (delta: +100,
//     +1.1%)` (Terry, 2026-12-14, card #128): what the year has on that path, the threshold, then
//     the difference and the difference as a share of the threshold. The combined path's line
//     gives its PQP and its PQF in the same form, `PQP with PQF: 9,100 earned / 8,000 PQP needed
//     (delta: ...); 20 earned / 18 PQF needed (delta: ...)`. A positive difference or share
//     carries `+`, a negative one the minus sign U+2212, and zero reads `0` and `0.0%` with no
//     sign. The share has one decimal place, rounded half away from zero, so a share of 6.25%
//     reads `+6.3%` over the threshold and `−6.3%` under it. The share's sign is always the
//     difference's, so a share that rounds to zero reads `+0.1, +0.0%` or `−0.1, −0.0%`, and only
//     a difference of zero reads `0, 0.0%` (architect, 2026-12-14). A threshold of zero has no
//     share, and its line gives the difference alone.
//   - An unfinished year's badge and its line, under a tier's heading, come from
//     `reportTierStatus` in `pace-display.ts`, so that this page and the pace page cannot disagree.
//   - The `Without booked flights` lines say how far a threshold is in words: `N over`, `exactly
//     met` or `short by N`, where N is the distance from the threshold, never negative.
//   - A tier reads `met by PQP alone`, `met by PQP and PQF` or `not met`. When both paths are met
//     it is `PQP alone`, as `year-standing.ts` decides.
//   - The headline standing counts booked flights, as Terry counts them. A year that has a booked
//     flight says how much of its PQP and PQF and how many of its United-operated flights are
//     booked, and gives the standing on flown flights alone as one more line.
//   - The page shows one year at a time, chosen by a select (Terry, 2026-12-14: "Have year be a
//     dropdown, never need to show more than one a time"). `yearOptions` lists the years newest
//     first under their headings, and `shownYear` picks the year from the address's `?year=`, or,
//     when it names no year the page has, the year of today's date, or else the newest year.
// - What is detail for planning shows only on a computer, 1024 CSS pixels and wider (Terry,
//   2026-12-15: "only show it on PC"; card #141): the United-operated flights, as a row of the totals
//   and as checks, and the standing without the booked flights. This file marks the row with
//   `computerOnly` and gives the words of `asOfText` that name that standing apart, and the page
//   hides them all by one rule.
// - This file MUST stay usable from both the client and the server, so it MUST NOT import anything
//   from `src/lib/server/`, and it MUST NOT import `airports.ts`.
import { formatPqp } from './activity-display.ts';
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

/** A tier's verdict: `Silver: met by PQP alone`, `Silver: met by PQP and PQF` or `Silver: not met`. */
export function tierHeadline(tier: TierStanding): string {
	if (tier.path === 'pqp') return `${tier.name}: met by PQP alone`;
	if (tier.path === 'combined') return `${tier.name}: met by PQP and PQF`;
	return `${tier.name}: not met`;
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

/** `9,100 earned / 9,000 needed (delta: +100, +1.1%)`, for a PQP threshold, with a unit when given. */
function pqpPart(margin: PqpMargin, unit = ''): string {
	return (
		`${formatPqp(margin.requiredTenths + margin.differenceTenths)} earned / ` +
		`${formatPqp(margin.requiredTenths)} ${unit}needed (delta: ${pqpDeltaText(margin)})`
	);
}

/** `20 earned / 18 PQF needed (delta: +2, +11.1%)`, for a count threshold. */
function countPart(margin: CountMargin, unit: string): string {
	return (
		`${formatCount(margin.required + margin.difference)} earned / ` +
		`${formatCount(margin.required)} ${unit}needed (delta: ${countDeltaText(margin)})`
	);
}

/**
 * The lines under a tier's verdict, one for each path, each with what the year has on it, its
 * threshold, and the difference with its share. The line for the combined path is left out when
 * the year has none. The United-operated flights are not a line but a row of checks, as on the
 * pace page; see `reportFlightRows` in `pace-display.ts`.
 */
export function tierLines(tier: TierStanding): string[] {
	const lines = [`PQP alone: ${pqpPart(tier.pqp)}`];
	if (tier.combined) {
		lines.push(
			`PQP with PQF: ${pqpPart(tier.combined.pqp, 'PQP ')}; ${countPart(tier.combined.pqf, 'PQF ')}`
		);
	}
	return lines;
}

/** One row of a year's totals. */
export interface TotalRow {
	label: string;
	value: string;
	/** True for a row that the page shows only on a computer's width, and absent for any other. */
	computerOnly?: true;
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
 * The year's totals as label and value rows: PQP from flights, from activity and in all, PQF where
 * the year has a combined path, and United-operated flights. When the year has booked flights, the
 * flight rows say how much of each is booked. A PQP amount is `is booked`, and a count is `is
 * booked` for one and `are booked` for any other number. The United-operated flights show only on a
 * computer.
 */
export function totalRows(report: YearReport): TotalRow[] {
	const { totals } = report;
	const hasBooked = hasBookedFlights(report);
	const amountBooked = (value: string, booked: string) =>
		hasBooked ? `${value}, of which ${booked} is booked` : value;
	const countBooked = (value: number, booked: number) =>
		hasBooked
			? `${formatCount(value)}, of which ${formatCount(booked)} ${booked === 1 ? 'is' : 'are'} booked`
			: formatCount(value);

	const rows: TotalRow[] = [
		{
			label: 'PQP from flights',
			value: amountBooked(formatPqp(totals.flights.pqpTenths), formatPqp(totals.booked.pqpTenths))
		},
		{ label: 'PQP from activity', value: formatPqp(totals.activity.pqpTenths) },
		{ label: 'PQP in all', value: formatPqp(totals.all.pqpTenths) }
	];
	if (hasCombinedPath(report)) {
		rows.push({ label: 'PQF', value: countBooked(totals.all.pqf, totals.booked.pqf) });
	}
	rows.push({
		label: 'United-operated flights',
		value: countBooked(totals.all.unitedFlights, totals.booked.unitedFlights),
		computerOnly: true
	});
	return rows;
}

/**
 * A tier's standing without the booked flights, in a line's words: `Silver: met by PQP alone`, or
 * `Silver: not met` with what it is short of. The PQP-alone path's shortfall comes first, then the
 * combined path's PQP and PQF when the year has one and it is not met either, then the
 * United-operated flights. A tier whose PQP is met and whose flights are short says only the flights.
 */
function flownTierText(tier: TierStanding): string {
	if (tier.path === 'pqp') return `${tier.name}: met by PQP alone`;
	if (tier.path === 'combined') return `${tier.name}: met by PQP and PQF`;
	const reasons: string[] = [];
	if (!tier.pqp.met) {
		reasons.push(`PQP alone ${pqpMarginText(tier.pqp)}`);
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
	return `${tier.name}: not met (${reasons.join('; ')})`;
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
		heading: `Without booked flights: ${formatPqp(report.totals.flownAndActivity.pqpTenths)} PQP`,
		lines: report.flownTiers.map(flownTierText)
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
