// What the years and pace pages read from the years API, turned back into the `YearReport` their
// display code takes.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - The API's JSON, `yearReportJson` in `src/lib/server/years.ts`, gives PQP as a JSON number of PQP
//   with at most one decimal place. The pages' display code takes exact tenths, so every PQP is
//   converted back here with `Math.round(pqp * 10)`, which is exact for a number that began as
//   tenths. A caller that adds PQP MUST add the tenths of the report this file returns, never the
//   API's numbers.
// - The API gives a tier's burndown rate as a JSON number with at most two decimal places, and it is
//   converted back here to the exact hundredths of `src/lib/pace.ts`. Code that compares a rate MUST
//   compare the hundredths, because a product such as 0.29 * 100 is not exact.
// - The parts of a pace MUST agree, or the read throws, so that no page draws a badge, a line, a bar
//   and a list that tell different stories (cards #141 and #152). Each rule is `src/lib/pace.ts`'s
//   own, by its functions where it has one:
//   - The estimate starts from the year's headline PQP, and its total is the sum of its parts. A
//     projected line is a whole PQP above zero, over a number of months above zero and up to 12.
//   - The pace has each tier of the year's `tiers` once, in any order.
//   - A tier's `state` is what its standing and the estimate make it. Its `metDate` is a real date
//     for a met tier, and null for any other.
//   - A projected tier's `projection` is the estimate over the standing's PQP-only threshold, and any
//     other tier has none.
//   - Its `bar` is over the threshold that the tier is measured over, with the Safe PQP of that
//     threshold and the shares of it that the current total and the estimate are. It is null only
//     where there is no such threshold, and its projected share only where the estimate has no line.
//   - Its `marginPercent` is the share that `marginShare` takes it from, less 100, and null where there
//     is none: the projected rate, a met tier's share flown or booked, or the estimate's share of a
//     tier with its PQP reached.
//   - Its `toBook` is null for a tier with nothing to book, as `gapToSafeTenths` tells from the state,
//     the bar and the estimate. For any other, on pace or not, its PQP and each cabin's trips are the
//     ones that the gap to Safe and the cabin's typical PQP make, its cabins are in the order of
//     `TRIP_CABINS`, each at most once, and economy is none of them.
// - The typical PQP of a trip comes from flights that the JSON does not have, so it is only checked to
//   be a whole PQP above zero. A null `toBook` of a tier that has something to book is taken to mean
//   that no cabin has a past trip, because nothing in the year can show that it has one. The typical
//   trips are the same for every tier, though, so a year whose tiers with something to book do not all
//   have the same cabins and typical PQP, or all have null, is refused. A tier that lacks the field is
//   refused too, as one that lacks any other is.
// - The simulation's figures (card #172) are checked against the rest of the pace, by the rules of
//   `src/lib/simulate.ts`:
//   - `range` is null or `{ low, high }`, each a whole 100 PQP, the low end not above the high one.
//   - A year is simulated when it has a range and something to project, a flight line or an activity
//     line. In any other, every tier's `chancePercent` and the `whatIfs` MUST be null.
//   - In a simulated year, a tier's `chancePercent` is null where `chanceOver` gives it no threshold,
//     and otherwise a whole percent from 0 to 100.
//   - `whatIfs` is a list of `{ cabin, tiers }`, its cabins in the order of `TRIP_CABINS`, each at most
//     once and never economy, and the same cabins as `toBook`'s wherever a tier has something to book.
//     Its `tiers` are the pace's, in their order, each with a chance that is null where the tier's own
//     is, and otherwise from the tier's own to 100.
//   - How the runs are drawn is not checked, so its rule MAY change.
// - The costs (card #183) are checked by this file's own copy of the rules of `src/lib/year-costs.ts`
//   and `src/lib/flight-costs.ts`, as far as the JSON can show them, because it does not have the
//   flights or their prices:
//   - `flightCosts` covers the year's flights, flown and booked: its row of all flights counts as many
//     as `totals.flights`, and its PQP per flight is theirs, rounded down.
//   - In each row, every figure is a whole number or null, and null exactly where nothing is behind it:
//     PQP per dollar with no flight with a real price, PQP per flight with no flight, and dollars per
//     mile, which is at least a cent, with no flight with a price. The flights with a price are no more
//     than the row's flights.
//   - A cabin is listed only with a price, real or estimated, in the order of `TRIP_CABINS`, each at
//     most once and never economy, and the cabins cover no more flights than the row of all flights.
//   - Each cabin of a `toBook` has a `cost` that is null, or whole dollars, a multiple of $10 above
//     zero. Every tier that books trips in a cabin works its cost out at the same price per trip, so the
//     costs are all null or none, and agree as one price per trip rounded up to the next $10 makes them.
//   - A `flightCosts` that is null or lacking is refused, as any other field that is.
// - Every value is checked and given back as it came.
// - `yearReportFromJson` and `parseYearReports` MUST check the shape and throw a `TypeError` for
//   anything that is not the API's JSON, so that the read fails with SvelteKit's error page and
//   not with a page of undefined values. They MUST NOT fill in a share, a projection or a date that
//   the JSON lacks: every value is a field of it, as `src/lib/pace-display.ts` requires of the pace.
// - Today is the JSON's `asOf`, and these functions MUST NOT read the browser's clock, so that a
//   time zone difference does not change what a page says.
// - This file MUST stay usable from both the client and the server, so it MUST NOT import anything
//   from `src/lib/server/`, and it MUST NOT import `airports.ts`.
import { isRealDate } from './calendar-date.ts';
import type { EstimateLine } from './estimate.ts';
import {
	bookingsFor,
	chanceOver,
	gapToSafeTenths,
	marginShare,
	measuredOver,
	paceProjection,
	paceState,
	safePqpTenths,
	sharePercent,
	type PaceEstimate,
	type PaceProjection,
	type PaceRange,
	type PaceState,
	type PaceTier,
	type PaceTierBar,
	type PaceToBook,
	type PaceWhatIf,
	type YearPace
} from './pace.ts';
import { PQP_TENTHS_PER_PQP } from './pqp-activity-rules.ts';
import { TIERS, type TierId } from './qualification-years.ts';
import { TRIP_CABINS, type TypicalTrip } from './trips.ts';
import type { CabinCostRow, FlightCostRow, YearFlightCosts } from './year-costs.ts';
import type {
	ActivityTotals,
	CountMargin,
	CountedTotals,
	FlightTotals,
	PqpMargin,
	TierPath,
	TierStanding,
	YearReport
} from './year-standing.ts';

