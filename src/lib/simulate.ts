// The chance of reaching each tier, and the likely year-end range, from Terry's own past (card #171).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - `simulateYear` is pure: it reads no database, no clock and no file, and calls no random source but
//   its own. Today is a parameter, as it is in `estimate.ts`.
// - It plays out the rest of a year many times, each a run. What is known counts in full in every run:
//   the year's current total, flown and booked flights and PQP activity, annual recurring rows included,
//   as `yearEstimate` counts it (Terry, 2026-12-17). The caller passes it as `currentTenths`.
// - The rest of the year is drawn from his past at the same time of year, with the last 12 months
//   weighted most (Terry, 2026-12-17). The past is cut into 12-month windows: window 0 is the last 12
//   months as `lastTwelveMonths` gives them, window 1 the 12 months before it, and so on back to the
//   oldest row. Each remaining month of each run is drawn on its own: a window is picked, window k with
//   weight 1/2 to the power k, and that window's same calendar month gives its trips and its activity.
//   A window with no flight and no activity row in it, of any kind, MUST NOT be picked.
// - The remaining months are those of the year after today. The month of today gives only the days
//   after today's day of the month, and none when today is its last day. A year that has not begun has
//   all twelve, and a year whose December 31 is today or earlier has none.
// - A trip is a home-to-home trip from `flightTrips`, whole, counted in the month it departs. Only the
//   flights dated today or earlier are grouped into trips, so that a booking takes no part in the past
//   that is drawn from. A trip under way is then the flights it has flown, as `flightTrips` gives a trip
//   with no way back.
// - Activity is counted by its own date. An annual recurring row MUST NOT be drawn, because it already
//   counts in full in the current total. In a year with United's Economy Plus subscription, an Economy
//   Plus seat purchase MUST NOT be drawn either, as `estimate.ts` leaves it out of its rate (card #159),
//   and the year has the subscription on the same rule as there.
// - A booked flight MUST NOT be counted twice, and a booking MUST NOT lower any run's year-end. So a
//   booked flight stands in for the drawn flying of its own month: a run adds, for each remaining month,
//   the PQP of the drawn trips less the PQP of the year's flights booked after today in that month, or
//   nothing when that is below zero. Its flight PQP for the month is then the larger of the booked and
//   the drawn, the booked being in the current total. A booking raises the current total by its PQP and
//   lowers that month's addition by no more than it, and the picks do not depend on it, so every run's
//   year-end, every chance and both ends of the range are the same or higher.
// - The runs are seeded from today's date and nothing else, so the same data on the same day gives the
//   same figures on every load. The seed is the 32-bit FNV-1a hash of the date's text, and the numbers are
//   drawn with mulberry32. `Math.random` and the clock MUST NOT be used. The number of runs is a
//   parameter, `SIMULATION_RUNS` by default.
// - The chance of a tier is the share of runs whose year-end reaches its PQP-only threshold, the one the
//   badge measures in `pace.ts` (`measuredOver` for a projected tier). It rounds down to a whole
//   percent, so 99.6% is 99%. It is null for a tier that is met, or whose PQP is reached, because the
//   chance shows beside `ON PACE` and `FLY MORE` only, and null for a threshold of zero, which every run
//   reaches.
// - The likely range is the middle 80% of the runs' year-ends: the 10th to the 90th percentile, each the
//   nearest rank of the year-ends in order, the value at position ceil(p x runs / 100), counted from 1.
//   Both ends round down to a whole 100 PQP. So on the year's December 31 every run is the current
//   total, and the range narrows to that one figure, rounded down.
// - A what-if is one more typical trip in each cabin that `typicalTrips` gives (card #162), in its
//   order, its PQP added to every run, giving each tier's chance again. Economy is never one, and a cabin
//   he has never flown is left out, because `typicalTrips` leaves both out. A cabin upgrade is not a
//   what-if.
// - A year with no history to draw from, which is no window that can be picked, gives no chance, range or
//   what-if: `simulateYear` gives null, never a zero.
// - Every projected figure rounds toward "behind", as the rest of the app does.
// - PQP is in whole tenths, in fields whose names end in `Tenths`, as `year-standing.ts` keeps it. A
//   typical trip's `typicalPqp` alone is in whole PQP, as `trips.ts` gives it.
// - A year's report carries its simulation in its pace (card #172): each tier's `chancePercent`, the
//   pace's `range` and its `whatIfs`, which `simulatedReport` fills in from `simulateYear`, and which
//   the years API gives. A year with no pace, which is one with no thresholds, one whose December 31 is
//   before today and one not started with no flight in it, has none of them. A year with no history
//   has all of them null. A year that has nothing to project, where the pace's estimate has neither a
//   flight line nor an activity line, as on its December 31, gives null for every chance and for the
//   what-ifs, and still gives its range, which on December 31 is the current total, rounded down. The
//   API MUST NOT give a trip, an airport or a date of one with them.
// - The list of the years and the read of one year MUST give the same simulation, so both MUST call
//   `simulatedReport` with the same today, every flight and every activity row of every year, and the
//   same typical trips.
// - This file MUST stay usable from both the client and the server, so it MUST NOT import anything
//   from `src/lib/server/`.
import { dateOfDay, dateParts, dayOfYear, daysInYear } from './calendar-date.ts';
import { isSeatPurchase, isSubscription, type EstimateActivity } from './estimate.ts';
import { chanceOver, type YearPace } from './pace.ts';
import { PQP_TENTHS_PER_PQP } from './pqp-activity-rules.ts';
import type { TierId } from './qualification-years.ts';
import { flightTrips, type TripCabin, type TripFlight, type TypicalTrip } from './trips.ts';
import type { TierStanding, YearReport } from './year-standing.ts';

