// The straight-line pace of an unfinished qualification year, toward each tier's PQP-only threshold.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - `yearPace` is pure: it takes one year's report from `year-standing.ts`, the latest departure
//   date of a flight in that year and the year's standing at the end of each date that has a row,
//   and reads no database, no clock and no file, so that a test can check it against any year, a
//   past one included. Today is the report's `asOf`.
// - PQP is in whole tenths throughout, as `year-standing.ts` keeps it, in fields whose names end in
//   `Tenths`. Every comparison and rounding is done in integers, so that a projection exactly at
//   120% of a threshold, or reaching it exactly on December 31, comes out the same every time.
// - The pace's date is the later of today and the latest flight in the year, flown or booked, and
//   `basis` says which; when they are the same day it is `today`. Its share of the year is its day
//   of the year, January 1 being day 1, over the days in the year, 365 or 366.
// - The pace is null for a year with no thresholds, a year whose December 31 is before today, and a
//   year that has not started and has no flight in it yet (Terry, 2026-12-10).
// - Each tier of the report's headline standing, Silver then Gold, is paced against its PQP-only
//   threshold with the headline PQP, flown and booked flights and activity together. Its state is
//   `met` when the headline standing meets it by any path, the combined path included; `pqpReached`
//   when the PQP is at or over the threshold but the United-operated flights are short; `noPqp`
//   when the PQP is 0 or less; and `projected` otherwise. Only `projected` has a projection.
// - A projection is the straight line from January 1 through the PQP on the pace's date: the
//   year-end total is PQP x days in the year / days gone. When that reaches the threshold, the day
//   it does so is the threshold's day on that line, rounded up, which is never after December 31;
//   otherwise the shortfall is the threshold less the year-end total.
// - A tier is on pace only when the projected year-end total is at least 120% of the threshold
//   (Terry, 2026-12-10: err toward "book more travel"). Anything less is behind pace, even when it
//   would reach the threshold.
// - The burndown rate is the exact year-end total over the threshold, in whole hundredths, where
//   1.00 is the straight line that lands on the threshold on December 31 (Terry, 2026-12-15, card
//   #40). It MUST be worked out from the unrounded figures and rounded down, so that it is 1.00 or
//   more exactly when the threshold is reached by December 31, and 1.20 or more exactly when the
//   tier is on pace. A tier with no projection has no rate.
// - A met tier's `metDate` is the first date from which the year's flights and activity up to and
//   including that date meet the tier by any path, its United-operated flights included, and go on
//   meeting it on every later date (card #141). Every row of one date counts together. A negative
//   activity row can undo a tier, so the date is the first of the last unbroken run and not the
//   first date that ever met it. It is a flight's or an activity row's date, and is after today when
//   a booked flight meets the tier. The standing of each date is worked out by the same function as
//   the headline standing, which is the standing of the last of them, so a met tier always has a
//   date, and no other state ever has one.
// - `marginPercent` is the PQP over a threshold, less 100%, in whole percents (card #141). For
//   a met tier and one with its PQP reached, the threshold is the lowest PQP threshold above zero
//   among the paths reached (card #144): PQP alone when its PQP is, and the combined path only when
//   both its PQP and its PQF are. So a year that reaches both is measured over the combined path's
//   lower one, though its `path` is `pqp`. The United-operated flights take no part in it. A
//   threshold of zero, which the thresholds file allows, is passed over, because no share of it can
//   be taken, and a tier that reaches no path with a threshold above zero has no margin.
// - A projected tier's margin is its rate in hundredths less 100, and MUST NOT be worked out a
//   second way, so that the two never disagree. A tier with no PQP has no margin.
// - Every rounding leans toward "behind": the share of the threshold rounds down to a whole
//   percent, the share of the year up, the rate down to a whole hundredth, and the year-end total
//   down to a whole PQP, so that the shortfall rounds up. The day the threshold is reached rounds up.
//   The margin rounds down, so a negative one rounds away from zero: 84.9% of a threshold is -16.
// - The combined PQP and PQF path is never projected; it counts only toward `met` and, once it is
//   reached, the margin. United-operated flights are counted, not paced.
// - This file MUST stay usable from both the client and the server, so it MUST NOT import anything
//   from `src/lib/server/`. It imports only types from `year-standing.ts`, which calls it.
import type { TierPath, TierStanding, YearReport } from './year-standing.ts';
import type { TierId } from './qualification-years.ts';

/** What `yearPace` reads from a year's report. */
export type PaceReport = Pick<YearReport, 'year' | 'asOf' | 'thresholds' | 'totals' | 'tiers'>;

/** The standing in each tier at the end of one date, every row up to and including it counted. */
export interface DayStanding {
	/** `YYYY-MM-DD`. */
	date: string;
	tiers: readonly TierStanding[];
}

/** Why the pace has the date it has: today, or the latest flight in the year, which is later. */
export type PaceBasis = 'today' | 'latestFlight';

