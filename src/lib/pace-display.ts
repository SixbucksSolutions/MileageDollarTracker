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
//     reaches the threshold or the PQP it ends the year with and how far short that is. Its
//     verdict, `On pace.` or `Behind pace: book more travel.`, stands with its burndown rate.
//   - A tier that is met says `Silver: met.`, one with its PQP reached and its United-operated
//     flights short says how many more it needs, and when every tier has no PQP, the year says so
//     once, as `No PQP yet this year.`
//   - The United-operated flights are a row of check marks, as `FlightChecks.svelte` draws them
//     (Terry, 2026-12-10), one check for each flight the minimum asks for and the first `count` of
//     them met. `flightRows` gives each row's label, met count, minimum and the text a screen
//     reader says. It is one row when every tier has the same minimum and the same count, and a
//     row for each tier otherwise, so that tiers with different minimums are never merged. A
//     count over the minimum fills the row and shows no number past it.
// - The page draws each line in parts (v1.02, card #117): the tier's name in bold, and the words.
//   `paceLineParts` gives those parts, and `paceLineText` joins them with a single space into
//   exactly the line that `paceTierLine` and `paceLines` give, so the parts MUST NOT change a
//   line's wording.
// - The burndown rate (v1.03, card #137) is a projected tier's `rateHundredths`, written with two
//   decimals under the tier's name, `Silver burndown rate 1.10`, and drawn with the verdict as a
//   badge beside it, before the tier's sentence, so that the call to action leads:
//   - `paceRate` gives it for one tier, and `reportRate` for a tier of any year's report, as the
//     years page shows it. Both give null for a tier that is not projected and for a year with no
//     pace, and a page MUST then show nothing in its place: no zero, dash or placeholder (Terry,
//     2026-12-15: "If there's nothing to show, don't make it up").
//   - `LARGE_RATE_TIER` is the one place that decides which tier's number is the large one.
//   - `RATE_NOTE` says what the number means, and a page shows it once, after the rates, only when
//     it shows a rate. Its 1.00 and 1.20 are text, and `pace-display.spec.ts` reads them back out
//     of it and fails when `pace.ts` reaches the threshold or turns `On pace.` at any other rate.
// - Where years sit side by side, each part of a year starts at the same height as the same part of
//   the year beside it (Terry, 2026-12-14: "Silver should start at same y for all years"). The page
//   lays each year on the rows of one grid, and `PACE_ROWS` names those rows: the heading, the date
//   line, a row for each tier's rate and then one for its line, and a row for each tier's flights,
//   in the order of `TIERS`. A rate, a line and a flights row MUST be placed in the row of their
//   own tier, as `paceRateRow`, `paceLineRow` and `paceFlightsRow` give it, and never by their
//   position in the year, so that a year that lacks one leaves its row empty. A part that stands
//   for every tier, the line `No PQP yet this year.` and a flights row shared by every tier, spans
//   from the first tier's row of its kind to the last's.
// - PQP is written with `formatPqp`, as the years page writes it, from the pace's tenths.
// - This file MUST stay usable from both the client and the server, so it MUST NOT import anything
//   from `src/lib/server/`, and it MUST NOT import `airports.ts`.
import { formatPqp } from './activity-display.ts';
import type { PaceTier, YearPace } from './pace.ts';
import { TIERS, type TierId } from './qualification-years.ts';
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

/** A projected tier's verdict, which the pages draw as a badge beside its burndown rate. */
export type PaceVerdict = 'onPace' | 'behind';

/** The words of each verdict's badge. */
export const VERDICT_TEXT: Readonly<Record<PaceVerdict, string>> = {
	onPace: 'On pace.',
	behind: 'Behind pace: book more travel.'
};

/**
 * The tier whose burndown rate is the large number, so that the glance lands on it: Terry's "Silver
 * is the only realistic target for now" (2026-12-15). Every other tier's is smaller. It is decided
 * here, by the tier, and nowhere else.
 */
export const LARGE_RATE_TIER: TierId = 'silver';

