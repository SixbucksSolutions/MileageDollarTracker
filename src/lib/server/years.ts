// Each qualification year's report, read from the database: the years API and the years page of card
// #57 use it.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - This module reads the flights and the PQP activity it needs with queries of its own, and
//   MUST NOT write. The sums and standings are `yearReport` and `yearReports` in
//   `src/lib/year-standing.ts`, which are pure, and the thresholds are `QUALIFICATION_YEARS`.
// - Every query MUST use bound parameters, and a value MUST NOT be interpolated into SQL.
// - Today is the date in UTC, `todayUtc()`, which is the Worker's own clock with no configuration.
//   A flight's date is United's, local to its departure airport, and no single time zone matches
//   every airport, so a configured zone would be no more right for every flight. The cost: on a US
//   evening, UTC's date is already tomorrow, so a flight dated tomorrow counts as flown a few hours
//   early. That moves it only between the flown and booked totals and the flown standing, never
//   the headline, which counts both. The pace keeps this UTC date too (Terry, 2026-12-10), and no
//   zone is configured here. A caller, such as a test, MAY pass its own today, and every function
//   here takes one.
// - The pace is dated by the latest departure date of a flight in the year, flown or booked. The
//   flight query reads every flight of the year with its departure date, and `yearReport` takes the
//   latest of them, so no other query is needed for it.
// - `yearReportJson` is the API's JSON of a year, the contract of API version `2026-12-11`, which
//   `2026-12-12` and `2026-12-14` keep unchanged: a field MUST NOT be renamed, removed or given
//   another type under the served date. PQP is a JSON number of PQP with at most one decimal place,
//   converted from the exact tenths by `pqpFromTenths`, as the PQP activity resource shows it, so
//   that the API speaks of PQP one way throughout. A caller that adds PQP SHOULD add the tenths of
//   `yearReport`, as the years page of card #57 does, and not these numbers. The `pace` field was
//   added under the same date, because a new field breaks no caller (Terry, 2026-12-10), and so
//   were its tiers' `metDate` and `marginPercent` (card #141).
import { pqpFromTenths } from '#lib/pqp-activity-rules.ts';
import { QUALIFICATION_YEARS, type QualificationYear } from '#lib/qualification-years.ts';
import {
	yearReport,
	yearReports,
	type CountMargin,
	type CountedTotals,
	type FlightTotals,
	type PqpMargin,
	type StandingActivity,
	type StandingFlight,
	type TierStanding,
	type YearReport
} from '#lib/year-standing.ts';
import type { PaceTier, YearPace } from '#lib/pace.ts';

/** Today's date in UTC, `YYYY-MM-DD`, from `now`, which is the clock unless a test gives one. */
export function todayUtc(now: Date = new Date()): string {
	return now.toISOString().slice(0, 10);
}

/** What the functions here take beyond the database, each with its default. */
export interface YearsOptions {
	/** The day flown and booked flights are told apart on; `todayUtc()` by default. */
	today?: string;
	/** The thresholds; `QUALIFICATION_YEARS` by default. */
	years?: readonly QualificationYear[];
}

type FlightRow = { departure_date: string; pqp: number; pqf: number };
type ActivityRow = { activity_date: string; pqp_tenths: number; pqf: number };

const flightQuery = 'SELECT departure_date, pqp, pqf FROM flights';
const activityQuery = 'SELECT activity_date, pqp_tenths, pqf FROM pqp_activity';

function toFlight(row: FlightRow): StandingFlight {
	return { departureDate: row.departure_date, pqp: row.pqp, pqf: row.pqf === 1 };
}

function toActivity(row: ActivityRow): StandingActivity {
	return { date: row.activity_date, pqpTenths: row.pqp_tenths, pqf: row.pqf };
}

