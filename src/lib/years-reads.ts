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
// - A pace tier's `metDate` MUST be a real date for a met tier and null for any other (card #141).
// - A pace tier's `marginPercent` MUST be, by its state, as `src/lib/pace.ts` gives it (card #141):
//   - For a projected tier, a whole number equal to its rate in hundredths less 100.
//   - For a tier with no PQP, null.
//   - For a met tier or one with its PQP reached, a whole number of 0 or more. It MAY be null only
//     when the tier's PQP-only `threshold` is zero, or when the combined path met the tier. That
//     path's PQP threshold, which can be zero too, is not in the pace but in the year's `tiers`, so
//     null is accepted there without a check that it is zero.
// - Any other date or margin throws, so that no page draws a badge with its date missing, or with a
//   margin missing that the pace's own threshold says it has. The margin is checked against the rate
//   and given back as it came; it is never worked out here.
// - `yearReportFromJson` and `parseYearReports` MUST check the shape and throw a `TypeError` for
//   anything that is not the API's JSON, so that the read fails with SvelteKit's error page and
//   not with a page of undefined values. They MUST NOT work out a share, a projection or a date:
//   every value is a field of the JSON, as `src/lib/pace-display.ts` requires of the pace.
// - Today is the JSON's `asOf`, and these functions MUST NOT read the browser's clock, so that a
//   time zone difference does not change what a page says.
// - This file MUST stay usable from both the client and the server, so it MUST NOT import anything
//   from `src/lib/server/`, and it MUST NOT import `airports.ts`.
import { isRealDate } from './calendar-date.ts';
import type { PaceBasis, PaceProjection, PaceState, PaceTier, YearPace } from './pace.ts';
import { TIERS, type TierId } from './qualification-years.ts';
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

/** A whole number, as a count, a year or a day of the year is. */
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
const BASES = ['today', 'latestFlight'] as const satisfies readonly PaceBasis[];
const STATES = ['met', 'pqpReached', 'noPqp', 'projected'] as const satisfies readonly PaceState[];

// Each list MUST name every member of its union, so that a member added to `pace.ts` or
// `year-standing.ts` fails `npm run check` here and not a page at run time. `satisfies` stops a
// list from naming a value that is not a member, and these constants stop one from missing a member:
// each is `true` only when no member of the union is left out of the list.
const PATHS_COVER_ALL: [Exclude<TierPath, (typeof PATHS)[number]>] extends [never] ? true : never =
	true;
const BASES_COVER_ALL: [Exclude<PaceBasis, (typeof BASES)[number]>] extends [never] ? true : never =
	true;
const STATES_COVER_ALL: [Exclude<PaceState, (typeof STATES)[number]>] extends [never]
	? true
	: never = true;
void [PATHS_COVER_ALL, BASES_COVER_ALL, STATES_COVER_ALL];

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

