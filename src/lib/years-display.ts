// How a year's report is put into words on the years page.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - Every function here is pure, and takes a `YearReport` from `year-standing.ts` or a part of one.
//   Every PQP in a report is in whole tenths, and this file MUST show it with `formatPqp`, or with
//   `formatPqpCell` where it can be below zero, which use integer arithmetic only, never a float,
//   so that a sum stays exact.
// - The wording is fixed here, and not in the page, so that a test can check it without a DOM:
//   - A year's PQP is a short sum (Terry, 2026-12-15, cards #143 and #151): `PQP Earned/Booked` on a
//     line of its own, and under it `Flights`, `Activity` and `Total`, each with its number. A tier's
//     PQP against its threshold has the same form, with `Needed` and `Earned`, under a heading that
//     names its path, and the page draws them by one snippet. The words after a number, `of which
//     700 is booked` or `(62%, 4,500 PQP low)`, are apart from it, so that they cannot move it out of
//     line.
//   - The year's projected PQP is a sum of the same form, `Projected PQP`, from the pace's estimate
//     (card #154): the current total and the day it is as of, the PQP projected for flights and for
//     activity, each with its months remaining, and the estimate by December 31, under a rule. This
//     file MUST NOT work out any of its figures. A line that the estimate gives as null is left out,
//     and so is the whole list when both are null or the year has no pace. Months always have one
//     decimal place, `3.0`, and always read `months`.
//   - Under the estimate by December 31, the projected PQP has the likely range of the simulation (Terry,
//     2026-12-17; card #173): `Likely PQP by Dec 31, 8 years in 10:` and `6,900 to 8,800`, the pace's
//     `range`, raised to the current total where it is below it. It is left out where the range is
//     null, and with the rest of the list where there is nothing to project, though the pace still
//     gives a range then, because it would only say the current total again (architect, 2026-12-17).
//     It is the list's `tail`, after the row under the rule, because it is not part of the sum.
//   - Each end of the range shown MUST be the larger of that end and the current total, so that the
//     page never reads as if the year could end below what is already flown and booked, and an end
//     raised to it MUST read exactly as `Current total as of` does (Terry, 2026-12-18; card #175). Both
//     are in whole tenths, so they are compared and formatted alike. When the two ends shown are the
//     same, the range's line MUST be left out, because it says nothing the current total does not.
//     This is a rule of the page only: the API's range, and `years-reads.ts`, MUST stay the
//     simulation's, a whole 100 PQP at each end.
//   - What is still to book for a tier is a list of the same form (Terry, 2026-12-17; cards #164 and
//     #166): `Book 2,538 PQP more to reach Safe, any one of:`, or `to stay Safe` for a tier that is on
//     pace, and under it a row for each cabin, `First: 4`, with the words `trips, typically 710 PQP
//     each` after the count, or `trip, typically 710 PQP` after a count of one. The typical PQP is the
//     note's figure, so that it lines up down the list as the count does (Terry, 2026-12-18; card
//     #176). With one cabin only,
//     there is nothing to choose from, so the heading ends at `Safe:`. The cabins have the names that
//     every page shows, `Economy Plus`, `Premium Plus`, `First` and `Polaris`, from `cabinLabel`. Every figure is the
//     pace's `toBook`, and this file MUST NOT work one out. Which tiers show the list, and which of the
//     two words it says, is for `reportTierToBook` in `pace-display.ts` to say.
//   - A cabin's line of what to book ends with what its trips cost (Terry, 2026-12-18, Q5 on card #86;
//     card #186): `about $3,000`, the `cost` of the pace's `toBook` in whole dollars, with thousands
//     separators. `about` and the amount are in places of their own, so that the amounts' right edges
//     are level and only the amount is in tabular figures. A cabin whose cost is null has no such words,
//     with no zero, dash or placeholder in their place. This file MUST NOT work a cost out.
//   - A year's flight costs are a table under the rest of what a computer shows (Terry, 2026-12-18, Q4
//     on card #86; card #186): `Flight costs`, with a row for all flights and one for each cabin that
//     the API lists, and the columns `PQP per $`, `$ per mile`, `PQP per flight` and `Flights`. PQP per
//     dollar is in hundredths, `1.03`, dollars per mile in whole cents, `$0.31`, and PQP per flight in
//     whole PQP, `1,460`. Every figure is the API's `flightCosts`, and this file MUST NOT work one out.
//     A figure that the API gives as null is left out of its cell, with no zero, dash or placeholder in
//     its place. `Flights` reads `9 priced, 5 est.`, and a part that is zero is left out of it, so that
//     it reads `3 priced` or `2 est.`. A year in which no flight has a price, real or estimated, has
//     nothing to say of costs, since PQP per flight alone is no cost, so the whole table is left out.
//   - `Earned` is followed by the share of the PQP needed that the year has, a whole percent rounded
//     down, so that a tier that is short never reads 100%, and then by how far it is: `(62%, 4,500
//     PQP low)`, `(125%, 1,500 PQP over)` or `(100%, exactly met)`. Over a threshold of zero, and for
//     a PQP below zero, there is no share.
//   - The combined path has a list of its own after it, `PQP with PQF`, with its PQP and its PQF in
//     one row and the same words after each: `Needed: 5,000 PQP and 15 PQF`, and `Earned: 4,500 PQP
//     (90%, 500 PQP low) and 12 PQF (80%, 3 PQF low)`. It has no numbers that line up.
//   - Nothing here has a signed difference or a percentage below zero, which does not help Terry
//     (2026-12-15). Only an amount of PQP can be below zero, and it carries the minus sign U+2212.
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
//     flight says how much of its PQP and PQF is booked, and gives the standing on flown flights
//     alone as one more line.
//   - The United-operated flights are said once among the year's totals (Terry, 2026-12-16: "Move
//     united operated flights above silver"; card #147): as rows of checks, from `reportFlightRows`
//     in `pace-display.ts`, or, in a year with no such row, because it has no thresholds or every
//     minimum is zero, as a count, with how many are booked.
//     `countRows` takes those rows, so that the page MUST NOT show both or neither.
//   - The page shows one year at a time, chosen by a select (Terry, 2026-12-14: "Have year be a
//     dropdown, never need to show more than one a time"). `yearOptions` lists the years newest
//     first under their headings, and `shownYear` picks the year from the address, `/years/<yyyy>`, or,
//     when it names no year the page has, the year of today's date, or else the newest year.
// - What is detail for planning shows only on a computer, 1024 CSS pixels and wider (Terry,
//   2026-12-15: "only show it on PC"; cards #141 and #143): the United-operated flights, as checks
//   or as a count, how much of each total is booked, what each tier needs and has earned, the
//   projected PQP, what is to book for a tier, and the standing without the booked flights. This file
//   marks the flights' count
//   with `computerOnly` and gives the words after a number, and the words of `asOfText` that name
//   that standing, apart, and the page hides them all by one rule.
// - This file MUST stay usable from both the client and the server, so it MUST NOT import anything
//   from `src/lib/server/`, and it MUST NOT import `airports.ts`.
import { formatPqp, formatPqpCell } from './activity-display.ts';
import type { EstimateLine } from './estimate.ts';
import { cabinLabel } from './flight-display.ts';
import type { FlightRow, TierToBook } from './pace-display.ts';
import type { PaceRange } from './pace.ts';
import {
	yearOf,
	type CountMargin,
	type PqpMargin,
	type TierStanding,
	type YearReport
} from './year-standing.ts';
import type { FlightCostRow } from './year-costs.ts';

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