/**
 * The number of runs when the caller names none, which the years API uses (card #172).
 *
 * - The Worker's CPU limit is the Workers Paid plan's default, 30 seconds of CPU time a request, because
 *   `cloudflare.config.ts` sets no `limits.cpu_ms`. A read of every year SHOULD take under a quarter of
 *   it, and a change to this number MUST be measured again against it.
 * - Measured on 2026-12-17 on the project's linux/arm64 agentspace host, 4 Neoverse-V3 cores, with
 *   fictional rows: 1,495 flights and 600 activity rows over 15 years, two of the years with a pace.
 * - In Node 26, `simulatedReport` of both years took a median 13.3 ms at 10,000 runs and 6.3 ms at 2,000.
 *   With 241 flights and 240 activity rows over 7 years, it took 9.4 ms and 2.6 ms.
 * - In workerd, under `vite preview` of the build, `GET .../years` took a median 24.0 ms of wall time at
 *   10,000 runs, 19.0 ms at 2,000, 30.6 ms at 20,000 and 13.1 ms with no simulation, its D1 reads and
 *   Access check included. `GET .../years/<yyyy>` of the year with every month to draw took 18.3 ms.
 * - So 10,000 runs cost about 11 ms of a read, well under the limit, and keep a chance's standard error
 *   at half a percentage point or less, so that a chance moves little from one day's seed to the next.
 */
export const SIMULATION_RUNS = 10_000;

/** What `simulateYear` reads. */
export interface SimulationInput {
	/** `YYYY-MM-DD`. */
	today: string;
	/** The activity year whose December 31 is simulated. */
	year: number;
	/** The year's flown and booked flights and activity together, annual recurring rows included. */
	currentTenths: number;
	/** Every flight of every year, flown and booked, as `trips.ts` needs them. */
	flights: readonly TripFlight[];
	/** Every activity row of every year, annual recurring rows included. */
	activity: readonly EstimateActivity[];
	/** The year's headline standing in each tier, Silver then Gold, as `year-standing.ts` gives it. */
	tiers: readonly Pick<TierStanding, 'tier' | 'met' | 'pqp' | 'combined'>[];
	/** What `typicalTrips` gives for today and every flight. */
	typical: readonly TypicalTrip[];
}

/** The chance of one tier. */
export interface TierChance {
	tier: TierId;
	/**
	 * The share of runs that reach the tier's PQP-only threshold, in whole percents rounded down. Null
	 * for a tier that is met or has its PQP reached, and for a threshold of zero.
	 */
	chancePercent: number | null;
}

/** The middle 80% of the runs' year-ends. */
export interface LikelyRange {
	/** The 10th percentile, in tenths, rounded down to a whole 100 PQP. */
	lowTenths: number;
	/** The 90th percentile, in tenths, rounded down to a whole 100 PQP. */
	highTenths: number;
}

