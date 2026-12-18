// The pace of an unfinished qualification year toward each tier, from the estimate of its PQP at
// December 31.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - `yearPace` is pure: it takes one year's report from `year-standing.ts`, the rows that the
//   estimate needs, the year's standing at the end of each date that has a row and the typical trips
//   of `trips.ts`, and reads no database, no clock and no file, so that a test can check it against
//   any year, a past one included. Today is the report's `asOf`.
// - PQP is in whole tenths throughout, as `year-standing.ts` keeps it, in fields whose names end in
//   `Tenths`. A typical trip's `typicalPqp` alone is in whole PQP, as `trips.ts` gives it. Every
//   comparison and rounding is done in integers, so that an estimate exactly at 120% of a threshold
//   comes out the same every time.
// - The pace is null for a year with no thresholds, a year whose December 31 is before today, and a
//   year that has not started and has no flight in it yet (Terry, 2026-12-10).
// - `estimate` is the year's PQP at December 31 as `estimate.ts` works it out, which holds its rules:
//   the headline PQP, flown and booked flights and activity together, and what the last 12 months
//   project for flights and for activity (cards #148 and #152). Every figure of a tier comes from it,
//   and MUST NOT be worked out from another projection, so that a list of the estimate, the bars and
//   the badges agree.
// - Each tier of the report's headline standing, Silver then Gold, has a state, which `paceState`
//   alone decides: `met` when the headline standing meets it by any path, the combined path included;
//   `pqpReached` when the PQP is at or over its PQP-only threshold but the United-operated flights are
//   short; `noPqp` when the estimate is 0 or less; and `projected` otherwise. So a year just begun
//   with no PQP of its own is projected when the last 12 months have PQP. Only `projected` has a
//   projection.
// - A projected tier's burndown rate is the estimate over the PQP-only threshold, in whole hundredths
//   rounded down, where 1.00 lands on the threshold on December 31 (Terry, 2026-12-15, card #40). It
//   is on pace only at 1.20 or more, an estimate of at least 120% of the threshold (Terry, 2026-12-10:
//   err toward "book more travel"). Over a threshold of zero, which the thresholds file allows,
//   there is no rate to give, and any estimate above zero is on pace.
// - A met tier's `metDate` is the first date from which the year's flights and activity up to and
//   including that date meet the tier by any path, its United-operated flights included, and go on
//   meeting it on every later date (card #141). Every row of one date counts together. A negative
//   activity row can undo a tier, so the date is the first of the last unbroken run and not the
//   first date that ever met it. It is a flight's or an activity row's date, and is after today when
//   a booked flight meets the tier. The standing of each date is worked out by the same function as
//   the headline standing, which is the standing of the last of them, so a met tier always has a
//   date, and no other state ever has one.
// - `measuredOver` alone decides the threshold that a tier's margin and bar are measured over. For a
//   met tier and one with its PQP reached it is the lowest PQP threshold above zero among the paths
//   reached (card #144): PQP alone when its PQP is, and the combined path only when both its PQP and
//   its PQF are. So a year that reaches both is measured over the combined path's lower one, though
//   the standing's `path` is `pqp`. The United-operated flights take no part in it. For any other tier
//   it is the PQP-only threshold. No share can be taken of a threshold of zero, so it is passed over,
//   and where no other is left the tier has no bar and no margin.
// - `marginPercent` is a share of that threshold less 100, in whole percents, and `marginShare` alone
//   decides which share. For a met tier it is the PQP flown or booked (card #141). For a tier with its
//   PQP reached it is the estimate, or what is flown or booked when there is nothing to project (card
//   #161), so that the margin and the bar agree. A projected tier's is its rate in hundredths, and
//   MUST NOT be worked out a second way, so that the two never disagree. A tier with no PQP has none.
// - `bar` is what `src/lib/components/PaceBar.svelte` draws, under the names and in the units of its
//   props, so that a page hands it over as it is: the threshold above, the Safe PQP, which is 120% of
//   it rounded up to a whole PQP, the share of it flown or booked, and the share projected, which is
//   the whole estimate and not the projection alone. The share projected is null when neither flights
//   nor activity have anything to project, because the estimate is then what is flown or booked.
// - `toBook` is what is still to book for a tier to reach Safe (Terry, 2026-12-17; card #163), in PQP
//   and in trips by cabin. The PQP is the tier's Safe PQP, less the current total, less the projected
//   activity line, and `gapToSafeTenths` alone works it out. The projected flight line takes no part,
//   because the trips are all those still to book, and not extras on top of the usual flying. So
//   flights of that much PQP, on any dates of the year, put the tier on pace today, or past it, and
//   leave it nothing to book.
// - The trips in a cabin are that PQP over the PQP of a typical past trip in it, rounded up, and the
//   PQP to show rounds up to a whole PQP. Both lean toward "behind". `bookingsFor` alone works them
//   out, from the gap in tenths. A typical PQP is whole, so rounding the gap up to a whole PQP first
//   would give the same trips.
// - A cabin that `trips.ts` leaves out is left out here, and the order is the one it gives.
// - `toBook` is given for a projected tier, on pace or not, and for one with no PQP, which reads
//   `FLY MORE` too. A tier on pace has it because its estimate counts the usual flying of the months
//   with no booking, so most of its year can still be to book (Terry, 2026-12-17: "Show it there too";
//   card #166). It is null where Safe is covered, which is when the PQP above is zero or less. It is
//   null too for a tier that is met, for one with its PQP reached, which needs flights and not PQP, for
//   one with no bar, which has no threshold above zero, and for one with no cabin to list. Whether a
//   tier is still possible is for the page to judge, so Gold has it even where the page calls it
//   impossible.
// - What each cabin's trips cost, `cost`, comes from each flight's price, which a page does not have
//   (card #183), so `bookingsFor` gives it null and `costedReport` in `year-costs.ts` fills it in on
//   the server, as the simulation fills in the chances below.
// - Each tier's `chancePercent`, and the pace's `range` and `whatIfs`, come from the simulation of
//   `simulate.ts` (card #172), which runs on the server alone. `yearPace` MUST NOT simulate, so that a
//   page that loads this file does not load the simulation, and it gives all three null, as for a year
//   with no history. `simulatedReport` in `simulate.ts` fills them in. `chanceOver` alone decides which
//   tiers can have a chance.
// - Every share rounds down, toward "behind", and one below zero rounds away from zero: 84.9% of a
//   threshold is a margin of -16, and a PQP of -0.5% of it is a share of -1.
// - The combined PQP and PQF path is never projected; it counts only toward `met` and, once it is
//   reached, toward the threshold that a tier is measured over. United-operated flights are counted,
//   not paced.
// - This file MUST stay usable from both the client and the server, so it MUST NOT import anything
//   from `src/lib/server/`. It imports only types from `year-standing.ts`, which calls it, and from
//   `trips.ts`, so that a page does not load the code that finds the trips.
import { dateOfDay, dateParts } from './calendar-date.ts';
import { yearEstimate, type EstimateInput, type YearEstimate } from './estimate.ts';
import { PQP_TENTHS_PER_PQP } from './pqp-activity-rules.ts';
import type { TierId } from './qualification-years.ts';
import type { TripCabin, TypicalTrip } from './trips.ts';
import type { TierStanding, YearReport } from './year-standing.ts';