/** `numerator / denominator` rounded down, for a numerator of 0 or more and a positive denominator. */
function floorDiv(numerator: number, denominator: number): number {
	return (numerator - (numerator % denominator)) / denominator;
}

/** One row of a number list: `Flights` and `7,000`, with the words after the number when it has some. */
export interface NumberRow {
	label: string;
	/** The number alone, which lines up at its right edge with the list's others, or a row's words. */
	value: string;
	/** What stands after the number, in a place of its own, or null for nothing. */
	note: string | FigureNote | null;
}

/**
 * Words after a number with a figure in them, such as `trips, typically`, `710` and `PQP each`: the
 * figure lines up at its right edge with the figures of the list's other rows, and the words before
 * it start level (card #176).
 */
export interface FigureNote {
	before: string;
	figure: string;
	after: string;
	/** What the row costs, `about` and `$3,000`, each in a place of its own, or left out for none. */
	cost?: CostNote;
}

/** A cost as it reads, `about $3,000`: the amount alone lines up at its right edge with the others. */
export interface CostNote {
	words: string;
	figure: string;
}

/** A row's note as it reads, its parts one word space apart, or null for none. */
export function noteText(note: NumberRow['note']): string | null {
	if (note === null || typeof note === 'string') return note;
	const words = `${note.before} ${note.figure} ${note.after}`;
	return note.cost === undefined ? words : `${words} ${note.cost.words} ${note.cost.figure}`;
}