type Json = Record<string, unknown>;

function fail(where: string, wanted: string): never {
	throw new TypeError(`The years answer has no ${wanted} at ${where}.`);
}

function record(value: unknown, where: string): Json {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) fail(where, 'object');
	return value as Json;
}

function list(value: unknown, where: string): unknown[] {
	if (!Array.isArray(value)) fail(where, 'list');
	return value;
}

function text(value: unknown, where: string): string {
	if (typeof value !== 'string') fail(where, 'string');
	return value;
}

function flag(value: unknown, where: string): boolean {
	if (typeof value !== 'boolean') fail(where, 'true or false');
	return value;
}

/** A whole number, as a count, a year or a share in percents is. */
function whole(value: unknown, where: string): number {
	if (typeof value !== 'number' || !Number.isInteger(value)) fail(where, 'whole number');
	return value;
}

function nullable<T>(value: unknown, read: (value: unknown) => T): T | null {
	return value === null ? null : read(value);
}

/** PQP as the API gives it, a number of PQP with at most one decimal place, as exact tenths. */
function tenths(value: unknown, where: string): number {
	if (typeof value !== 'number' || !Number.isFinite(value)) fail(where, 'number of PQP');
	return Math.round(value * 10);
}

/**
 * A burndown rate as the API gives it, 0 or more with at most two decimal places, as exact
 * hundredths. The hundredths divided by 100 MUST give back exactly the same number, so a rate with a
 * third decimal place is refused and not rounded.
 */
function hundredths(value: unknown, where: string): number {
	const wanted = 'rate of 0 or more with at most two decimal places';
	if (typeof value !== 'number' || !(value >= 0)) fail(where, wanted);
	const rate = Math.round(value * 100);
	if (!Number.isSafeInteger(rate) || rate / 100 !== value) fail(where, wanted);
	return rate;
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], where: string): T {
	if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) {
		fail(where, `one of ${allowed.join(', ')}`);
	}
	return value as T;
}

const TIER_IDS: readonly TierId[] = TIERS.map((tier) => tier.id);
const PATHS = ['pqp', 'combined'] as const satisfies readonly TierPath[];
const STATES = ['met', 'pqpReached', 'noPqp', 'projected'] as const satisfies readonly PaceState[];