/** What `yearPace` reads from a year's report. */
export type PaceReport = Pick<YearReport, 'year' | 'asOf' | 'thresholds' | 'totals' | 'tiers'>;

/** The rows that a year's estimate reads, as `EstimateInput` in `estimate.ts` describes them. */
export type PaceRows = Pick<EstimateInput, 'flights' | 'activity'>;

/** The standing in each tier at the end of one date, every row up to and including it counted. */
export interface DayStanding {
	/** `YYYY-MM-DD`. */
	date: string;
	tiers: readonly TierStanding[];
}

/** Where a tier stands for the pace. Only `projected` is projected. */
export type PaceState = 'met' | 'pqpReached' | 'noPqp' | 'projected';

/** A year's estimate with the current total that it starts from, so that the list of it adds up. */
export interface PaceEstimate extends YearEstimate {
	/** The headline PQP: flown and booked flights and activity together. */
	currentTenths: number;
}

/** A projected tier's share of its PQP-only threshold at December 31. */
export interface PaceProjection {
	/**
	 * The burndown rate in whole hundredths, rounded down: the estimate over the threshold, such as
	 * 110 for a rate of 1.10. Null only over a threshold of zero, when `onPace` is true.
	 */
	rateHundredths: number | null;
	/** True only when the estimate is at least 120% of the threshold. */
	onPace: boolean;
}

