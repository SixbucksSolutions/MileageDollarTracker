// How a year's pace is put into words on the pace page.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - Every function here is pure, and takes a `YearReport` from `year-standing.ts` or the `YearPace`
//   inside it. The page SHOULD show the pace's values as they are, and this file MUST NOT work out
//   a share, a projection or a date again: every number in a line is a field of the pace.
// - The wording is Terry's, approved on 2026-12-10, and is fixed here and not in the page, so that
//   a test can check it without a DOM:
//   - The date line is `As of your latest flight, August 14:` when the pace is dated by a flight,
//     and `As of today, March 3:` when it is dated today. A date is written from its
//     `YYYY-MM-DD` text, with no `Date`, so that no time zone can move it by a day.
//   - A projected tier says its share of the threshold and of the year, then either the month it
//     reaches the threshold or the PQP it ends the year with and how far short that is, and then
//     `On pace.` or `Behind pace: book more travel.`
//   - A tier that is met says `Silver: met.`, one with its PQP reached and its United-operated
//     flights short says how many more it needs, and when every tier has no PQP, the year says so
//     once, as `No PQP yet this year.`
//   - The United-operated flights are a row of check marks, as `FlightChecks.svelte` draws them
//     (Terry, 2026-12-10), one check for each flight the minimum asks for and the first `count` of
//     them met. `flightRows` gives each row's label, met count, minimum and the text a screen
//     reader says. It is one row when every tier has the same minimum and the same count, and a
//     row for each tier otherwise, so that tiers with different minimums are never merged. A
//     count over the minimum fills the row and shows no number past it.
// - PQP is written with `formatPqp`, as the years page writes it, from the pace's tenths.
// - This file MUST stay usable from both the client and the server, so it MUST NOT import anything
//   from `src/lib/server/`, and it MUST NOT import `airports.ts`.
import { formatPqp } from './activity-display.ts';
import type { PaceTier, YearPace } from './pace.ts';
import type { YearReport } from './year-standing.ts';
import { formatCount, yearHeading } from './years-display.ts';

const MONTHS = [
	'January',
	'February',
	'March',
	'April',
	'May',
	'June',
	'July',
	'August',
	'September',
	'October',
	'November',
	'December'
];

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The name of a month, 1 for January to 12 for December. */
export function monthName(month: number): string {
	if (!Number.isInteger(month) || month < 1 || month > 12) {
		throw new RangeError(`The month ${month} is not from 1 to 12.`);
	}
	return MONTHS[month - 1];
}

/** A `YYYY-MM-DD` date as `August 14`: the month's name and the day without a leading zero. */
export function dateText(date: string): string {
	const match = DATE.exec(date);
	if (!match) {
		throw new RangeError(`The date ${JSON.stringify(date)} is not written as YYYY-MM-DD.`);
	}
	return `${monthName(Number(match[2]))} ${Number(match[3])}`;
}

/** The line that says which day the pace is as of, and why: `As of today, March 3:`. */
export function paceDateLine(pace: YearPace): string {
	const as = pace.basis === 'today' ? 'today' : 'your latest flight';
	return `As of ${as}, ${dateText(pace.date)}:`;
}

/** `1 more United-operated flight` or `2 more United-operated flights`. */
function moreFlights(needed: number): string {
	return `${formatCount(needed)} more United-operated ${needed === 1 ? 'flight' : 'flights'}`;
}

function projectedText(tier: PaceTier, pace: YearPace): string {
	const { projection } = tier;
	if (projection === null) {
		throw new RangeError(`The ${tier.name} tier is projected but has no projection.`);
	}
	const share =
		`${tier.name}: ${projection.percentOfThreshold}% of ${formatPqp(tier.thresholdTenths)} PQP ` +
		`at ${pace.percentOfYear}% of the year.`;
	const rate =
		projection.reachMonth !== null
			? `At this rate, ${tier.name} in ${monthName(projection.reachMonth)}.`
			: `At this rate, ${formatPqp(projection.yearEndTenths)} PQP by December 31, ` +
				`${formatPqp(projection.shortfallTenths ?? 0)} short.`;
	return `${share} ${rate} ${projection.onPace ? 'On pace.' : 'Behind pace: book more travel.'}`;
}

/**
 * One tier's line, such as `Silver: 40% of 6,000 PQP at 62% of the year. At this rate, Silver in
 * November. On pace.`, `Silver: met.` or `Silver: 6,000 PQP reached; 1 more United-operated flight
 * needed.` A tier with no PQP reads `Silver: no PQP yet this year.`, though a year whose every tier
 * has none says it once; see `paceLines`.
 */