/** Runs the two reads in one D1 batch, so that both see the same database. */
async function readRows(
	db: D1Database,
	flights: D1PreparedStatement,
	activity: D1PreparedStatement
): Promise<{ flights: StandingFlight[]; activity: StandingActivity[] }> {
	const [flightRows, activityRows] = await db.batch<FlightRow | ActivityRow>([flights, activity]);
	return {
		flights: (flightRows.results as FlightRow[]).map(toFlight),
		activity: (activityRows.results as ActivityRow[]).map(toActivity)
	};
}

/**
 * The report of every year that has a flight, an activity row or an entry in the thresholds,
 * newest year first. Throws when the database fails.
 */
export async function listYearReports(
	db: D1Database,
	options: YearsOptions = {}
): Promise<YearReport[]> {
	const rows = await readRows(db, db.prepare(flightQuery).bind(), db.prepare(activityQuery).bind());
	return yearReports(
		rows.flights,
		rows.activity,
		options.years ?? QUALIFICATION_YEARS,
		options.today ?? todayUtc()
	).reverse();
}

/**
 * One year's report, or null when the year has no flight, no activity row and no entry in the
 * thresholds. Throws when the database fails.
 */
export async function getYearReport(
	db: D1Database,
	year: number,
	options: YearsOptions = {}
): Promise<YearReport | null> {
	// The dates are `YYYY-MM-DD`, so a year's rows are those from its first day to its last, both
	// within the year. The bounds MUST stay within the year, because the next year's first day,
	// `10000-01-01` after 9999, would sort before every date of 9999 as text.
	const yyyy = String(year).padStart(4, '0');
	const from = `${yyyy}-01-01`;
	const to = `${yyyy}-12-31`;
	const rows = await readRows(
		db,
		db.prepare(`${flightQuery} WHERE departure_date BETWEEN ? AND ?`).bind(from, to),
		db.prepare(`${activityQuery} WHERE activity_date BETWEEN ? AND ?`).bind(from, to)
	);
	const entry =
		(options.years ?? QUALIFICATION_YEARS).find((each) => each.activityYear === year) ?? null;
	if (rows.flights.length === 0 && rows.activity.length === 0 && entry === null) return null;
	return yearReport(year, rows.flights, rows.activity, entry, options.today ?? todayUtc());
}

function pqpMarginJson(margin: PqpMargin) {
	return {
		required: pqpFromTenths(margin.requiredTenths),
		difference: pqpFromTenths(margin.differenceTenths),
		met: margin.met
	};
}

function countMarginJson(margin: CountMargin) {
	return { required: margin.required, difference: margin.difference, met: margin.met };
}

function tierJson(tier: TierStanding) {
	return {
		tier: tier.tier,
		name: tier.name,
		met: tier.met,
		path: tier.path,
		pqp: pqpMarginJson(tier.pqp),
		combined: tier.combined && {
			pqp: pqpMarginJson(tier.combined.pqp),
			pqf: countMarginJson(tier.combined.pqf)
		},
		unitedFlights: countMarginJson(tier.unitedFlights)
	};
}

function flightTotalsJson(totals: FlightTotals) {
	return {
		pqp: pqpFromTenths(totals.pqpTenths),
		pqf: totals.pqf,
		flights: totals.flights,
		unitedFlights: totals.unitedFlights
	};
}

function countedJson(totals: CountedTotals) {
	return {
		pqp: pqpFromTenths(totals.pqpTenths),
		pqf: totals.pqf,
		unitedFlights: totals.unitedFlights
	};
}

function paceTierJson(tier: PaceTier) {
	const { projection } = tier;
	return {
		tier: tier.tier,
		name: tier.name,
		state: tier.state,
		path: tier.path,
		metDate: tier.metDate,
		marginPercent: tier.marginPercent,
		pqp: pqpFromTenths(tier.pqpTenths),
		threshold: pqpFromTenths(tier.thresholdTenths),
		unitedFlights: {
			count: tier.unitedFlights.count,
			required: tier.unitedFlights.required,
			needed: tier.unitedFlights.needed
		},
		projection: projection && {
			rate: projection.rateHundredths / 100,
			percentOfThreshold: projection.percentOfThreshold,
			yearEnd: pqpFromTenths(projection.yearEndTenths),
			onPace: projection.onPace,
			reachDate: projection.reachDate,
			reachMonth: projection.reachMonth,
			shortfall:
				projection.shortfallTenths === null ? null : pqpFromTenths(projection.shortfallTenths)
		}
	};
}