/** What a tier's bar shows, as `PaceBar.svelte` takes it. */
export interface PaceTierBar {
	/** The PQP threshold that the shares are of. */
	thresholdTenths: number;
	/** 120% of the threshold, rounded up to a whole PQP. */
	safeTenths: number;
	/** The share of the threshold that the current total is, in whole percents, rounded down. */
	flownOrBookedPercent: number;
	/** The share that the estimate is, rounded down, or null where there is nothing to project. */
	projectedPercent: number | null;
}

/** The trips in one cabin that would reach Safe, each with the cabin's typical PQP. */
export interface CabinTrips extends TypicalTrip {
	/** A whole number above zero. */
	trips: number;
	/**
	 * What the trips cost, in whole dollars, or null where nothing is behind it (card #183). `bookingsFor`
	 * gives null, and `costedReport` in `year-costs.ts` fills it in on the server.
	 */
	cost: number | null;
}

/** What is still to book for a tier to reach Safe. */
export interface PaceToBook {
	/** In tenths, rounded up to a whole PQP, and always above zero. */
	pqpTenths: number;
	/** The trips by cabin, any one of which is enough: at least one, in the order of `trips.ts`. */
	cabins: CabinTrips[];
}

/** A year's pace toward one tier. */
export interface PaceTier {
	tier: TierId;
	/** The tier's name to show, such as `Silver`. */
	name: string;
	state: PaceState;
	/**
	 * For `met`, the first date, `YYYY-MM-DD`, from which the year's rows up to that date meet the
	 * tier and go on meeting it on every later date, and null for every other state. It can be after
	 * today.
	 */
	metDate: string | null;
	/**
	 * In whole percents, rounded down: for `met` the bar's `flownOrBookedPercent` less 100, for
	 * `pqpReached` its `projectedPercent`, or `flownOrBookedPercent` where that is null, less 100, and
	 * for `projected` the projection's `rateHundredths` less 100. Null for `noPqp`, and where the tier
	 * has no bar.
	 */
	marginPercent: number | null;
	/** The projection, for `projected` only, and null otherwise. */
	projection: PaceProjection | null;
	/** The bar, or null where the tier has no threshold above zero to measure over. */
	bar: PaceTierBar | null;
	/**
	 * What is still to book to reach the bar's Safe PQP, for `projected`, on pace or not, and for
	 * `noPqp`. Null for any other, and where Safe is covered, the tier has no bar or there is no cabin
	 * to list.
	 */
	toBook: PaceToBook | null;
	/**
	 * The chance of reaching the tier's PQP-only threshold, in whole percents rounded down, from the
	 * simulation of `simulate.ts` (card #172). Null where `chanceOver` gives no threshold, where the year
	 * has nothing to project, and where there is no simulation.
	 */
	chancePercent: number | null;
}

/** The likely range of a year's PQP at December 31: the middle 80% of the simulation's year-ends. */
export interface PaceRange {
	/** In tenths, a whole 100 PQP. */
	lowTenths: number;
	/** In tenths, a whole 100 PQP, and never below `lowTenths`. */
	highTenths: number;
}

/** One tier's chance in a what-if. */
export interface PaceWhatIfTier {
	tier: TierId;
	/** As `PaceTier`'s `chancePercent`, with one more typical trip in the cabin. */
	chancePercent: number | null;
}

/** Each tier's chance with one more typical trip in a cabin. */
export interface PaceWhatIf {
	cabin: TripCabin;
	/** One entry per tier of the pace, in its order. */
	tiers: PaceWhatIfTier[];
}

/** An unfinished year's pace. */
export interface YearPace {
	estimate: PaceEstimate;
	/** One entry per tier of the headline standing, Silver then Gold. */
	tiers: PaceTier[];
	/** The likely range, or null where there is no simulation (card #172). */
	range: PaceRange | null;
	/**
	 * One entry per cabin of the typical trips, in their order, or null where there is no simulation or
	 * the year has nothing to project (card #172).
	 */
	whatIfs: PaceWhatIf[] | null;
}

