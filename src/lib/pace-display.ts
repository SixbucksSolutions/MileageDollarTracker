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
//   - The United-operated flights are one line when every tier has the same minimum and the same
//     count, and a line for each tier otherwise, so that tiers with different minimums are never
//     merged.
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

/** The count of United-operated flights, `3 of 4, 1 more needed` or `4 of 4`. */
function flightsText(flights: PaceTier['unitedFlights']): string {
	const count = `${formatCount(flights.count)} of ${formatCount(flights.required)}`;
	return flights.needed > 0 ? `${count}, ${formatCount(flights.needed)} more needed` : count;
}

/**
 * The United-operated flights: `United-operated flights: 3 of 4, 1 more needed`, or `4 of 4`. When
 * the tiers differ in their minimum or their count, a line for each tier, `United-operated
 * flights, Silver: 3 of 2`.
 */
export function flightsLines(pace: YearPace): string[] {
	const [first, ...rest] = pace.tiers;
	if (first === undefined) return [];
	const same = rest.every(
		(tier) =>
			tier.unitedFlights.count === first.unitedFlights.count &&
			tier.unitedFlights.required === first.unitedFlights.required
	);
	if (same) return [`United-operated flights: ${flightsText(first.unitedFlights)}`];
	return pace.tiers.map(
		(tier) => `United-operated flights, ${tier.name}: ${flightsText(tier.unitedFlights)}`
	);
}

/**
 * The lines under a year's date line, one for each tier and then the United-operated flights. A
 * year whose tiers all have no PQP says `No PQP yet this year.` once, in place of a line for each.
 */
export function paceLines(pace: YearPace): string[] {
	const allNoPqp = pace.tiers.length > 0 && pace.tiers.every((tier) => tier.state === 'noPqp');
	const tiers = allNoPqp
		? ['No PQP yet this year.']
		: pace.tiers.map((tier) => paceTierLine(tier, pace));
	return [...tiers, ...flightsLines(pace)];
}

/** One year of the pace page, as the lines to show. */
export interface PaceSection {
	year: number;
	/** `2027 activity, for 2028 status`, as the years page heads a year. */
	heading: string;
	/** `As of your latest flight, August 14:`. */
	dateLine: string;
	/** A line for each tier, then the United-operated flights. */
	lines: string[];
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
		lines: paceLines(report.pace)
	};
}

/** The sections of the page, earliest year first, for the reports given in any order. */
export function paceSections(reports: readonly YearReport[]): PaceSection[] {
	return pacedYears(reports).flatMap((report) => paceSection(report) ?? []);
}

/** What the page says when no year has a pace. */
export const NO_PACE_TEXT = 'No year to pace right now.';