// Each list MUST name every member of its union, so that a member added to `pace.ts` or
// `year-standing.ts` fails `npm run check` here and not a page at run time. `satisfies` stops a
// list from naming a value that is not a member, and these constants stop one from missing a member:
// each is `true` only when no member of the union is left out of the list.
const PATHS_COVER_ALL: [Exclude<TierPath, (typeof PATHS)[number]>] extends [never] ? true : never =
	true;
const STATES_COVER_ALL: [Exclude<PaceState, (typeof STATES)[number]>] extends [never]
	? true
	: never = true;
void [PATHS_COVER_ALL, STATES_COVER_ALL];

function pqpMargin(value: unknown, where: string): PqpMargin {
	const margin = record(value, where);
	return {
		requiredTenths: tenths(margin.required, `${where}.required`),
		differenceTenths: tenths(margin.difference, `${where}.difference`),
		met: flag(margin.met, `${where}.met`)
	};
}

function countMargin(value: unknown, where: string): CountMargin {
	const margin = record(value, where);
	return {
		required: whole(margin.required, `${where}.required`),
		difference: whole(margin.difference, `${where}.difference`),
		met: flag(margin.met, `${where}.met`)
	};
}

function tierStanding(value: unknown, where: string): TierStanding {
	const tier = record(value, where);
	return {
		tier: oneOf(tier.tier, TIER_IDS, `${where}.tier`),
		name: text(tier.name, `${where}.name`),
		met: flag(tier.met, `${where}.met`),
		path: nullable(tier.path, (path) => oneOf(path, PATHS, `${where}.path`)),
		pqp: pqpMargin(tier.pqp, `${where}.pqp`),
		combined: nullable(tier.combined, (combined) => {
			const both = record(combined, `${where}.combined`);
			return {
				pqp: pqpMargin(both.pqp, `${where}.combined.pqp`),
				pqf: countMargin(both.pqf, `${where}.combined.pqf`)
			};
		}),
		unitedFlights: countMargin(tier.unitedFlights, `${where}.unitedFlights`)
	};
}

function flightTotals(value: unknown, where: string): FlightTotals {
	const totals = record(value, where);
	return {
		pqpTenths: tenths(totals.pqp, `${where}.pqp`),
		pqf: whole(totals.pqf, `${where}.pqf`),
		flights: whole(totals.flights, `${where}.flights`),
		unitedFlights: whole(totals.unitedFlights, `${where}.unitedFlights`)
	};
}

function activityTotals(value: unknown, where: string): ActivityTotals {
	const totals = record(value, where);
	return {
		pqpTenths: tenths(totals.pqp, `${where}.pqp`),
		pqf: whole(totals.pqf, `${where}.pqf`),
		rows: whole(totals.rows, `${where}.rows`)
	};
}

function countedTotals(value: unknown, where: string): CountedTotals {
	const totals = record(value, where);
	return {
		pqpTenths: tenths(totals.pqp, `${where}.pqp`),
		pqf: whole(totals.pqf, `${where}.pqf`),
		unitedFlights: whole(totals.unitedFlights, `${where}.unitedFlights`)
	};
}

/** Throws unless a value that was read is the one that the rest of the pace makes it. */
function agree<T>(read: T, expected: T, where: string, wanted: string): T {
	if (read !== expected) fail(where, wanted);
	return read;
}

/**
 * The months remaining of a projected line as the API gives them, above 0 and up to 12 with at most
 * one decimal place, as exact tenths of a month.
 */
function monthsTenths(value: unknown, where: string): number {
	const wanted = 'number of months above 0 and up to 12 with at most one decimal place';
	if (typeof value !== 'number' || !(value > 0 && value <= 12)) fail(where, wanted);
	const months = Math.round(value * 10);
	if (months / 10 !== value) fail(where, wanted);
	return months;
}

function estimateLine(value: unknown, where: string): EstimateLine {
	const line = record(value, where);
	const pqpTenths = tenths(line.pqp, `${where}.pqp`);
	if (pqpTenths <= 0 || pqpTenths % PQP_TENTHS_PER_PQP !== 0) {
		fail(`${where}.pqp`, 'whole PQP above zero');
	}
	return { pqpTenths, monthsTenths: monthsTenths(line.months, `${where}.months`) };
}