/** The share of a threshold that is the Safe PQP, and from which a projected tier is on pace. */
const SAFE_PERCENT = 120;

/** `numerator / denominator` rounded down, below zero too, for a positive denominator. */
function floorDiv(numerator: number, denominator: number): number {
	const remainder = ((numerator % denominator) + denominator) % denominator;
	return (numerator - remainder) / denominator;
}

/** The share of a threshold above zero that a PQP is, in whole percents, rounded down. */
export function sharePercent(pqpTenths: number, thresholdTenths: number): number {
	return floorDiv(pqpTenths * 100, thresholdTenths);
}

/** `numerator / denominator` rounded up, for a positive denominator. */
function ceilDiv(numerator: number, denominator: number): number {
	return -floorDiv(-numerator, denominator);
}

/** The Safe PQP of a threshold: 120% of it, rounded up to a whole PQP. */
export function safePqpTenths(thresholdTenths: number): number {
	const wholePqp = ceilDiv(thresholdTenths * SAFE_PERCENT, 100 * PQP_TENTHS_PER_PQP);
	return wholePqp * PQP_TENTHS_PER_PQP;
}

/** The state of a tier, given its headline standing and the year's estimate. */
export function paceState(standing: TierStanding, yearEndTenths: number): PaceState {
	if (standing.met) return 'met';
	if (standing.pqp.met) return 'pqpReached';
	return yearEndTenths <= 0 ? 'noPqp' : 'projected';
}

/** The threshold that a tier is measured over, or null when it has none above zero. */
export function measuredOver(
	state: PaceState,
	{ pqp, combined }: Pick<TierStanding, 'pqp' | 'combined'>
): number | null {
	const reached = [
		...(pqp.met ? [pqp.requiredTenths] : []),
		...(combined?.pqp.met && combined.pqf.met ? [combined.pqp.requiredTenths] : [])
	];
	const thresholds = (
		state === 'met' || state === 'pqpReached' ? reached : [pqp.requiredTenths]
	).filter((thresholdTenths) => thresholdTenths > 0);
	return thresholds.length === 0 ? null : Math.min(...thresholds);
}

/**
 * The PQP-only threshold that a tier's chance is of, which a projected tier's badge is measured over,
 * or null for a tier with no chance: one that is met, one whose PQP is reached, and one whose
 * threshold is zero, which every run reaches (card #171). `simulate.ts` and `years-reads.ts` both take
 * it from here, so that the two cannot differ.
 */
export function chanceOver(
	standing: Pick<TierStanding, 'met' | 'pqp' | 'combined'>
): number | null {
	if (standing.met || standing.pqp.met) return null;
	return measuredOver('projected', standing);
}

/** The projection of a projected tier over its PQP-only threshold. */
export function paceProjection(yearEndTenths: number, thresholdTenths: number): PaceProjection {
	if (thresholdTenths === 0) return { rateHundredths: null, onPace: true };
	const rateHundredths = sharePercent(yearEndTenths, thresholdTenths);
	return { rateHundredths, onPace: rateHundredths >= SAFE_PERCENT };
}

/** The share of its threshold that a tier's margin is taken from, or null for a tier with no margin. */
export function marginShare(
	state: PaceState,
	projection: PaceProjection | null,
	bar: PaceTierBar | null
): number | null {
	switch (state) {
		case 'met':
			return bar?.flownOrBookedPercent ?? null;
		case 'pqpReached':
			return bar?.projectedPercent ?? bar?.flownOrBookedPercent ?? null;
		case 'noPqp':
			return null;
		case 'projected':
			return projection?.rateHundredths ?? null;
	}
}

/**
 * The PQP still to book for a tier to reach Safe, exact in tenths and always above zero, or null for a
 * tier that has nothing to book: one that is met or has its PQP reached, one with no bar, and one whose
 * current total and projected activity cover Safe, which can only be a projected tier on pace.
 */
export function gapToSafeTenths(
	{ state, bar }: Pick<PaceTier, 'state' | 'bar'>,
	{ currentTenths, activity }: Pick<PaceEstimate, 'currentTenths' | 'activity'>
): number | null {
	if ((state !== 'projected' && state !== 'noPqp') || bar === null) return null;
	const gapTenths = bar.safeTenths - currentTenths - (activity?.pqpTenths ?? 0);
	return gapTenths > 0 ? gapTenths : null;
}