/** Where a tier stands for the pace. Only `projected` is projected. */
export type PaceState = 'met' | 'pqpReached' | 'noPqp' | 'projected';

/** A tier's straight-line projection to December 31. */
export interface PaceProjection {
	/**
	 * The burndown rate in whole hundredths, rounded down: the projected year-end total over the
	 * threshold, such as 110 for a rate of 1.10. It is at least 100 exactly when `reachDate` is not
	 * null, and at least 120 exactly when `onPace` is true.
	 */
	rateHundredths: number;
	/** The share of the threshold reached, in whole percents, rounded down. */
	percentOfThreshold: number;
	/** The projected PQP at December 31, in tenths, rounded down to a whole PQP. */
	yearEndTenths: number;
	/** True only when the projected year-end total is at least 120% of the threshold. */
	onPace: boolean;
	/**
	 * The day, `YYYY-MM-DD`, the threshold is reached if the rate holds, or null when it is not
	 * reached by December 31.
	 */
	reachDate: string | null;
	/** The month of `reachDate`, 1 for January to 12 for December, or null with it. */
	reachMonth: number | null;
	/** The threshold less the year-end total, in tenths, or null when the threshold is reached. */
	shortfallTenths: number | null;
}

/** A year's pace toward one tier. */
export interface PaceTier {
	tier: TierId;
	/** The tier's name to show, such as `Silver`. */
	name: string;
	state: PaceState;
	/** The path that met the tier, as the headline standing gives it, or null when it is not met. */
	path: TierPath | null;
	/**
	 * For `met`, the first date, `YYYY-MM-DD`, from which the year's rows up to that date meet the
	 * tier and go on meeting it on every later date, and null for every other state. It can be after
	 * today.
	 */
	metDate: string | null;
	/**
	 * The PQP over a threshold, less 100%, in whole percents, rounded down: for `met` and
	 * `pqpReached` over the lowest PQP threshold above zero among the paths whose PQP, and PQF where
	 * the path has one, are reached, which can be the combined path's when `path` is `pqp`, and for
	 * `projected` the projection's `rateHundredths` less 100. Null for `noPqp`, and where every path
	 * reached has a threshold of zero.
	 */
	marginPercent: number | null;
	/** The headline PQP: flown and booked flights and activity together. */
	pqpTenths: number;
	/** The tier's PQP-only threshold. */
	thresholdTenths: number;
	/** The year's United-operated flights, the tier's minimum, and how many more it needs, 0 or more. */
	unitedFlights: { count: number; required: number; needed: number };
	/** The projection, for `projected` only, and null otherwise. */
	projection: PaceProjection | null;
}