/** The estimate, whose current total MUST be `totalTenths`, the year's headline PQP. */
function paceEstimate(value: unknown, totalTenths: number, where: string): PaceEstimate {
	const estimate = record(value, where);
	const currentTenths = agree(
		tenths(estimate.current, `${where}.current`),
		totalTenths,
		`${where}.current`,
		'total equal to the year’s PQP'
	);
	const flights = nullable(estimate.flights, (line) => estimateLine(line, `${where}.flights`));
	const activity = nullable(estimate.activity, (line) => estimateLine(line, `${where}.activity`));
	const yearEndTenths = agree(
		tenths(estimate.yearEnd, `${where}.yearEnd`),
		currentTenths + (flights?.pqpTenths ?? 0) + (activity?.pqpTenths ?? 0),
		`${where}.yearEnd`,
		'sum of the estimate’s parts'
	);
	return { currentTenths, flights, activity, yearEndTenths };
}

/** A projected tier's projection, which MUST be the estimate over its PQP-only threshold. */
function projectionOf(
	value: unknown,
	yearEndTenths: number,
	thresholdTenths: number,
	where: string
): PaceProjection {
	const read = record(value, where);
	const expected = paceProjection(yearEndTenths, thresholdTenths);
	return {
		rateHundredths: agree(
			nullable(read.rate, (rate) => hundredths(rate, `${where}.rate`)),
			expected.rateHundredths,
			`${where}.rate`,
			'rate equal to the estimate over the threshold'
		),
		onPace: agree(
			flag(read.onPace, `${where}.onPace`),
			expected.onPace,
			`${where}.onPace`,
			'verdict that follows from the rate'
		)
	};
}

/** A tier's bar over `thresholdTenths`, the threshold that the tier is measured over. */
function barOf(
	value: unknown,
	estimate: PaceEstimate,
	thresholdTenths: number,
	where: string
): PaceTierBar {
	const bar = record(value, where);
	const projects = estimate.flights !== null || estimate.activity !== null;
	return {
		thresholdTenths: agree(
			tenths(bar.threshold, `${where}.threshold`),
			thresholdTenths,
			`${where}.threshold`,
			'threshold that the tier is measured over'
		),
		safeTenths: agree(
			tenths(bar.safe, `${where}.safe`),
			safePqpTenths(thresholdTenths),
			`${where}.safe`,
			'Safe PQP of the threshold'
		),
		flownOrBookedPercent: agree(
			whole(bar.flownOrBookedPercent, `${where}.flownOrBookedPercent`),
			sharePercent(estimate.currentTenths, thresholdTenths),
			`${where}.flownOrBookedPercent`,
			'share equal to the current total over the threshold'
		),
		projectedPercent: agree(
			nullable(bar.projectedPercent, (share) => whole(share, `${where}.projectedPercent`)),
			projects ? sharePercent(estimate.yearEndTenths, thresholdTenths) : null,
			`${where}.projectedPercent`,
			projects ? 'share equal to the estimate over the threshold' : 'null with nothing to project'
		)
	};
}

/** The date a tier is met from: a real date for a met tier, and null for any other state. */
function metDate(value: unknown, state: PaceState, where: string): string | null {
	if (state !== 'met') {
		if (value !== null) fail(where, 'null for a tier that is not met');
		return null;
	}
	if (typeof value !== 'string' || !isRealDate(value)) fail(where, 'date of a met tier');
	return value;
}

/** A tier's margin: `share`, the one it is taken from, less 100, or null where there is none. */
function marginPercent(value: unknown, share: number | null, where: string): number | null {
	if (share === null) {
		if (value !== null) fail(where, 'null for a tier with no margin');
		return null;
	}
	return agree(
		whole(value, where),
		share - 100,
		where,
		'margin equal to the tier’s share less 100'
	);
}

/** A cabin's typical PQP, as far as it can be checked. */
function typicalTrip(value: unknown, where: string): TypicalTrip {
	const entry = record(value, where);
	const typicalPqp = whole(entry.typicalPqp, `${where}.typicalPqp`);
	if (typicalPqp <= 0) fail(`${where}.typicalPqp`, 'whole PQP above zero');
	return { cabin: oneOf(entry.cabin, TRIP_CABINS, `${where}.cabin`), typicalPqp };
}