/** Rows one under the other, under a heading such as `PQP`. */
export interface NumberList {
	heading: string;
	/** True when each row's value is a number to compare with the others, and false for words. */
	aligned: boolean;
	/** True for a rule above the last row, which is what the others add up to. Left out for none. */
	ruled?: boolean;
	rows: NumberRow[];
	/**
	 * A row after the rows, which is not part of them: its value is not lined up with theirs, and
	 * starts where their numbers' column starts. Left out for none.
	 */
	tail?: NumberRow;
}

/**
 * What follows what a year has earned toward a threshold: `(62%, 4,500 PQP low)`, `(125%, 1,500 PQP
 * over)` or `(100%, exactly met)`. The share is worked out in integers, from values in one unit,
 * tenths of a PQP or whole counts, and rounded down, so it reads 100% only when the threshold is
 * reached. A threshold of zero has no share, and neither has an amount below zero. `distance` is how
 * far it is from the threshold, already formatted.
 */
function earnedNote(required: number, difference: number, distance: string): string {
	const earned = required + difference;
	const share =
		required > 0 && earned >= 0 ? `${formatCount(floorDiv(earned * 100, required))}%, ` : '';
	if (difference === 0) return `(${share}exactly met)`;
	return `(${share}${distance} ${difference > 0 ? 'over' : 'low'})`;
}

/** The PQP earned toward a threshold, and what follows it. */
function pqpEarned({ requiredTenths, differenceTenths }: PqpMargin): [string, string] {
	const distance = `${formatPqp(Math.abs(differenceTenths))} PQP`;
	return [
		formatPqpCell(requiredTenths + differenceTenths),
		earnedNote(requiredTenths, differenceTenths, distance)
	];
}

/** The PQF earned toward a threshold, and what follows it. */
function pqfEarned({ required, difference }: CountMargin): [string, string] {
	const distance = `${formatCount(Math.abs(difference))} PQF`;
	return [formatCount(required + difference), earnedNote(required, difference, distance)];
}

/**
 * A tier's detail, a list for each path with what it needs and what the year has earned. The first is
 * the PQP and nothing else, under `PQP alone` in a year with a combined path and `PQP` in any other.
 * The second, `PQP with PQF`, is the tier's combined path, and is left out of a tier without one. The
 * United-operated flights are not in them but in a row of checks; see `reportFlightRows` in
 * `pace-display.ts`.
 */