/** An unfinished year's pace. */
export interface YearPace {
	/** The pace's date, `YYYY-MM-DD`: the later of today and the latest flight in the year. */
	date: string;
	basis: PaceBasis;
	/** The pace date's day of the year, January 1 being day 1. */
	dayOfYear: number;
	/** 365, or 366 in a leap year. */
	daysInYear: number;
	/** The share of the year gone by the pace's date, in whole percents, rounded up. */
	percentOfYear: number;
	/** One entry per tier of the headline standing, Silver then Gold. */
	tiers: PaceTier[];
}

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function parts(date: string): [number, number, number] {
	const match = DATE.exec(date);
	if (!match)
		throw new RangeError(`The date ${JSON.stringify(date)} is not written as YYYY-MM-DD.`);
	return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function isLeap(year: number): boolean {
	return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

function monthLengths(year: number): number[] {
	return [31, isLeap(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
}

/** The days in `year`: 365, or 366 in a leap year. */
export function daysInYear(year: number): number {
	return isLeap(year) ? 366 : 365;
}

/** The day of the year of a `YYYY-MM-DD` date, January 1 being day 1. */
export function dayOfYear(date: string): number {
	const [year, month, day] = parts(date);
	const lengths = monthLengths(year);
	if (month < 1 || month > 12 || day < 1 || day > lengths[month - 1]) {
		throw new RangeError(`The date ${JSON.stringify(date)} is not a real date.`);
	}
	let days = day;
	for (let index = 0; index < month - 1; index += 1) days += lengths[index];
	return days;
}

/** The `YYYY-MM-DD` date of day `day` of `year`, January 1 being day 1. */
export function dateOfDay(year: number, day: number): string {
	if (!Number.isSafeInteger(day) || day < 1 || day > daysInYear(year)) {
		throw new RangeError(`${year} has no day ${day}.`);
	}
	const lengths = monthLengths(year);
	let month = 0;
	let rest = day;
	while (rest > lengths[month]) {
		rest -= lengths[month];
		month += 1;
	}
	const two = (value: number) => String(value).padStart(2, '0');
	return `${String(year).padStart(4, '0')}-${two(month + 1)}-${two(rest)}`;
}

/** `numerator / denominator` rounded down, for a numerator of 0 or more and a positive denominator. */
function floorDiv(numerator: number, denominator: number): number {
	return (numerator - (numerator % denominator)) / denominator;
}

/** `numerator / denominator` rounded up, for a numerator of 0 or more and a positive denominator. */
function ceilDiv(numerator: number, denominator: number): number {
	return floorDiv(numerator + denominator - 1, denominator);
}

function projection(
	year: number,
	pqpTenths: number,
	thresholdTenths: number,
	daysGone: number,
	days: number
): PaceProjection {
	// The year-end total is pqp x days / daysGone. It reaches the threshold when
	// pqp x days >= threshold x daysGone, and is on pace when it is at least 12/10 of the threshold.
	const yearEndScaled = pqpTenths * days;
	const reached = yearEndScaled >= thresholdTenths * daysGone;
	const yearEndTenths = floorDiv(yearEndScaled, daysGone * 10) * 10;
	const reachDate = reached
		? dateOfDay(year, ceilDiv(thresholdTenths * daysGone, pqpTenths))
		: null;
	return {
		rateHundredths: floorDiv(yearEndScaled * 100, thresholdTenths * daysGone),
		percentOfThreshold: floorDiv(pqpTenths * 100, thresholdTenths),
		yearEndTenths,
		onPace: yearEndScaled * 10 >= thresholdTenths * 12 * daysGone,
		reachDate,
		reachMonth: reachDate === null ? null : parts(reachDate)[1],
		shortfallTenths: reached ? null : thresholdTenths - yearEndTenths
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

/**
 * `pqpTenths` over the lowest PQP threshold above zero among the paths that `standing` reaches, its
 * United-operated flights left aside, less 100%, rounded down, or null when there is none.
 */
function marginOver(pqpTenths: number, { pqp, combined }: TierStanding): number | null {
	const reached = [
		...(pqp.met ? [pqp.requiredTenths] : []),
		...(combined?.pqp.met && combined.pqf.met ? [combined.pqp.requiredTenths] : [])
	].filter((thresholdTenths) => thresholdTenths > 0);
	return reached.length === 0 ? null : floorDiv(pqpTenths * 100, Math.min(...reached)) - 100;
}

function paceTier(
	report: PaceReport,
	standing: TierStanding,
	dayStandings: readonly DayStanding[],
	daysGone: number,
	days: number
): PaceTier {
	const pqpTenths = report.totals.all.pqpTenths;
	const thresholdTenths = standing.pqp.requiredTenths;
	const count = report.totals.all.unitedFlights;
	const required = standing.unitedFlights.required;
	const state: PaceState = standing.met
		? 'met'
		: pqpTenths >= thresholdTenths
			? 'pqpReached'
			: pqpTenths <= 0
				? 'noPqp'
				: 'projected';
	const projected =
		state === 'projected'
			? projection(report.year, pqpTenths, thresholdTenths, daysGone, days)
			: null;
	return {
		tier: standing.tier,
		name: standing.name,
		state,
		path: standing.path,
		metDate: state === 'met' ? metDate(report.year, standing.tier, dayStandings) : null,
		marginPercent:
			projected !== null
				? projected.rateHundredths - 100
				: state === 'noPqp'
					? null
					: marginOver(pqpTenths, standing),
		pqpTenths,
		thresholdTenths,
		unitedFlights: { count, required, needed: Math.max(0, required - count) },
		projection: projected
	};
}

/**
 * The pace of one year's report as of its `asOf`, given the latest departure date of a flight in the
 * year, flown or booked, or null when the year has none, and the standing at the end of each date
 * that has a flight or an activity row, in order. It is null for a year with no thresholds, one whose
 * December 31 is before `asOf`, and one that has not started with no flight in it. It throws when
 * `latestFlight` does not fall in the report's year, and when the report meets a tier that the last
 * of `dayStandings` does not.
 */
export function yearPace(
	report: PaceReport,
	latestFlight: string | null,
	dayStandings: readonly DayStanding[]
): YearPace | null {
	const [todayYear] = parts(report.asOf);
	if (latestFlight !== null && parts(latestFlight)[0] !== report.year) {
		throw new RangeError(`A flight of ${latestFlight} does not fall in ${report.year}.`);
	}
	if (report.thresholds === null) return null;
	if (report.year < todayYear) return null;
	if (report.year > todayYear && latestFlight === null) return null;

	const basis: PaceBasis =
		latestFlight !== null && latestFlight > report.asOf ? 'latestFlight' : 'today';
	const date = basis === 'latestFlight' && latestFlight !== null ? latestFlight : report.asOf;
	const days = daysInYear(report.year);
	const daysGone = dayOfYear(date);
	return {
		date,
		basis,
		dayOfYear: daysGone,
		daysInYear: days,
		percentOfYear: ceilDiv(daysGone * 100, days),
		tiers: report.tiers.map((standing) => paceTier(report, standing, dayStandings, daysGone, days))
	};
}