/** Each tier's chance with one more typical trip in a cabin. */
export interface WhatIf {
	cabin: TripCabin;
	/** Whole PQP, as `typicalTrips` gives it. */
	typicalPqp: number;
	/** One entry per tier, in the order of the input's `tiers`. */
	tiers: TierChance[];
}

/** A year's simulation. */
export interface YearSimulation {
	runs: number;
	/** One entry per tier, in the order of the input's `tiers`. */
	tiers: TierChance[];
	range: LikelyRange;
	/** One entry per typical trip, in the order `typicalTrips` gives them. */
	whatIfs: WhatIf[];
}

/** The PQP of a whole 100 PQP, in tenths. */
const RANGE_STEP_TENTHS = 100 * PQP_TENTHS_PER_PQP;

/** The percentiles of the likely range. */
const LOW_PERCENTILE = 10;
const HIGH_PERCENTILE = 90;

/** `numerator / denominator` rounded down, below zero too, for a positive denominator. */
function floorDiv(numerator: number, denominator: number): number {
	const remainder = ((numerator % denominator) + denominator) % denominator;
	return (numerator - remainder) / denominator;
}

/** The 32-bit FNV-1a hash of a date's text, the seed of its runs. */
function dateSeed(date: string): number {
	let hash = 0x811c9dc5;
	for (let index = 0; index < date.length; index += 1) {
		hash = Math.imul(hash ^ date.charCodeAt(index), 0x01000193) >>> 0;
	}
	return hash;
}

/**
 * The numbers of a day's runs, each at least 0 and below 1, from mulberry32 seeded with the date. The
 * same date always gives the same numbers in the same order.
 */
export function seededRandom(date: string): () => number {
	let state = dateSeed(date);
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let value = Math.imul(state ^ (state >>> 15), state | 1);
		value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
		return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
	};
}

/** The share of runs, in whole percents rounded down, so that 99.6% is 99. */
export function chancePercent(hits: number, runs: number): number {
	return floorDiv(hits * 100, runs);
}

/** The middle 80% of year-ends in tenths, of which there is at least one, as the rule above says. */
export function likelyRange(yearEndsTenths: readonly number[]): LikelyRange {
	const sorted = yearEndsTenths.toSorted((a, b) => a - b);
	const nearestRank = (percentile: number) =>
		sorted[Math.max(Math.ceil((percentile * sorted.length) / 100), 1) - 1];
	const roundDown = (tenths: number) => floorDiv(tenths, RANGE_STEP_TENTHS) * RANGE_STEP_TENTHS;
	return {
		lowTenths: roundDown(nearestRank(LOW_PERCENTILE)),
		highTenths: roundDown(nearestRank(HIGH_PERCENTILE))
	};
}

/** The PQP of a row, checked to be a whole number. */
function whole(value: number): number {
	if (!Number.isSafeInteger(value)) {
		throw new RangeError(`A row’s PQP ${JSON.stringify(value)} is not a whole number.`);
	}
	return value;
}

/**
 * The window of a date on or before today: 0 for the last 12 months, 1 for the 12 before them, and so
 * on. Its bounds are those of `lastTwelveMonths`, moved back a year at a time, compared as text.
 */
function windowOf(date: string, today: string): number {
	const [year] = dateParts(date);
	const [todayYear] = dateParts(today);
	return todayYear - year - (date.slice(4) > today.slice(4) ? 1 : 0);
}

/** One window's trips and activity by calendar month, in tenths, January at 0. */
interface PastWindow {
	/** The window's number, 0 for the last 12 months. */
	index: number;
	/** The PQP of the trips that depart in each month. */
	tripTenths: number[];
	/** The PQP of the activity rows drawn from in each month. */
	activityTenths: number[];
	/** As the two above, for the days of today's month after today's day only. */
	lateTripTenths: number;
	lateActivityTenths: number;
}

