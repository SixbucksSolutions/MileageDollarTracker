// How a year's pace is put into badges and words, on the pace page and the years page.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - Every function here is pure, and takes a `YearReport` from `year-standing.ts` or a tier of the
//   `YearPace` inside it. This file MUST NOT work out a share, a margin, a projection or a date:
//   every figure and every date it writes is a field of the pace.
// - Each tier of a paced year is one badge and at most one short line (Terry, 2026-12-15, card
//   #141), because `/pace` on a phone is for a glance: "only data is either peace of mind or
//   actionable". `tierStatus` gives them, and `TierStatus.svelte` draws them on both pages, so that
//   the two pages cannot disagree:
//   - A met tier is `Met`, with `as of 2097-09-14` beside the badge, its `metDate`, and the line
//     `Safety margin: 25%`.
//   - A tier whose PQP is reached and whose United-operated flights are short is `On pace`, with the
//     line `Projected safety margin: 25%`, from the estimate as a projected tier's is (card #161), and
//     nothing said of the flights.
//   - A projected tier is `On pace` when the pace says so, at a rate of 1.20 or more, with the same
//     line. Under that it is `Fly more`, with the share of the required PQP that the year is
//     estimated to reach, `Projected: 85% of required PQP` or `Projected: 110% of required PQP`
//     (Terry, 2026-12-15, card #142). The share is the projection's `rateHundredths` as it is, which
//     is already rounded down, and MUST NOT be worked out from the margin. The bar's projected share
//     MUST NOT stand in for it, because that is null when there is nothing to add to the PQP the
//     year has, and the line then still gives the share that it has. It has no sign, and one that
//     lands exactly on the target reads `100%`.
//   - A tier with no PQP, and none estimated, is `Fly more` with no line: there is nothing to project
//     (Terry, 2026-12-15: "If there's nothing to show, don't make it up").
//   - Gold is `Impossible`, with no line, in place of `Fly more` with no PQP or at a rate under
//     1.00. `IMPOSSIBLE_TIER` is the one place that decides which tier can be, by its id. Silver
//     never is.
//   - A tier with no margin, over a threshold of zero, has its badge and no line. A projected one is
//     then always on pace.
// - The years page draws a bar under a tier's badge, on a phone too (Terry, 2026-12-15, card #155).
//   `reportTierBar` alone decides which tiers have one, and it MUST decide it from the badge that
//   `tierStatus` gives, so that the two cannot disagree: every badge has a bar but `Impossible`,
//   whose bar in the pace is left out. A year with no pace has none, nor has a tier whose bar is null.
// - Under the bar, on a computer, the years page lists what is still to book for a `Fly more` tier to
//   reach Safe (Terry, 2026-12-17, card #164), and for an `On pace` tier to stay Safe (Terry, 2026-12-17:
//   "Show it there too"; card #166). `reportTierToBook` alone decides which tiers have the list and
//   which of the two words it says, and it MUST decide both from the badge, by `TO_BOOK_VERB`. So an
//   `Impossible` tier has none, though the pace gives its `toBook`. A tier with nothing to book, such as
//   an `On pace` one whose PQP is reached, has none because its `toBook` is null. The other words are
//   `toBookList`'s in `years-display.ts`.
// - On a computer, the years page gives a tier's chance from the simulation (Terry, 2026-12-17; card
//   #173) right after its badge, `91% chance`, beside `On pace` and `Fly more` only: a `Met` tier needs
//   none and an `Impossible` one asks for nothing. `reportTierChance` alone decides it, from the badge,
//   and gives null where the pace's `chancePercent` is null, so that nothing stands in its place.
// - Under the list of what to book, or under the bar where the tier has no list, the years page gives
//   the what-ifs (card #173): `Chance of Gold with one more trip:`, and under it a row for each cabin of
//   the pace's `whatIfs`, in their order, with the tier's chance with one more trip in it, `First` and
//   `38%`. `reportTierWhatIfs` gives them for the tiers that have a chance beside their badge, leaves out
//   a row whose chance is null, and gives null for no row. The cabins have the names of `cabinLabel`.
// - The badges' words are in normal case, and CSS puts them in capitals, so that a screen reader is
//   given words.
// - The burndown rate MUST NOT be shown as a number, such as `1.10` (AGENTS.md, Look and feel). Only
//   the share in `Fly more`'s line shows it, as a percentage of the required PQP.
// - The United-operated flights are a row of check marks on the years page, as `FlightChecks.svelte`
//   draws them (Terry, 2026-12-10), one check for each flight the minimum asks for and the first
//   `count` of them met. `reportFlightRows` gives each row's label, met count, minimum and the text
//   a screen reader says. It is one row when every tier has the same minimum, and a row for each
//   tier otherwise, so that tiers with different minimums are never merged. A tier whose minimum is
//   zero has no check to draw and so no row. A count over the minimum fills the row and shows no
//   number past it.
// - Where years sit side by side, each part of a year starts at the same height as the same part of
//   the year beside it (Terry, 2026-12-14: "Silver should start at same y for all years"). The page
//   lays each year on the rows of one grid, and `PACE_ROWS` names those rows: the heading, then for
//   each tier a row for its badge and a row for its line, in the order of `TIERS`. A tier MUST be
//   placed in its own two rows, as `paceTierRows` gives them, and never by its position in the year,
//   and a tier with no line leaves its line's row empty.
// - This file MUST stay usable from both the client and the server, so it MUST NOT import anything
//   from `src/lib/server/`, and it MUST NOT import `airports.ts`.
import type { PaceTier, PaceTierBar, PaceToBook } from './pace.ts';
import { TIERS, type TierId } from './qualification-years.ts';
import { cabinLabel } from './flight-display.ts';
import type { YearReport } from './year-standing.ts';
import { formatCount, yearHeading, type NumberList } from './years-display.ts';