function paceJson(pace: YearPace) {
	return {
		date: pace.date,
		basis: pace.basis,
		dayOfYear: pace.dayOfYear,
		daysInYear: pace.daysInYear,
		percentOfYear: pace.percentOfYear,
		tiers: pace.tiers.map(paceTierJson)
	};
}

/**
 * The JSON of one year. The fields are listed here by name, so that a field added to `YearReport`
 * does not reach the API unseen.
 *
 * - `activityYear` is the calendar year the flights and activity fall in, and `asOf` the day,
 *   `YYYY-MM-DD` in UTC, that flown and booked flights were told apart on.
 * - `thresholds` is `{ statusYear, source, checked }` from the year's entry, or null when the
 *   thresholds file has none; then `tiers` and `flownTiers` are empty.
 * - `totals` has `flown` and `booked` flights apart and `flights`, their sum, each
 *   `{ pqp, pqf, flights, unitedFlights }`; `activity`, `{ pqp, pqf, rows }`; and the two sums the
 *   standings compare, `all` and `flownAndActivity`, each `{ pqp, pqf, unitedFlights }`.
 * - `tiers` is the headline standing in each tier, flown and booked flights together, and
 *   `flownTiers` the standing on flown flights and activity alone. Each is
 *   `{ tier, name, met, path, pqp, combined, unitedFlights }`, where each margin is
 *   `{ required, difference, met }` and `difference` is the total less the threshold.
 * - `pace` is the year's pace, as `src/lib/pace.ts` says, or null where that file says it is null:
 *   `{ date, basis, dayOfYear, daysInYear, percentOfYear, tiers }`, where `basis` is `today` or
 *   `latestFlight` and each tier is `{ tier, name, state, path, metDate, marginPercent, pqp,
 *   threshold, unitedFlights, projection }`. `state` is `met`, `pqpReached`, `noPqp` or `projected`,
 *   `unitedFlights` is `{ count, required, needed }`, and `projection` is null unless `state` is
 *   `projected`, when it is `{ rate, percentOfThreshold, yearEnd, onPace, reachDate, reachMonth,
 *   shortfall }`. `rate` is the burndown rate, a JSON number with at most two decimal places,
 *   converted from exact hundredths. It was added under the same date too.
 * - `metDate` is the date, `YYYY-MM-DD`, from which a met tier is met for good, and null for any
 *   other state. `marginPercent` is a whole number, rounded down: the PQP over a threshold, less 100.
 *   For `met` and `pqpReached` that is the lowest PQP threshold above zero among the paths whose PQP,
 *   and PQF where the path has one, are reached (card #144), which can be the combined path's when
 *   `path` is `pqp`. For `projected` it is the rate in hundredths less 100. It is null for `noPqp`,
 *   and where every path reached has a threshold of zero.
 */
export function yearReportJson(report: YearReport) {
	const { totals } = report;
	return {
		activityYear: report.year,
		asOf: report.asOf,
		thresholds: report.thresholds && {
			statusYear: report.thresholds.statusYear,
			source: report.thresholds.source,
			checked: report.thresholds.checked
		},
		totals: {
			flown: flightTotalsJson(totals.flown),
			booked: flightTotalsJson(totals.booked),
			flights: flightTotalsJson(totals.flights),
			activity: {
				pqp: pqpFromTenths(totals.activity.pqpTenths),
				pqf: totals.activity.pqf,
				rows: totals.activity.rows
			},
			flownAndActivity: countedJson(totals.flownAndActivity),
			all: countedJson(totals.all)
		},
		tiers: report.tiers.map(tierJson),
		flownTiers: report.flownTiers.map(tierJson),
		pace: report.pace && paceJson(report.pace)
	};
}