export function paceTierLine(tier: PaceTier, pace: YearPace): string {
	switch (tier.state) {
		case 'met':
			return `${tier.name}: met.`;
		case 'pqpReached':
			return tier.unitedFlights.needed > 0
				? `${tier.name}: ${formatPqp(tier.thresholdTenths)} PQP reached; ` +
						`${moreFlights(tier.unitedFlights.needed)} needed.`
				: `${tier.name}: ${formatPqp(tier.thresholdTenths)} PQP reached.`;
		case 'noPqp':
			return `${tier.name}: no PQP yet this year.`;
		case 'projected':
			return projectedText(tier, pace);
	}
}

/** The label in front of a row's checks, and the start of its accessible text. */
const FLIGHTS_LABEL = 'United-operated flights';

/**
 * One row of check marks for the United-operated flights, which the page draws and this file only
 * describes, so that a test can check it without a DOM.
 */
export interface FlightRow {
	/** The visible label: `United-operated flights`, or `United-operated flights, Silver`. */
	label: string;
	/** The checks that are met: the count, but never more than `required`. */
	met: number;
	/** The checks in the row: the tier's minimum. */
	required: number;
	/**
	 * What a screen reader says for the whole row: `United-operated flights: 3 of 4`, or `4 of 4,
	 * met` when every check is met. A count over the minimum reads `4 of 4, met`, as the row shows no
	 * number past the last check (Terry, 2026-12-10: "once all four are met, leave it be").
	 */
	text: string;
}

function flightRow(label: string, flights: PaceTier['unitedFlights']): FlightRow {
	const required = Math.max(0, flights.required);
	const met = Math.min(Math.max(0, flights.count), required);
	const complete = met >= required;
	return {
		label,
		met,
		required,
		text: `${label}: ${formatCount(met)} of ${formatCount(required)}${complete ? ', met' : ''}`
	};
}

/**
 * The United-operated flights as rows of checks: one row, `United-operated flights`, when every
 * tier has the same minimum and the same count, and a row for each tier otherwise, `United-operated
 * flights, Silver`, so that tiers with different minimums are never merged.
 */
export function flightRows(pace: YearPace): FlightRow[] {
	const [first, ...rest] = pace.tiers;
	if (first === undefined) return [];
	const same = rest.every(
		(tier) =>
			tier.unitedFlights.count === first.unitedFlights.count &&
			tier.unitedFlights.required === first.unitedFlights.required
	);
	if (same) return [flightRow(FLIGHTS_LABEL, first.unitedFlights)];
	return pace.tiers.map((tier) => flightRow(`${FLIGHTS_LABEL}, ${tier.name}`, tier.unitedFlights));
}

/**
 * The lines under a year's date line, one for each tier. A year whose tiers all have no PQP says
 * `No PQP yet this year.` once, in place of a line for each. The United-operated flights are not
 * lines but rows of checks; see `flightRows`.
 */
export function paceLines(pace: YearPace): string[] {
	const allNoPqp = pace.tiers.length > 0 && pace.tiers.every((tier) => tier.state === 'noPqp');
	return allNoPqp ? ['No PQP yet this year.'] : pace.tiers.map((tier) => paceTierLine(tier, pace));
}

/** One year of the pace page, as the lines to show. */
export interface PaceSection {
	year: number;
	/** `2027 activity, for 2028 status`, as the years page heads a year. */
	heading: string;
	/** `As of your latest flight, August 14:`. */
	dateLine: string;
	/** A line for each tier. */
	lines: string[];
	/** The United-operated flights, as rows of checks that come after the lines. */
	flights: FlightRow[];
}

/**
 * The reports that have a pace, earliest year first, whatever order they come in. A report has a
 * pace only when it has thresholds, as `pace.ts` says.
 */
export function pacedYears(reports: readonly YearReport[]): YearReport[] {
	return reports.filter((report) => report.pace !== null).sort((a, b) => a.year - b.year);
}

/** A year's heading, date line and lines, or null for a year with no pace. */
export function paceSection(report: YearReport): PaceSection | null {
	if (report.pace === null) return null;
	return {
		year: report.year,
		heading: yearHeading(report),
		dateLine: paceDateLine(report.pace),
		lines: paceLines(report.pace),
		flights: flightRows(report.pace)
	};
}

/** The sections of the page, earliest year first, for the reports given in any order. */
export function paceSections(reports: readonly YearReport[]): PaceSection[] {
	return pacedYears(reports).flatMap((report) => paceSection(report) ?? []);
}

/** What the page says when no year has a pace. */
export const NO_PACE_TEXT = 'No year to pace right now.';