export function tierLists(report: YearReport, tier: TierStanding): NumberList[] {
	const [pqp, pqpNote] = pqpEarned(tier.pqp);
	const lists: NumberList[] = [
		{
			heading: pqpPathName(report),
			aligned: true,
			rows: [
				{ label: 'Needed', value: formatPqp(tier.pqp.requiredTenths), note: null },
				{ label: 'Earned', value: pqp, note: pqpNote }
			]
		}
	];
	if (tier.combined !== null) {
		const { combined } = tier;
		const needed =
			`${formatPqp(combined.pqp.requiredTenths)} PQP and ` +
			`${formatCount(combined.pqf.required)} PQF`;
		const [withPqf, withPqfNote] = pqpEarned(combined.pqp);
		const [pqf, pqfNote] = pqfEarned(combined.pqf);
		lists.push({
			heading: 'PQP with PQF',
			aligned: false,
			rows: [
				{ label: 'Needed', value: needed, note: null },
				{
					label: 'Earned',
					value: `${withPqf} PQP ${withPqfNote} and ${pqf} PQF ${pqfNote}`,
					note: null
				}
			]
		});
	}
	return lists;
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
		heading: 'PQP Earned/Booked',
		aligned: true,
		rows: [
			{ label: 'Flights', value: formatPqpCell(flights.pqpTenths), note },
			{ label: 'Activity', value: formatPqpCell(activity.pqpTenths), note: null },
			{ label: 'Total', value: formatPqpCell(all.pqpTenths), note: null }
		]
	};
}

/** The months of a projected line, which always have one decimal place: `3.5` and `3.0`. */
function formatMonths(monthsTenths: number): string {
	return `${floorDiv(monthsTenths, 10)}.${monthsTenths % 10}`;
}

/**
 * The PQP that the year is projected to end with, as the sum that the pace's estimate is: the current
 * total, each line that has something to project, and the estimate by December 31. It is null with
 * nothing to project, and for a year with no pace.
 */
export function pqpProjection(report: YearReport): NumberList | null {
	if (report.pace === null) return null;
	const { currentTenths, flights, activity, yearEndTenths } = report.pace.estimate;
	if (flights === null && activity === null) return null;
	const shownRange = rangeShown(report.pace.range, currentTenths);
	const projected = (what: string, line: EstimateLine | null): NumberRow[] =>
		line === null
			? []
			: [
					{
						label: `Projected ${what} PQP with ${formatMonths(line.monthsTenths)} months remaining`,
						value: formatPqpCell(line.pqpTenths),
						note: null
					}
				];
	return {
		heading: 'Projected PQP',
		aligned: true,
		ruled: true,
		rows: [
			{
				label: `Current total as of ${report.asOf}`,
				value: formatPqpCell(currentTenths),
				note: null
			},
			...projected('flight', flights),
			...projected('activity', activity),
			{ label: 'Estimated PQP by Dec 31', value: formatPqpCell(yearEndTenths), note: null }
		],
		...(shownRange === null
			? {}
			: {
					tail: {
						label: 'Likely PQP by Dec 31, 8 years in 10',
						value: `${formatPqpCell(shownRange.lowTenths)} to ${formatPqpCell(shownRange.highTenths)}`,
						note: null
					}
				})
	};
}

/**
 * The likely range as the page shows it (card #175): each end MUST be no lower than the current total,
 * in the same whole tenths that `Current total as of` shows, and the range MUST be null where its two
 * ends are then the same. Its ends are in tenths, and an end raised to the current total is not always a
 * whole 100 PQP, so it is not a `PaceRange`.
 */
function rangeShown(
	range: PaceRange | null,
	currentTenths: number
): { lowTenths: number; highTenths: number } | null {
	if (range === null) return null;
	const lowTenths = Math.max(range.lowTenths, currentTenths);
	const highTenths = Math.max(range.highTenths, currentTenths);
	return lowTenths === highTenths ? null : { lowTenths, highTenths };
}

/** What is still to book for a tier to reach Safe or stay so: the PQP, and the trips that make it. */
export function toBookList({ verb, pqpTenths, cabins }: TierToBook): NumberList {
	const choice = cabins.length > 1 ? ', any one of' : '';
	return {
		heading: `Book ${formatPqp(pqpTenths)} PQP more to ${verb} Safe${choice}:`,
		aligned: true,
		rows: cabins.map(({ cabin, trips, typicalPqp, cost }) => ({
			label: cabinLabel(cabin),
			value: formatCount(trips),
			note: {
				before: trips === 1 ? 'trip, typically' : 'trips, typically',
				figure: formatCount(typicalPqp),
				after: trips === 1 ? 'PQP' : 'PQP each',
				...(cost === null ? {} : { cost: { words: 'about', figure: formatDollars(cost) } })
			}
		}))
	};
}