/**
 * What is still to book for a tier whose gap to Safe is `gapTenths`, which is null for a tier with
 * nothing to book. The PQP and the trips MUST be the ones that the gap makes.
 */
function toBookOf(value: unknown, gapTenths: number | null, where: string): PaceToBook | null {
	if (gapTenths === null) {
		if (value !== null) fail(where, 'null for a tier with nothing to book');
		return null;
	}
	return nullable(value, (each) => {
		const read = record(each, where);
		const cabins = list(read.cabins, `${where}.cabins`);
		const typical = cabins.map((cabin, index) => typicalTrip(cabin, `${where}.cabins[${index}]`));
		const ranks = typical.map(({ cabin }) => TRIP_CABINS.indexOf(cabin));
		if (ranks.some((rank, index) => index > 0 && rank <= ranks[index - 1])) {
			fail(`${where}.cabins`, 'list of cabins in order, each once');
		}
		const expected = bookingsFor(gapTenths, typical);
		if (expected === null) fail(`${where}.cabins`, 'cabin');
		agree(
			tenths(read.pqp, `${where}.pqp`),
			expected.pqpTenths,
			`${where}.pqp`,
			'PQP equal to the gap to Safe, rounded up'
		);
		for (const [index, { trips }] of expected.cabins.entries()) {
			const at = `${where}.cabins[${index}].trips`;
			agree(record(cabins[index], at).trips, trips, at, 'number of trips that makes up the gap');
		}
		return {
			...expected,
			cabins: expected.cabins.map((each, index) => {
				const at = `${where}.cabins[${index}]`;
				return { ...each, cost: tripCost(record(cabins[index], at).cost, `${at}.cost`) };
			})
		};
	});
}

/** What a cabin's trips cost: null, or whole dollars rounded up to the next $10, above zero. */
function tripCost(value: unknown, where: string): number | null {
	return nullable(value, (each) => {
		const cost = whole(each, where);
		if (cost <= 0 || cost % 10 !== 0) fail(where, 'cost in whole $10 above zero');
		return cost;
	});
}

/**
 * Throws unless every tier that books trips in a cabin gives them costs that one price per trip makes:
 * all null, or each the trips times that price rounded up to the next $10. With `a` trips costing `x`
 * and `b` trips, `a` up to `b`, costing `y`, that is `x` up to `y`, `y` up to `x` times `b` over `a`
 * rounded up, and `a` times `y` above `b` times `x` less $10. So the same trips cost the same.
 */
function costsAgree(tiers: readonly PaceTier[], where: string): void {
	for (const cabin of TRIP_CABINS) {
		const booked = tiers
			.flatMap(({ toBook }) => toBook?.cabins.filter((each) => each.cabin === cabin) ?? [])
			.toSorted((a, b) => a.trips - b.trips);
		if (booked.length === 0) continue;
		if (booked.some(({ cost }) => cost === null) && booked.some(({ cost }) => cost !== null)) {
			fail(where, `cost of ${cabin} trips in every tier or in none`);
		}
		for (const [index, { trips: a, cost: x }] of booked.entries()) {
			for (const { trips: b, cost: y } of booked.slice(index + 1)) {
				if (x === null || y === null) continue;
				if (y < x || y > Math.ceil(b / a) * x || a * y <= b * (x - 10)) {
					fail(where, `costs of ${cabin} trips that one price per trip makes`);
				}
			}
		}
	}
}

/** The PQP of a whole 100 PQP, in tenths, which each end of the likely range is a multiple of. */
const RANGE_STEP_TENTHS = 100 * PQP_TENTHS_PER_PQP;

/** The likely range: two whole 100s of PQP, the low end not above the high one. */
function rangeOf(value: unknown, where: string): PaceRange {
	const range = record(value, where);
	const end = (key: 'low' | 'high') => {
		const at = `${where}.${key}`;
		const read = tenths(range[key], at);
		if (read % RANGE_STEP_TENTHS !== 0) fail(at, 'whole 100 PQP');
		return read;
	};
	const lowTenths = end('low');
	const highTenths = end('high');
	if (highTenths < lowTenths) fail(`${where}.high`, 'high end at or above the low end');
	return { lowTenths, highTenths };
}

/** A share of the runs, a whole percent from 0 to 100. */
function percentOfRuns(value: unknown, where: string): number {
	const read = whole(value, where);
	if (read < 0 || read > 100) fail(where, 'whole percent from 0 to 100');
	return read;
}