/** The windows that hold any flight or activity row on or before today, by number. */
function pastWindows(input: SimulationInput): Map<number, PastWindow> {
	const { today, year } = input;
	const [, todayMonth] = dateParts(today);
	const windows = new Map<number, PastWindow>();
	const windowAt = (date: string): PastWindow => {
		const index = windowOf(date, today);
		let found = windows.get(index);
		if (!found) {
			found = {
				index,
				tripTenths: Array<number>(12).fill(0),
				activityTenths: Array<number>(12).fill(0),
				lateTripTenths: 0,
				lateActivityTenths: 0
			};
			windows.set(index, found);
		}
		return found;
	};
	/** Adds a row's PQP to its window, in its month and, when it is after today's day, to the late part. */
	const add = (date: string, tenths: number, kind: 'trip' | 'activity') => {
		const window = windowAt(date);
		const [, month] = dateParts(date);
		const late = month === todayMonth && date.slice(4) > today.slice(4);
		if (kind === 'trip') {
			window.tripTenths[month - 1] += tenths;
			if (late) window.lateTripTenths += tenths;
		} else {
			window.activityTenths[month - 1] += tenths;
			if (late) window.lateActivityTenths += tenths;
		}
	};

	const flown = input.flights.filter((flight) => {
		// `dayOfYear` throws on a date that does not exist.
		dayOfYear(flight.departureDate);
		return flight.departureDate <= today;
	});
	for (const { departureDate } of flown) windowAt(departureDate);
	for (const trip of flightTrips(flown)) {
		const pqp = trip.reduce((sum, flight) => sum + whole(flight.pqp), 0);
		add(trip[0].departureDate, pqp * PQP_TENTHS_PER_PQP, 'trip');
	}

	const subscribed = input.activity.some(
		(row) => dateParts(row.date)[0] === year && isSubscription(row)
	);
	for (const row of input.activity) {
		dayOfYear(row.date);
		if (row.date > today) continue;
		windowAt(row.date);
		if (row.annualRecurring || (subscribed && isSeatPurchase(row))) continue;
		add(row.date, whole(row.pqpTenths), 'activity');
	}
	return windows;
}

/** A month still to draw: its number, January at 1, and whether it is only the days after today. */
interface RemainingMonth {
	month: number;
	late: boolean;
}

/** The remaining months of the year as of today, in order. */
function remainingMonths(today: string, year: number): RemainingMonth[] {
	const [todayYear, todayMonth] = dateParts(today);
	if (year > todayYear) {
		return Array.from({ length: 12 }, (_, index) => ({ month: index + 1, late: false }));
	}
	if (year < todayYear) return [];
	const months: RemainingMonth[] = [];
	// Today's month has days after today unless tomorrow is in the next month, or the next year.
	const day = dayOfYear(today);
	if (day < daysInYear(year) && dateParts(dateOfDay(year, day + 1))[1] === todayMonth) {
		months.push({ month: todayMonth, late: true });
	}
	for (let month = todayMonth + 1; month <= 12; month += 1) months.push({ month, late: false });
	return months;
}

/** The chance of each tier with `extraTenths` added to every year-end. */
function chances(
	tiers: SimulationInput['tiers'],
	yearEndsTenths: readonly number[],
	extraTenths: number
): TierChance[] {
	return tiers.map((standing) => {
		const thresholdTenths = chanceOver(standing);
		if (thresholdTenths === null) return { tier: standing.tier, chancePercent: null };
		const hits = yearEndsTenths.filter((tenths) => tenths + extraTenths >= thresholdTenths).length;
		return { tier: standing.tier, chancePercent: chancePercent(hits, yearEndsTenths.length) };
	});
}

/**
 * The simulation of a year as of its `today`, over `runs` runs, or null when there is no history to draw
 * from. It throws when `runs` is not a whole number above zero, when a date is not a real date, and when
 * the PQP of a row is not a whole number.
 */