/** A tier's badge. */
export type TierBadge = 'met' | 'onPace' | 'flyMore' | 'impossible';

/** The words of each badge, which CSS puts in capitals. */
export const BADGE_TEXT: Readonly<Record<TierBadge, string>> = {
	met: 'Met',
	onPace: 'On pace',
	flyMore: 'Fly more',
	impossible: 'Impossible'
};

/**
 * The one tier that is `Impossible`, and not `Fly more`, when the year is not on the way to it
 * (Terry, 2026-12-15: "don't stress it"). It is decided here, by the tier, and nowhere else.
 */
const IMPOSSIBLE_TIER: TierId = 'gold';

/** A tier's badge and its one short line, as `TierStatus.svelte` draws them. */
export interface TierStatus {
	tier: TierId;
	/** The tier's name to show, such as `Silver`. */
	name: string;
	badge: TierBadge;
	/** What stands beside the badge of a met tier, `as of 2097-09-14`, or null for any other. */
	asOf: string | null;
	/** The line under the badge, such as `Safety margin: 25%`, or null for a tier with none. */
	line: string | null;
}

/** A tier's badge and its line; see the note at the top of this file. */
function badgeAndLine(tier: PaceTier): [TierBadge, string | null] {
	const { marginPercent: margin, projection } = tier;
	const short: TierBadge = tier.tier === IMPOSSIBLE_TIER ? 'impossible' : 'flyMore';
	const line = (label: string) => (margin === null ? null : `${label}: ${formatCount(margin)}%`);
	switch (tier.state) {
		case 'met':
			return ['met', line('Safety margin')];
		case 'pqpReached':
			return ['onPace', line('Projected safety margin')];
		case 'noPqp':
			return [short, null];
		case 'projected': {
			if (projection?.onPace) return ['onPace', line('Projected safety margin')];
			const share = projection?.rateHundredths ?? null;
			if (share === null) {
				throw new RangeError(`The ${tier.name} tier is projected but has no projected share.`);
			}
			if (share < 100 && short === 'impossible') return [short, null];
			return ['flyMore', `Projected: ${formatCount(share)}% of required PQP`];
		}
	}
}