/**
 * A tier's chance, which MUST be null where the year is not `simulated` or `chanceOver` gives the tier
 * no threshold, and a share of the runs otherwise.
 */
function chanceOf(
	value: unknown,
	standing: TierStanding,
	simulated: boolean,
	where: string
): number | null {
	if (!simulated || chanceOver(standing) === null) {
		if (value !== null) fail(where, 'null for a tier with no chance');
		return null;
	}
	return percentOfRuns(value, where);
}

/**
 * The what-ifs of a pace whose tiers are `tiers`, which MUST be null where the year is not `simulated`.
 * Each cabin's chance of a tier MUST be null where the tier's own is, and otherwise no lower than it,
 * because one more trip adds PQP to every run.
 */
function whatIfsOf(
	value: unknown,
	tiers: readonly PaceTier[],
	simulated: boolean,
	where: string
): PaceWhatIf[] | null {
	if (!simulated) {
		if (value !== null) fail(where, 'null for a year with no chance');
		return null;
	}
	const whatIfs = list(value, where).map((each, index): PaceWhatIf => {
		const at = `${where}[${index}]`;
		const whatIf = record(each, at);
		const read = list(whatIf.tiers, `${at}.tiers`);
		if (read.length !== tiers.length) {
			fail(`${at}.tiers`, 'entry for each tier of the pace, in order');
		}
		return {
			cabin: oneOf(whatIf.cabin, TRIP_CABINS, `${at}.cabin`),
			tiers: tiers.map((tier, place) => {
				const there = `${at}.tiers[${place}]`;
				const entry = record(read[place], there);
				agree(
					oneOf(entry.tier, TIER_IDS, `${there}.tier`),
					tier.tier,
					`${there}.tier`,
					'tier of the pace, in order'
				);
				if (tier.chancePercent === null) {
					if (entry.chancePercent !== null) {
						fail(`${there}.chancePercent`, 'null for a tier with no chance');
					}
					return { tier: tier.tier, chancePercent: null };
				}
				const chance = percentOfRuns(entry.chancePercent, `${there}.chancePercent`);
				if (chance < tier.chancePercent) {
					fail(`${there}.chancePercent`, 'chance no lower than the tier’s own');
				}
				return { tier: tier.tier, chancePercent: chance };
			})
		};
	});
	const ranks = whatIfs.map(({ cabin }) => TRIP_CABINS.indexOf(cabin));
	if (ranks.some((rank, index) => index > 0 && rank <= ranks[index - 1])) {
		fail(where, 'list of cabins in order, each once');
	}
	return whatIfs;
}

function paceTier(
	value: unknown,
	standings: readonly TierStanding[],
	estimate: PaceEstimate,
	simulated: boolean,
	where: string
): PaceTier {
	const tier = record(value, where);
	const id = oneOf(tier.tier, TIER_IDS, `${where}.tier`);
	const standing = standings.find((each) => each.tier === id);
	if (standing === undefined) fail(`${where}.tier`, 'tier of the year’s tiers');
	const state = agree(
		oneOf(tier.state, STATES, `${where}.state`),
		paceState(standing, estimate.yearEndTenths),
		`${where}.state`,
		'state that follows from the standing and the estimate'
	);
	const projection = nullable(tier.projection, (each) =>
		projectionOf(each, estimate.yearEndTenths, standing.pqp.requiredTenths, `${where}.projection`)
	);
	if ((projection !== null) !== (state === 'projected')) {
		fail(`${where}.projection`, 'projection for a projected tier alone');
	}
	const thresholdTenths = measuredOver(state, standing);
	const bar = nullable(tier.bar, (each) => {
		if (thresholdTenths === null)
			fail(`${where}.bar`, 'null for a tier with no threshold above zero');
		return barOf(each, estimate, thresholdTenths, `${where}.bar`);
	});
	if (bar === null && thresholdTenths !== null) {
		fail(`${where}.bar`, 'bar over a threshold above zero');
	}
	const gapTenths = gapToSafeTenths({ state, bar }, estimate);
	return {
		tier: id,
		name: text(tier.name, `${where}.name`),
		state,
		metDate: metDate(tier.metDate, state, `${where}.metDate`),
		marginPercent: marginPercent(
			tier.marginPercent,
			marginShare(state, projection, bar),
			`${where}.marginPercent`
		),
		projection,
		bar,
		toBook: toBookOf(tier.toBook, gapTenths, `${where}.toBook`),
		chancePercent: chanceOf(tier.chancePercent, standing, simulated, `${where}.chancePercent`)
	};
}