/**
 * What the burndown rate means, which a page says once when it shows a rate. The second figure is
 * the 120% at which `pace.ts` turns a tier on pace; see the note at the top of this file.
 */
export const RATE_NOTE =
	'1.00 lands exactly on the target on December 31. ' +
	'On pace starts at 1.20, to land with margin to spare.';

/** A projected tier's burndown rate and its verdict, as `BurndownRate.svelte` draws them. */
export interface BurndownRate {
	tier: TierId;
	/** What the number is: `Silver burndown rate`. */
	label: string;
	/** The rate with two decimals: `1.10`. */
	value: string;
	verdict: PaceVerdict;
	/** True for the tier whose number is the large one, `LARGE_RATE_TIER`. */
	large: boolean;
}

/** A rate in whole hundredths, 0 or more, with two decimals always: `1.10`, `0.05`, `12.34`. */
export function rateText(hundredths: number): string {
	if (!Number.isSafeInteger(hundredths) || hundredths < 0) {
		throw new RangeError('The rate is not a whole number of hundredths of 0 or more.');
	}
	const cents = hundredths % 100;
	return `${formatCount((hundredths - cents) / 100)}.${String(cents).padStart(2, '0')}`;
}

/** A tier's burndown rate with its verdict, or null for a tier that is not projected. */
export function paceRate(tier: PaceTier): BurndownRate | null {
	if (tier.projection === null) return null;
	return {
		tier: tier.tier,
		label: `${tier.name} burndown rate`,
		value: rateText(tier.projection.rateHundredths),
		verdict: tier.projection.onPace ? 'onPace' : 'behind',
		large: tier.tier === LARGE_RATE_TIER
	};
}

/**
 * The burndown rate of one tier of a year's report, found by the tier, as the years page shows it:
 * exactly the pace page's, or null when that page shows none, a year with no pace included.
 */
export function reportRate(report: YearReport, tier: TierId): BurndownRate | null {
	const paced = report.pace?.tiers.find((each) => each.tier === tier);
	return paced === undefined ? null : paceRate(paced);
}

/** True when a year's report has a rate to show for any tier. */
export function hasRate(report: YearReport): boolean {
	return report.pace !== null && report.pace.tiers.some((tier) => paceRate(tier) !== null);
}

/**
 * One line under a year's date line, in the parts the page draws: `Silver:` in bold, then the
 * words. `paceLineText` joins them into the line. A projected tier's rate stands before it.
 */
export interface PaceLine {
	/** The tier's name with its colon, `Silver:`, or null for a line that names no tier. */
	name: string | null;
	/** The words after the name. */
	text: string;
	/** A projected tier's burndown rate and verdict, or null for any other line. */
	rate: BurndownRate | null;
	/** The tier the line is about, or null for the line that stands for every tier. */
	tier: TierId | null;
}

/** A line's name and words joined with a single space, as the line reads. */
export function paceLineText(line: PaceLine): string {
	return line.name === null ? line.text : `${line.name} ${line.text}`;
}

function projectedParts(tier: PaceTier, pace: YearPace): PaceLine {
	const { projection } = tier;
	if (projection === null) {
		throw new RangeError(`The ${tier.name} tier is projected but has no projection.`);
	}
	const share =
		`${projection.percentOfThreshold}% of ${formatPqp(tier.thresholdTenths)} PQP ` +
		`at ${pace.percentOfYear}% of the year.`;
	const rate =
		projection.reachMonth !== null
			? `At this rate, ${tier.name} in ${monthName(projection.reachMonth)}.`
			: `At this rate, ${formatPqp(projection.yearEndTenths)} PQP by December 31, ` +
				`${formatPqp(projection.shortfallTenths ?? 0)} short.`;
	return {
		name: `${tier.name}:`,
		text: `${share} ${rate}`,
		rate: paceRate(tier),
		tier: tier.tier
	};
}