/** What to book for a gap above zero, given the typical trips, or null when there are none. */
export function bookingsFor(gapTenths: number, typical: readonly TypicalTrip[]): PaceToBook | null {
	if (typical.length === 0) return null;
	return {
		pqpTenths: ceilDiv(gapTenths, PQP_TENTHS_PER_PQP) * PQP_TENTHS_PER_PQP,
		cabins: typical.map(({ cabin, typicalPqp }) => ({
			cabin,
			trips: ceilDiv(gapTenths, typicalPqp * PQP_TENTHS_PER_PQP),
			typicalPqp,
			cost: null
		}))
	};
}

/**
 * The first date of the last unbroken run of dates on which the tier is met, `days` being every date
 * of the year that has a row, in order. The last of them has the year's whole standing, so a tier
 * that the year meets is met on it, and this throws when it is not. A year with no row meets only a
 * tier whose thresholds are all zero, and meets it from January 1.
 */
function metDate(year: number, tier: TierId, days: readonly DayStanding[]): string {
	if (days.length === 0) return dateOfDay(year, 1);
	const short = days.findLastIndex(
		(day) => !day.tiers.some((standing) => standing.tier === tier && standing.met)
	);
	if (short === days.length - 1) {
		throw new RangeError(`The last date of ${year} does not meet ${tier}, which the year meets.`);
	}
	return days[short + 1].date;
}

function paceTier(
	year: number,
	standing: TierStanding,
	dayStandings: readonly DayStanding[],
	estimate: PaceEstimate,
	typical: readonly TypicalTrip[]
): PaceTier {
	const { currentTenths, yearEndTenths } = estimate;
	const state = paceState(standing, yearEndTenths);
	const thresholdTenths = measuredOver(state, standing);
	const bar: PaceTierBar | null =
		thresholdTenths === null
			? null
			: {
					thresholdTenths,
					safeTenths: safePqpTenths(thresholdTenths),
					flownOrBookedPercent: sharePercent(currentTenths, thresholdTenths),
					projectedPercent:
						estimate.flights === null && estimate.activity === null
							? null
							: sharePercent(yearEndTenths, thresholdTenths)
				};
	const projection =
		state === 'projected' ? paceProjection(yearEndTenths, standing.pqp.requiredTenths) : null;
	const share = marginShare(state, projection, bar);
	const gapTenths = gapToSafeTenths({ state, bar }, estimate);
	return {
		tier: standing.tier,
		name: standing.name,
		state,
		metDate: state === 'met' ? metDate(year, standing.tier, dayStandings) : null,
		marginPercent: share === null ? null : share - 100,
		projection,
		bar,
		toBook: gapTenths === null ? null : bookingsFor(gapTenths, typical),
		chancePercent: null
	};
}

/**
 * The pace of one year's report as of its `asOf`, given the rows that its estimate reads, the standing
 * at the end of each date of the year that has a flight or an activity row, in order, and what
 * `typicalTrips` gives for the same day and every flight, which is the same for every year. It is null
 * for a year with no thresholds, one whose December 31 is before `asOf`, and one that has not started
 * with no flight in it. It throws when the report meets a tier that the last of `dayStandings` does
 * not, and where `yearEstimate` throws.
 */
export function yearPace(
	report: PaceReport,
	rows: PaceRows,
	dayStandings: readonly DayStanding[],
	typical: readonly TypicalTrip[]
): YearPace | null {
	const [todayYear] = dateParts(report.asOf);
	if (report.thresholds === null) return null;
	if (report.year < todayYear) return null;
	if (report.year > todayYear && report.totals.flights.flights === 0) return null;

	const currentTenths = report.totals.all.pqpTenths;
	const estimate: PaceEstimate = {
		currentTenths,
		...yearEstimate({ ...rows, today: report.asOf, year: report.year, currentTenths })
	};
	return {
		estimate,
		tiers: report.tiers.map((standing) =>
			paceTier(report.year, standing, dayStandings, estimate, typical)
		),
		range: null,
		whatIfs: null
	};
}