function paceProjection(value: unknown, where: string): PaceProjection {
	const projection = record(value, where);
	return {
		rateHundredths: hundredths(projection.rate, `${where}.rate`),
		percentOfThreshold: whole(projection.percentOfThreshold, `${where}.percentOfThreshold`),
		yearEndTenths: tenths(projection.yearEnd, `${where}.yearEnd`),
		onPace: flag(projection.onPace, `${where}.onPace`),
		reachDate: nullable(projection.reachDate, (date) => text(date, `${where}.reachDate`)),
		reachMonth: nullable(projection.reachMonth, (month) => whole(month, `${where}.reachMonth`)),
		shortfallTenths: nullable(projection.shortfall, (shortfall) =>
			tenths(shortfall, `${where}.shortfall`)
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

/**
 * A tier's margin, a whole number of percents, or null where the note at the top of this file
 * accepts it. `tier` is the rest of the tier, already read, which the margin has to agree with.
 */
function marginPercent(
	value: unknown,
	tier: Pick<PaceTier, 'state' | 'path' | 'thresholdTenths' | 'projection'>,
	where: string
): number | null {
	if (tier.state === 'noPqp') {
		if (value !== null) fail(where, 'null for a tier with no PQP');
		return null;
	}
	if (tier.state === 'projected') {
		const margin = whole(value, where);
		if (tier.projection === null || margin !== tier.projection.rateHundredths - 100) {
			fail(where, 'margin equal to the rate in hundredths less 100');
		}
		return margin;
	}
	if (value === null) {
		// The combined path's own PQP threshold is not in the pace, so its zero is not checked.
		const combined = tier.state === 'met' && tier.path === 'combined';
		if (!combined && tier.thresholdTenths !== 0) fail(where, 'margin over a threshold above zero');
		return null;
	}
	const margin = whole(value, where);
	if (margin < 0) fail(where, 'margin of 0 or more for a threshold that is reached');
	return margin;
}

function paceTier(value: unknown, where: string): PaceTier {
	const tier = record(value, where);
	const united = record(tier.unitedFlights, `${where}.unitedFlights`);
	const state = oneOf(tier.state, STATES, `${where}.state`);
	const path = nullable(tier.path, (each) => oneOf(each, PATHS, `${where}.path`));
	const thresholdTenths = tenths(tier.threshold, `${where}.threshold`);
	const projection = nullable(tier.projection, (each) =>
		paceProjection(each, `${where}.projection`)
	);
	return {
		tier: oneOf(tier.tier, TIER_IDS, `${where}.tier`),
		name: text(tier.name, `${where}.name`),
		state,
		path,
		metDate: metDate(tier.metDate, state, `${where}.metDate`),
		marginPercent: marginPercent(
			tier.marginPercent,
			{ state, path, thresholdTenths, projection },
			`${where}.marginPercent`
		),
		pqpTenths: tenths(tier.pqp, `${where}.pqp`),
		thresholdTenths,
		unitedFlights: {
			count: whole(united.count, `${where}.unitedFlights.count`),
			required: whole(united.required, `${where}.unitedFlights.required`),
			needed: whole(united.needed, `${where}.unitedFlights.needed`)
		},
		projection
	};
}

function yearPace(value: unknown, where: string): YearPace {
	const pace = record(value, where);
	return {
		date: text(pace.date, `${where}.date`),
		basis: oneOf(pace.basis, BASES, `${where}.basis`),
		dayOfYear: whole(pace.dayOfYear, `${where}.dayOfYear`),
		daysInYear: whole(pace.daysInYear, `${where}.daysInYear`),
		percentOfYear: whole(pace.percentOfYear, `${where}.percentOfYear`),
		tiers: list(pace.tiers, `${where}.tiers`).map((tier, index) =>
			paceTier(tier, `${where}.tiers[${index}]`)
		)
	};
}

/**
 * One year of the years API's JSON as the `YearReport` the display code takes, with every PQP as
 * exact tenths. It throws a `TypeError` when the JSON is not a year of the API.
 */
export function yearReportFromJson(value: unknown, where = 'the year'): YearReport {
	const year = record(value, where);
	const totals = record(year.totals, `${where}.totals`);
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
			flights: flightTotals(totals.flights, `${where}.totals.flights`),
			activity: activityTotals(totals.activity, `${where}.totals.activity`),
			flownAndActivity: countedTotals(totals.flownAndActivity, `${where}.totals.flownAndActivity`),
			all: countedTotals(totals.all, `${where}.totals.all`)
		},
		tiers: list(year.tiers, `${where}.tiers`).map((tier, index) =>
			tierStanding(tier, `${where}.tiers[${index}]`)
		),
		flownTiers: list(year.flownTiers, `${where}.flownTiers`).map((tier, index) =>
			tierStanding(tier, `${where}.flownTiers[${index}]`)
		),
		pace: nullable(year.pace, (pace) => yearPace(pace, `${where}.pace`))
	};
}

/**
 * The years API's list, `GET .../years`, as the reports it holds in the order it gives them, newest
 * year first. It is the `parse` of a `readJson` of `yearsPath()`.
 */
export function parseYearReports(body: unknown): YearReport[] {
	return list(body, 'the list').map((year, index) => yearReportFromJson(year, `years[${index}]`));
}