/** One tier's line in parts; `paceTierLine` gives it as it reads. */
export function paceTierParts(tier: PaceTier, pace: YearPace): PaceLine {
	const named = (text: string): PaceLine => ({
		name: `${tier.name}:`,
		text,
		rate: null,
		tier: tier.tier
	});
	switch (tier.state) {
		case 'met':
			return named('met.');
		case 'pqpReached':
			return named(
				tier.unitedFlights.needed > 0
					? `${formatPqp(tier.thresholdTenths)} PQP reached; ` +
							`${moreFlights(tier.unitedFlights.needed)} needed.`
					: `${formatPqp(tier.thresholdTenths)} PQP reached.`
			);
		case 'noPqp':
			return named('no PQP yet this year.');
		case 'projected':
			return projectedParts(tier, pace);
	}
}

/**
 * One tier's line, such as `Silver: 75% of 6,000 PQP at 62% of the year. At this rate, Silver in
 * October.`, `Silver: met.` or `Silver: 6,000 PQP reached; 1 more United-operated flight needed.`
 * A projected tier's verdict is not in its line but beside its rate; see `paceRate`. A tier with no
 * PQP reads `Silver: no PQP yet this year.`, though a year whose every tier has none says it once;
 * see `paceLines`.
 */
export function paceTierLine(tier: PaceTier, pace: YearPace): string {
	return paceLineText(paceTierParts(tier, pace));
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
	/** The tier whose row this is, or null for the one row that every tier shares. */
	tier: TierId | null;
}

function flightRow(
	label: string,
	flights: FlightsTier['unitedFlights'],
	tier: TierId | null
): FlightRow {
	const required = Math.max(0, flights.required);
	const met = Math.min(Math.max(0, flights.count), required);
	const complete = met >= required;
	return {
		label,
		met,
		required,
		text: `${label}: ${formatCount(met)} of ${formatCount(required)}${complete ? ', met' : ''}`,
		tier
	};
}

/** What a row of checks reads of a tier: which tier, its name, and its flights' count and minimum. */
export interface FlightsTier {
	tier: TierId;
	name: string;
	unitedFlights: { count: number; required: number };
}

/** The rows of checks for the tiers given; `flightRows` and `reportFlightRows` both use it. */
function tierFlightRows(tiers: readonly FlightsTier[]): FlightRow[] {
	const [first, ...rest] = tiers;
	if (first === undefined) return [];
	const same = rest.every(
		(tier) =>
			tier.unitedFlights.count === first.unitedFlights.count &&
			tier.unitedFlights.required === first.unitedFlights.required
	);
	if (same) return [flightRow(FLIGHTS_LABEL, first.unitedFlights, null)];
	return tiers.map((tier) =>
		flightRow(`${FLIGHTS_LABEL}, ${tier.name}`, tier.unitedFlights, tier.tier)
	);
}

/**
 * The United-operated flights as rows of checks: one row, `United-operated flights`, when every
 * tier has the same minimum and the same count, and a row for each tier otherwise, `United-operated
 * flights, Silver`, so that tiers with different minimums are never merged.
 */
export function flightRows(pace: YearPace): FlightRow[] {
	return tierFlightRows(pace.tiers);
}

/**
 * The same rows for any year's report, as the years page shows them (card #128), whether or not
 * the year has a pace: a finished year has none. Each tier counts the year's United-operated
 * flights, flown and booked, against its minimum, as `pace.ts` counts them, so for a year with a
 * pace these are exactly `flightRows` of it, and the two pages cannot disagree.
 */
export function reportFlightRows(report: YearReport): FlightRow[] {
	return tierFlightRows(
		report.tiers.map((tier) => ({
			tier: tier.tier,
			name: tier.name,
			unitedFlights: {
				count: report.totals.all.unitedFlights,
				required: tier.unitedFlights.required
			}
		}))
	);
}

/**
 * The lines under a year's date line, in parts, one for each tier. A year whose tiers all have no
 * PQP says `No PQP yet this year.` once, in place of a line for each. The United-operated flights
 * are not lines but rows of checks; see `flightRows`.
 */