/** Whole dollars with thousands separators: `$3,000`. */
export function formatDollars(dollars: number): string {
	return `$${formatCount(dollars)}`;
}

/** A figure in hundredths: `103` is `1.03`, `5` is `0.05` and `123456` is `1,234.56`. */
function hundredths(value: number): string {
	if (!Number.isSafeInteger(value) || value < 0) {
		throw new RangeError('The figure is not a whole number of zero or more.');
	}
	return `${formatCount(floorDiv(value, 100))}.${String(value % 100).padStart(2, '0')}`;
}

/** PQP per dollar from hundredths of a PQP: `1.03`. */
export function formatPqpPerDollar(pqpPerDollarHundredths: number): string {
	return hundredths(pqpPerDollarHundredths);
}

/** Dollars per mile from whole cents: `$0.31`. */
export function formatDollarsPerMile(centsPerMile: number): string {
	return `$${hundredths(centsPerMile)}`;
}

/**
 * How many of a row's flights have a price, `9 priced, 5 est.`: a part that is zero is left out, and
 * null stands for neither.
 */
export function flightsText(priced: number, estimated: number): string | null {
	const parts = [
		...(priced > 0 ? [`${formatCount(priced)} priced`] : []),
		...(estimated > 0 ? [`${formatCount(estimated)} est.`] : [])
	];
	return parts.length === 0 ? null : parts.join(', ');
}

/** One row of the flight costs table, each figure as it reads or null where there is none. */
export interface FlightCostLine {
	label: string;
	pqpPerDollar: string | null;
	dollarsPerMile: string | null;
	pqpPerFlight: string | null;
	flights: string | null;
}

/** The table of a year's flight costs: its heading, its columns' headings and its rows. */
export interface FlightCostsTable {
	heading: string;
	/** In the order of the cells of each row after its label. */
	columns: [string, string, string, string];
	rows: FlightCostLine[];
}

function costLine(label: string, row: FlightCostRow): FlightCostLine {
	const { pqpPerDollarHundredths, centsPerMile, pqpPerFlight, priced, estimated } = row;
	return {
		label,
		pqpPerDollar:
			pqpPerDollarHundredths === null ? null : formatPqpPerDollar(pqpPerDollarHundredths),
		dollarsPerMile: centsPerMile === null ? null : formatDollarsPerMile(centsPerMile),
		pqpPerFlight: pqpPerFlight === null ? null : formatCount(pqpPerFlight),
		flights: flightsText(priced, estimated)
	};
}

/**
 * A year's flight costs for the page: a row for all flights and one for each cabin that the API lists,
 * in its order. It is null for a year in which no flight has a price, real or estimated.
 */
export function flightCostsTable(report: YearReport): FlightCostsTable | null {
	const { all, cabins } = report.flightCosts;
	if (all.priced + all.estimated === 0) return null;
	return {
		heading: 'Flight costs',
		columns: ['PQP per $', '$ per mile', 'PQP per flight', 'Flights'],
		rows: [
			costLine('All flights', all),
			...cabins.map((row) => costLine(cabinLabel(row.cabin), row))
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
 * which show only on a computer, where the year has no row of checks to show them. `checks` is the
 * year's rows from `reportFlightRows`. When the year has booked flights, each count is followed by
 * how many of them are booked: `is booked` for one, and `are booked` for any other number.
 */
export function countRows(report: YearReport, checks: readonly FlightRow[]): CountRow[] {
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
		...(checks.length === 0
			? [row('United-operated flights', all.unitedFlights, booked.unitedFlights, true)]
			: [])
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
 * The year that the address asks for, from the text of its part after `/years/`: four digits and
 * nothing else, or null for any other text and for none.
 */
export function requestedYear(text: string | null): number | null {
	return text !== null && /^\d{4}$/.test(text) ? Number(text) : null;
}

/**
 * The year the page shows: the one the address names, when the page has it; otherwise the year of
 * today's date, each report's `asOf`, when the page has that; otherwise the newest year. It is null
 * only when there is no year at all. An address that names no year of the page falls back without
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