/** A year's pace, which MUST agree with the rest of the year: its headline PQP and standings. */
function yearPace(
	value: unknown,
	totalTenths: number,
	standings: readonly TierStanding[],
	where: string
): YearPace {
	const pace = record(value, where);
	const estimate = paceEstimate(pace.estimate, totalTenths, `${where}.estimate`);
	const range = nullable(pace.range, (each) => rangeOf(each, `${where}.range`));
	// A year has chances and what-ifs only with a simulation, which the range shows, and something to
	// project.
	const simulated = range !== null && (estimate.flights !== null || estimate.activity !== null);
	const tiers = list(pace.tiers, `${where}.tiers`).map((tier, index) =>
		paceTier(tier, standings, estimate, simulated, `${where}.tiers[${index}]`)
	);
	const paced = new Set(tiers.map(({ tier }) => tier));
	if (tiers.length !== standings.length || paced.size !== standings.length) {
		fail(`${where}.tiers`, 'entry for each of the year’s tiers, once');
	}
	// The typical trips as each tier with something to book gives them, which are the same for all.
	const typical = tiers
		.filter((tier) => gapToSafeTenths(tier, estimate) !== null)
		.map(({ toBook }) => toBook && toBook.cabins.map((each) => [each.cabin, each.typicalPqp]));
	if (new Set(typical.map((each) => JSON.stringify(each))).size > 1) {
		fail(`${where}.tiers`, 'typical trips that are the same for every tier');
	}
	costsAgree(tiers, `${where}.tiers`);
	const whatIfs = whatIfsOf(pace.whatIfs, tiers, simulated, `${where}.whatIfs`);
	// The what-ifs are one for each cabin of the typical trips, which a tier with something to book
	// shows, or none where such a tier has no past trip to list.
	if (whatIfs !== null && typical.length > 0) {
		const cabins = (typical[0] ?? []).map(([cabin]) => cabin);
		if (JSON.stringify(whatIfs.map(({ cabin }) => cabin)) !== JSON.stringify(cabins)) {
			fail(`${where}.whatIfs`, 'cabin for each cabin of the typical trips');
		}
	}
	return { estimate, tiers, range, whatIfs };
}

/** A figure of a row of the flight costs: null, or a whole number of at least `least`. */
function costFigure(value: unknown, least: number, where: string): number | null {
	return nullable(value, (each) => {
		const figure = whole(each, where);
		if (figure < least) fail(where, `whole number of ${least} or more, or null`);
		return figure;
	});
}

/** A count of flights, a whole number of zero or more. */
function flightCount(value: unknown, where: string): number {
	const count = whole(value, where);
	if (count < 0) fail(where, 'count of zero or more');
	return count;
}

/**
 * A row of a year's flight costs, whose figures MUST be null exactly where nothing is behind them: PQP
 * per dollar with no real price, PQP per flight with no flight, and dollars per mile with no price,
 * which MAY be null with prices too, for flights whose miles are not known.
 */
function costRow(value: unknown, where: string): FlightCostRow {
	const row = record(value, where);
	const flights = flightCount(row.flights, `${where}.flights`);
	const priced = flightCount(row.priced, `${where}.priced`);
	const estimated = flightCount(row.estimated, `${where}.estimated`);
	if (priced + estimated > flights)
		fail(`${where}.flights`, 'count of at least those with a price');
	const pqpPerDollarHundredths = costFigure(
		row.pqpPerDollarHundredths,
		0,
		`${where}.pqpPerDollarHundredths`
	);
	if ((pqpPerDollarHundredths === null) !== (priced === 0)) {
		fail(
			`${where}.pqpPerDollarHundredths`,
			'PQP per dollar exactly where a flight has a real price'
		);
	}
	// A price and miles above zero cost at least a cent a mile, rounded up.
	const centsPerMile = costFigure(row.centsPerMile, 1, `${where}.centsPerMile`);
	if (centsPerMile !== null && priced + estimated === 0) {
		fail(`${where}.centsPerMile`, 'null for flights with no price');
	}
	const pqpPerFlight = costFigure(row.pqpPerFlight, 0, `${where}.pqpPerFlight`);
	if ((pqpPerFlight === null) !== (flights === 0)) {
		fail(`${where}.pqpPerFlight`, 'PQP per flight exactly where there is a flight');
	}
	return { pqpPerDollarHundredths, centsPerMile, pqpPerFlight, flights, priced, estimated };
}