export function paceLineParts(pace: YearPace): PaceLine[] {
	const allNoPqp = pace.tiers.length > 0 && pace.tiers.every((tier) => tier.state === 'noPqp');
	return allNoPqp
		? [{ name: null, text: 'No PQP yet this year.', rate: null, tier: null }]
		: pace.tiers.map((tier) => paceTierParts(tier, pace));
}

/** The lines under a year's date line, as they read; see `paceLineParts`. */
export function paceLines(pace: YearPace): string[] {
	return paceLineParts(pace).map(paceLineText);
}

/** One year of the pace page, as the lines to show. */
export interface PaceSection {
	year: number;
	/** `2028 Status (2027 Activity)`, as the years page heads a year. */
	heading: string;
	/** `As of your latest flight, August 14:`. */
	dateLine: string;
	/** A line for each tier, as it reads. */
	lines: string[];
	/** The same lines in the parts the page draws, one for each of `lines`. */
	parts: PaceLine[];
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
	const parts = paceLineParts(report.pace);
	return {
		year: report.year,
		heading: yearHeading(report),
		dateLine: paceDateLine(report.pace),
		lines: parts.map(paceLineText),
		parts,
		flights: flightRows(report.pace)
	};
}

/** The sections of the page, earliest year first, for the reports given in any order. */
export function paceSections(reports: readonly YearReport[]): PaceSection[] {
	return pacedYears(reports).flatMap((report) => paceSection(report) ?? []);
}

/** What the page says when no year has a pace. */
export const NO_PACE_TEXT = 'No year to pace right now.';

/**
 * The rows of one year where years sit side by side, as the line names of a CSS grid's row list:
 * `heading`, `date`, then `rate-silver`, `tier-silver`, `rate-gold`, `tier-gold` and so on for each
 * tier of `TIERS`, then `flights-silver`, `flights-gold` and so on. Each row is named by the lines
 * on either side of it, `tier-silver-start` and `tier-silver-end`, so that `grid-row: tier-silver`
 * places a part in it. `tiers` spans from the first tier's line to the last's, with the rates
 * between them, and `flights` spans every tier's flights.
 */
function rowLines(): string {
	const rows = [
		'heading',
		'date',
		...TIERS.flatMap((tier) => [`rate-${tier.id}`, `tier-${tier.id}`]),
		...TIERS.map((tier) => `flights-${tier.id}`)
	];
	const first = TIERS[0].id;
	const last = TIERS[TIERS.length - 1].id;
	const opens: Record<string, string[]> = {
		[`tier-${first}`]: ['tiers-start'],
		[`flights-${first}`]: ['flights-start']
	};
	const closes: Record<string, string[]> = {
		[`tier-${last}`]: ['tiers-end'],
		[`flights-${last}`]: ['flights-end']
	};
	const lines = Array.from({ length: rows.length + 1 }, (): string[] => []);
	rows.forEach((row, index) => {
		lines[index].push(`${row}-start`, ...(opens[row] ?? []));
		lines[index + 1].push(`${row}-end`, ...(closes[row] ?? []));
	});
	return lines.map((names) => `[${names.join(' ')}]`).join(' ');
}

/** The rows of one year where years sit side by side, for the page's grid; see `rowLines`. */
export const PACE_ROWS: Readonly<{ count: number; lines: string }> = {
	count: 2 + 3 * TIERS.length,
	lines: rowLines()
};

/** The row of a burndown rate: its tier's, above the row of that tier's line. */
export function paceRateRow(rate: BurndownRate): string {
	return `rate-${rate.tier}`;
}

/** The row of a line: its tier's, or every tier's for the line that names none. */
export function paceLineRow(line: PaceLine): string {
	return line.tier === null ? 'tiers' : `tier-${line.tier}`;
}

/** The row of a row of flights: its tier's, or every tier's for the row they share. */
export function paceFlightsRow(row: FlightRow): string {
	return row.tier === null ? 'flights' : `flights-${row.tier}`;
}