/** A tier of a year's pace as its badge and its line. */
export function tierStatus(tier: PaceTier): TierStatus {
	const [badge, line] = badgeAndLine(tier);
	return {
		tier: tier.tier,
		name: tier.name,
		badge,
		asOf: tier.metDate === null ? null : `as of ${tier.metDate}`,
		line
	};
}

/** One tier of a year's pace, or undefined for a year with no pace, such as a finished one. */
function pacedTier(report: YearReport, tier: TierId): PaceTier | undefined {
	return report.pace?.tiers.find((each) => each.tier === tier);
}

/**
 * The badge and line of one tier of a year's report, found by the tier, as the years page shows it:
 * exactly the pace page's, or null for a year with no pace, such as a finished one.
 */
export function reportTierStatus(report: YearReport, tier: TierId): TierStatus | null {
	const paced = pacedTier(report, tier);
	return paced === undefined ? null : tierStatus(paced);
}

/** A tier's bar as `PaceBar.svelte` takes it: the pace's own, with the tier's name. */
export interface TierBar extends PaceTierBar {
	name: string;
}

/**
 * The bar of one tier of a year's report, as the years page draws it under the tier's badge, or null
 * for a tier whose badge is `Impossible`, one with no bar in the pace, and a year with no pace.
 */
export function reportTierBar(report: YearReport, tier: TierId): TierBar | null {
	const paced = pacedTier(report, tier);
	if (paced === undefined || paced.bar === null) return null;
	if (tierStatus(paced).badge === 'impossible') return null;
	return { name: paced.name, ...paced.bar };
}

/** What booking does for a tier with each badge that has the list, as its heading says it. */
const TO_BOOK_VERB: Readonly<Partial<Record<TierBadge, TierToBook['verb']>>> = {
	onPace: 'stay',
	flyMore: 'reach'
};

/** What is still to book for a tier, as the years page lists it: the pace's own, with the word for it. */
export interface TierToBook extends PaceToBook {
	/** `reach` for a tier that is not on pace to be Safe, and `stay` for one that is. */
	verb: 'reach' | 'stay';
}

/**
 * What is still to book for one tier of a year's report, as the years page lists it under the tier's bar,
 * or null for a tier whose badge is neither `Fly more` nor `On pace`, one with nothing to list in the
 * pace, and a year with no pace.
 */
export function reportTierToBook(report: YearReport, tier: TierId): TierToBook | null {
	const paced = pacedTier(report, tier);
	if (paced === undefined || paced.toBook === null) return null;
	const verb = TO_BOOK_VERB[tierStatus(paced).badge];
	return verb === undefined ? null : { verb, ...paced.toBook };
}

/** The badges beside which a tier's chance, and its what-ifs, are shown. */
const CHANCE_BADGES: readonly TierBadge[] = ['onPace', 'flyMore'];

/** A paced tier whose badge has a chance beside it, or undefined for any other. */
function chancedTier(report: YearReport, tier: TierId): PaceTier | undefined {
	const paced = pacedTier(report, tier);
	if (paced === undefined || !CHANCE_BADGES.includes(tierStatus(paced).badge)) return undefined;
	return paced;
}

/** A tier's chance as it reads, `91% chance`: the figure, which alone is tabular, and the words. */
export interface TierChance {
	figure: string;
	words: string;
}

/**
 * The chance of one tier of a year's report, as the years page shows it after the badge, `91% chance`,
 * or null for a tier whose badge is neither `On pace` nor `Fly more`, one with no chance in the pace,
 * and a year with no pace.
 */
export function reportTierChance(report: YearReport, tier: TierId): TierChance | null {
	const chance = chancedTier(report, tier)?.chancePercent ?? null;
	return chance === null ? null : { figure: `${formatCount(chance)}%`, words: 'chance' };
}

/**
 * The what-ifs of one tier of a year's report, as the years page lists them: a row for each cabin whose
 * chance for the tier is not null, or null for a tier with no chance beside its badge and for no row.
 */