/**
 * A year's flight costs, which MUST cover the year's flights, `flights`: as many of them, at the PQP
 * per flight that their PQP makes, rounded down. Each cabin is listed only with a price, real or
 * estimated, in the order of `TRIP_CABINS`, at most once and never economy, and the cabins together
 * cover no more flights than the year has.
 */
function flightCostsOf(value: unknown, flights: FlightTotals, where: string): YearFlightCosts {
	const costs = record(value, where);
	const all = costRow(costs.all, `${where}.all`);
	agree(all.flights, flights.flights, `${where}.all.flights`, 'count of the year’s flights');
	agree(
		all.pqpPerFlight,
		flights.flights === 0
			? null
			: Math.floor(flights.pqpTenths / (PQP_TENTHS_PER_PQP * flights.flights)),
		`${where}.all.pqpPerFlight`,
		'PQP per flight of the year’s flights, rounded down'
	);
	const cabins = list(costs.cabins, `${where}.cabins`).map((each, index): CabinCostRow => {
		const at = `${where}.cabins[${index}]`;
		const row = costRow(each, at);
		if (row.priced + row.estimated === 0) fail(at, 'cabin with a price');
		return { cabin: oneOf(record(each, at).cabin, TRIP_CABINS, `${at}.cabin`), ...row };
	});
	const ranks = cabins.map(({ cabin }) => TRIP_CABINS.indexOf(cabin));
	if (ranks.some((rank, index) => index > 0 && rank <= ranks[index - 1])) {
		fail(`${where}.cabins`, 'list of cabins in order, each once');
	}
	for (const key of ['flights', 'priced', 'estimated'] as const) {
		const sum = cabins.reduce((total, row) => total + row[key], 0);
		if (sum > all[key]) fail(`${where}.cabins`, `cabins of no more ${key} than all flights`);
	}
	return { all, cabins };
}

/**
 * One year of the years API's JSON as the `YearReport` the display code takes, with every PQP as
 * exact tenths. It throws a `TypeError` when the JSON is not a year of the API.
 */
export function yearReportFromJson(value: unknown, where = 'the year'): YearReport {
	const year = record(value, where);
	const totals = record(year.totals, `${where}.totals`);
	const all = countedTotals(totals.all, `${where}.totals.all`);
	const flights = flightTotals(totals.flights, `${where}.totals.flights`);
	const tiers = list(year.tiers, `${where}.tiers`).map((tier, index) =>
		tierStanding(tier, `${where}.tiers[${index}]`)
	);
	return {
		year: whole(year.activityYear, `${where}.activityYear`),
		asOf: text(year.asOf, `${where}.asOf`),
		thresholds: nullable(year.thresholds, (thresholds) => {
			const entry = record(thresholds, `${where}.thresholds`);
			return {
				statusYear: whole(entry.statusYear, `${where}.thresholds.statusYear`),
				source: text(entry.source, `${where}.thresholds.source`),
				checked: text(entry.checked, `${where}.thresholds.checked`)
			};
		}),
		totals: {
			flown: flightTotals(totals.flown, `${where}.totals.flown`),
			booked: flightTotals(totals.booked, `${where}.totals.booked`),
			flights,
			activity: activityTotals(totals.activity, `${where}.totals.activity`),
			flownAndActivity: countedTotals(totals.flownAndActivity, `${where}.totals.flownAndActivity`),
			all
		},
		tiers,
		flownTiers: list(year.flownTiers, `${where}.flownTiers`).map((tier, index) =>
			tierStanding(tier, `${where}.flownTiers[${index}]`)
		),
		pace: nullable(year.pace, (pace) => yearPace(pace, all.pqpTenths, tiers, `${where}.pace`)),
		flightCosts: flightCostsOf(year.flightCosts, flights, `${where}.flightCosts`)
	};
}

/**
 * The years API's list, `GET .../years`, as the reports it holds in the order it gives them, newest
 * year first. It is the `parse` of a `readJson` of `yearsPath()`.
 */
export function parseYearReports(body: unknown): YearReport[] {
	return list(body, 'the list').map((year, index) => yearReportFromJson(year, `years[${index}]`));
}