export function simulateYear(
	input: SimulationInput,
	runs: number = SIMULATION_RUNS
): YearSimulation | null {
	if (!Number.isSafeInteger(runs) || runs < 1) {
		throw new RangeError(`The runs ${JSON.stringify(runs)} are not a whole number above zero.`);
	}
	const { today, year } = input;
	dayOfYear(today);

	const windows = [...pastWindows(input).values()].sort((a, b) => a.index - b.index);
	if (windows.length === 0) return null;

	/** The PQP of the year's flights booked after today, by calendar month, January at 0. */
	const bookedTenths = Array<number>(12).fill(0);
	for (const flight of input.flights) {
		const [flightYear, month] = dateParts(flight.departureDate);
		if (flightYear === year && flight.departureDate > today) {
			bookedTenths[month - 1] += whole(flight.pqp) * PQP_TENTHS_PER_PQP;
		}
	}

	// What each window adds to a run for each remaining month, the booking rule above applied.
	const months = remainingMonths(today, year);
	const adds = windows.map((window) =>
		months.map(({ month, late }) => {
			const trips = late ? window.lateTripTenths : window.tripTenths[month - 1];
			const activity = late ? window.lateActivityTenths : window.activityTenths[month - 1];
			return Math.max(0, trips - bookedTenths[month - 1]) + activity;
		})
	);
	// Window k weighs 1/2 to the power k.
	const cumulative: number[] = [];
	let totalWeight = 0;
	for (const window of windows) {
		totalWeight += 2 ** -window.index;
		cumulative.push(totalWeight);
	}

	const random = seededRandom(today);
	const yearEndsTenths: number[] = [];
	for (let run = 0; run < runs; run += 1) {
		let tenths = input.currentTenths;
		for (let at = 0; at < months.length; at += 1) {
			const point = random() * totalWeight;
			const picked = cumulative.findIndex((weight) => point < weight);
			tenths += adds[picked === -1 ? windows.length - 1 : picked][at];
		}
		yearEndsTenths.push(tenths);
	}

	return {
		runs,
		tiers: chances(input.tiers, yearEndsTenths, 0),
		range: likelyRange(yearEndsTenths),
		whatIfs: input.typical.map(({ cabin, typicalPqp }) => ({
			cabin,
			typicalPqp,
			tiers: chances(input.tiers, yearEndsTenths, whole(typicalPqp) * PQP_TENTHS_PER_PQP)
		}))
	};
}

/** What `simulatedReport` reads beside a year's report: every row of every year. */
export interface SimulationRows {
	/** Every flight of every year, flown and booked. */
	flights: readonly TripFlight[];
	/** Every activity row of every year, annual recurring rows included. */
	activity: readonly EstimateActivity[];
}

/**
 * A pace with a simulation's figures, by the rules above: `simulation` null gives every chance, the
 * range and the what-ifs null, and a pace with nothing to project gives its range alone.
 */
export function simulatedPace(pace: YearPace, simulation: YearSimulation | null): YearPace {
	if (simulation === null) {
		return {
			...pace,
			tiers: pace.tiers.map((tier) => ({ ...tier, chancePercent: null })),
			range: null,
			whatIfs: null
		};
	}
	const projects = pace.estimate.flights !== null || pace.estimate.activity !== null;
	const chanceIn = (tiers: readonly TierChance[], tier: TierId) =>
		projects ? (tiers.find((each) => each.tier === tier)?.chancePercent ?? null) : null;
	return {
		...pace,
		tiers: pace.tiers.map((tier) => ({
			...tier,
			chancePercent: chanceIn(simulation.tiers, tier.tier)
		})),
		range: { lowTenths: simulation.range.lowTenths, highTenths: simulation.range.highTenths },
		whatIfs: projects
			? simulation.whatIfs.map(({ cabin, tiers }) => ({
					cabin,
					tiers: pace.tiers.map(({ tier }) => ({ tier, chancePercent: chanceIn(tiers, tier) }))
				}))
			: null
	};
}

/**
 * A year's report with its pace's simulation, over `runs` runs, as of the report's `asOf`. `rows` MUST
 * hold every flight and every activity row of every year, and `typical` MUST be what `typicalTrips`
 * gives for the same day and every flight. A report with no pace is given back as it is.
 */
export function simulatedReport(
	report: YearReport,
	rows: SimulationRows,
	typical: readonly TypicalTrip[],
	runs: number = SIMULATION_RUNS
): YearReport {
	const { pace } = report;
	if (pace === null) return report;
	const simulation = simulateYear(
		{
			today: report.asOf,
			year: report.year,
			currentTenths: pace.estimate.currentTenths,
			flights: rows.flights,
			activity: rows.activity,
			tiers: report.tiers,
			typical
		},
		runs
	);
	return { ...report, pace: simulatedPace(pace, simulation) };
}