export function reportTierWhatIfs(report: YearReport, tier: TierId): NumberList | null {
	const paced = chancedTier(report, tier);
	const whatIfs = report.pace?.whatIfs ?? null;
	if (paced === undefined || whatIfs === null) return null;
	const rows = whatIfs.flatMap(({ cabin, tiers }) => {
		const chance = tiers.find((each) => each.tier === tier)?.chancePercent ?? null;
		return chance === null
			? []
			: [{ label: cabinLabel(cabin), value: `${formatCount(chance)}%`, note: null }];
	});
	if (rows.length === 0) return null;
	return { heading: `Chance of ${paced.name} with one more trip:`, aligned: true, rows };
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

function flightRow(label: string, count: number, minimum: number): FlightRow {
	const required = Math.max(0, minimum);
	const met = Math.min(Math.max(0, count), required);
	const complete = met >= required;
	return {
		label,
		met,
		required,
		text: `${label}: ${formatCount(met)} of ${formatCount(required)}${complete ? ', met' : ''}`
	};
}

/**
 * The United-operated flights of a year as rows of checks, whether or not the year has a pace: one
 * row, `United-operated flights`, when every tier has the same minimum, and a row for each tier
 * otherwise, `United-operated flights, Silver`. Each tier counts the year's flights, flown and
 * booked, against its minimum, as `pace.ts` counts them. A tier whose minimum is zero has no check to
 * draw and so no row, so a year has no row when every minimum is zero, as when it has no thresholds.
 */
export function reportFlightRows(report: YearReport): FlightRow[] {
	const count = report.totals.all.unitedFlights;
	const counted = report.tiers.filter((tier) => tier.unitedFlights.required > 0);
	if (counted.length === 0) return [];
	const minimum = counted[0].unitedFlights.required;
	if (report.tiers.every((tier) => tier.unitedFlights.required === minimum)) {
		return [flightRow(FLIGHTS_LABEL, count, minimum)];
	}
	return counted.map((tier) =>
		flightRow(`${FLIGHTS_LABEL}, ${tier.name}`, count, tier.unitedFlights.required)
	);
}

/** One year of the pace page: its heading and its tiers. */
export interface PaceSection {
	year: number;
	/** `2028 Status (2027 Activity)`, as the years page heads a year. */
	heading: string;
	/** Each tier's badge and line, in the order of the pace. */
	tiers: TierStatus[];
}

/**
 * The reports that have a pace, earliest year first, whatever order they come in. A report has a
 * pace only when it has thresholds, as `pace.ts` says.
 */
export function pacedYears(reports: readonly YearReport[]): YearReport[] {
	return reports.filter((report) => report.pace !== null).sort((a, b) => a.year - b.year);
}

/** A year's heading and tiers, or null for a year with no pace. */
export function paceSection(report: YearReport): PaceSection | null {
	if (report.pace === null) return null;
	return {
		year: report.year,
		heading: yearHeading(report),
		tiers: report.pace.tiers.map(tierStatus)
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
 * `heading`, then `badge-silver`, `line-silver`, `badge-gold`, `line-gold` and so on for each tier of
 * `TIERS`. Each row is named by the lines on either side of it, `badge-silver-start` and
 * `badge-silver-end`, so that `grid-row: heading` places a part in it.
 */
function rowLines(): string {
	const rows = ['heading', ...TIERS.flatMap((tier) => [`badge-${tier.id}`, `line-${tier.id}`])];
	const lines = Array.from({ length: rows.length + 1 }, (): string[] => []);
	rows.forEach((row, index) => {
		lines[index].push(`${row}-start`);
		lines[index + 1].push(`${row}-end`);
	});
	return lines.map((names) => `[${names.join(' ')}]`).join(' ');
}

/** The rows of one year where years sit side by side, for the page's grid; see `rowLines`. */
export const PACE_ROWS: Readonly<{ count: number; lines: string }> = {
	count: 1 + 2 * TIERS.length,
	lines: rowLines()
};

/** The two rows of a tier, its badge's and then its line's, as a value of `grid-row`. */
export function paceTierRows(tier: TierId): string {
	return `badge-${tier}-start / line-${tier}-end`;
}
