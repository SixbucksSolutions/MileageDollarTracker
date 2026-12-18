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
//   Today MUST be read once for an answer, so that one that crosses midnight has one today.
// - The pace's estimate is projected from the last 12 months, whatever year they fall in (card #152).
//   So a read of one year MUST give `yearReport` those rows with every one of the year's own, booked
//   flights included, because the estimate reads each of them (card #158). Every row of every year,
//   which both reads give it below, holds them.
// - What is still to book rests on the typical trips of `src/lib/trips.ts` (card #163), which need every
//   flight of every year, with its origin, destination and cabin, and the simulation of
//   `src/lib/simulate.ts` (card #172) draws from every flight and every activity row of every year. So
//   both reads MUST read every flight and every activity row, with `flightQuery` and `activityQuery`,
//   the one query of each, so that the two cannot differ. It costs no more rows read than a query of
//   some dates would, because neither table has an index on the date and D1 counts every row that it
//   scans. An answer MUST work the typical trips out once, from all of its rows, and not once a year.
// - Each year with a pace is simulated with `simulatedReport`, from the same today, rows and typical
//   trips in both reads, so that both give the same chances, range and what-ifs. The number of runs is
//   `SIMULATION_RUNS`, which `src/lib/simulate.ts` says how it was chosen against the Worker's CPU
//   time.
// - Both reads MUST give the same report of a year, and each MUST read its rows in one batch.
// - An activity row's description is read for the estimate and the simulation alone, which tell
//   Economy Plus rows by it (card #159), and a flight's origin, destination and cabin for the trips
//   alone. Each flight also carries its price, from `flightPrices` in `src/lib/ticket-split.ts` over
//   every flight, which every ticket's split needs (card #178), for the flight costs alone.
//   `yearReportJson` MUST NOT give a description, an airport, a trip, a flight's price or a ticket,
//   and `toBook`, the chances, the range, the what-ifs and the flight costs MUST NOT give a date. The
//   one date of a row that the JSON gives is a met tier's `metDate` (card #141).
// - Each year's flight costs, and what each cabin's trips to book cost, are `costedReport` of
//   `src/lib/year-costs.ts` (card #183), from each flight's price, its PQP, its cabin and its flown
//   miles from `src/lib/flown-miles.ts`. A year's costs cover the flights that `groupByYear` gives the
//   year, flown and booked. The cost of trips to book is worked out from the totals of each cabin over
//   every flight of every year, which `flightCosts` works out once for an answer, and not once a year,
//   from the rows that both reads already read. So both reads give the same costs.
// - `yearReportJson` is the API's JSON of a year, the contract of API version `2026-12-21`: a field
//   MUST NOT be renamed, removed or given another type under the served date, and a rule of the pace
//   that `src/lib/years-reads.ts` checks MUST NOT change under it either, as `src/lib/api.ts` says.
//   Everything but `pace` is as `2026-12-11` set it, and `pace` took its shape with `2026-12-16`
//   (card #152) and its margin of a `pqpReached` tier with `2026-12-17` (card #161). `toBook` was
//   added under that date (card #163), because a tab that does not know the field ignores it, and is
//   given for a tier on pace from `2026-12-18` (card #166). A cabin in it MAY be `premium_plus` from
//   `2026-12-19` (card #168). Each tier's `chancePercent`, and the pace's `range` and `whatIfs`, are
//   given from `2026-12-20` (card #172). The year's `flightCosts`, and the `cost` of each cabin of a
//   `toBook`, are given from `2026-12-21` (card #183). PQP is a JSON number of PQP with at most one decimal place, converted
//   from the exact tenths by `pqpFromTenths`, as the PQP activity resource shows it, so that the API
//   speaks of PQP one way throughout. A caller that adds PQP SHOULD add the
//   tenths of `yearReport`, as the years page of card #57 does, and not these numbers.
import { CURRENCY } from '#lib/deployment.ts';
import type { EstimateLine } from '#lib/estimate.ts';
import type { Cabin } from '#lib/flight-format.ts';
import type { CostFlight } from '#lib/flight-costs.ts';
import { flownMilesOf } from '#lib/flown-miles.ts';
import { pqpFromTenths } from '#lib/pqp-activity-rules.ts';
import { simulatedReport } from '#lib/simulate.ts';
import { QUALIFICATION_YEARS, type QualificationYear } from '#lib/qualification-years.ts';
import { flightPrices, type FlightPrice } from '#lib/ticket-split.ts';
import { typicalTrips, type TripFlight, type TypicalTrip } from '#lib/trips.ts';
import {
	cabinHistoryTotals,
	costedReport,
	type CabinCostRow,
	type FlightCostRow,
	type YearFlightCosts
} from '#lib/year-costs.ts';
import {
	groupByYear,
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
import type { PaceRange, PaceTier, PaceWhatIf, YearPace } from '#lib/pace.ts';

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

type FlightRow = {
	uuid: string;
	departure_date: string;
	origin: string;
	destination: string;
	flight_number: number | null;
	cabin: Cabin | null;
	price_cents: number | null;
	currency: string | null;
	pqp: number;
	pqf: number;
	ticket_id: string | null;
	ticket_airfare_cents: number | null;
};
type ActivityRow = {
	activity_date: string;
	description: string;
	pqp_tenths: number;
	pqf: number;
	annual_recurring: number;
};

const flightQuery =
	'SELECT uuid, departure_date, origin, destination, flight_number, cabin, price_cents, currency, ' +
	'pqp, pqf, ticket_id, ' +
	'(SELECT airfare_cents FROM tickets WHERE tickets.uuid = flights.ticket_id) AS ticket_airfare_cents ' +
	'FROM flights';

/** A flight as a year's report reads it: its standing, its trip, and its price. */
export type YearFlight = StandingFlight &
	TripFlight & {
		/** Its price, as `flightPrices` works it out, or null when it has none. */
		price: FlightPrice | null;
	};

/** Every flight of `rows`, each with its price. `rows` MUST be every flight of the table. */
function toFlights(rows: readonly FlightRow[]): YearFlight[] {
	const prices = flightPrices(
		rows.map((row) => ({
			id: row.uuid,
			departureDate: row.departure_date,
			flightNumber: row.flight_number,
			pqp: row.pqp,
			ticketId: row.ticket_id,
			ticketAirfareCents: row.ticket_airfare_cents,
			priceCents: row.price_cents,
			currency: row.currency ?? CURRENCY
		}))
	);
	return rows.map((row) => ({ ...toFlight(row), price: prices.get(row.uuid) ?? null }));
}
const activityQuery =
	'SELECT activity_date, description, pqp_tenths, pqf, annual_recurring FROM pqp_activity';

function toFlight(row: FlightRow): StandingFlight & TripFlight {
	return {
		departureDate: row.departure_date,
		origin: row.origin,
		destination: row.destination,
		cabin: row.cabin,
		pqp: row.pqp,
		pqf: row.pqf === 1
	};
}

function toActivity(row: ActivityRow): StandingActivity {
	return {
		date: row.activity_date,
		description: row.description,
		pqpTenths: row.pqp_tenths,
		pqf: row.pqf,
		annualRecurring: row.annual_recurring === 1
	};
}

/**
 * Reads every flight, with its price, and every activity row in one D1 batch, so that both see the
 * same database, and works out the typical trips of the flights as of `today`. Exported for the tests,
 * and for the flight ratios of v1.07.
 */
export async function readRows(
	db: D1Database,
	today: string
): Promise<{
	flights: YearFlight[];
	activity: StandingActivity[];
	typical: TypicalTrip[];
}> {
	const [flightRows, activityRows] = await db.batch<FlightRow | ActivityRow>([
		db.prepare(flightQuery).bind(),
		db.prepare(activityQuery).bind()
	]);
	const flights = toFlights(flightRows.results as FlightRow[]);
	return {
		flights,
		activity: (activityRows.results as ActivityRow[]).map(toActivity),
		typical: typicalTrips(today, flights)
	};
}

/** A flight as the ratios of `flight-costs.ts` take it, with its flown miles from its airports. */
function costFlight(flight: YearFlight): CostFlight {
	return {
		priceCents: flight.price?.cents ?? null,
		isEstimate: flight.price?.source === 'estimate',
		pqp: flight.pqp,
		cabin: flight.cabin,
		flownMiles: flownMilesOf(flight)
	};
}

/**
 * What gives a report of an answer its flight costs and the cost of its trips to book, from `flights`,
 * every flight of every year. The history's totals by cabin are worked out here, once for an answer.
 */
function flightCosts(flights: readonly YearFlight[]): (report: YearReport) => YearReport {
	const byYear = new Map(
		groupByYear(flights, []).map(({ year, flights: own }) => [year, own.map(costFlight)])
	);
	const history = cabinHistoryTotals([...byYear.values()].flat());
	return (report) => costedReport(report, byYear.get(report.year) ?? [], history);
}

/**
 * The report of every year that has a flight, an activity row or an entry in the thresholds,
 * newest year first. Throws when the database fails.
 */
export async function listYearReports(
	db: D1Database,
	options: YearsOptions = {}
): Promise<YearReport[]> {
	const { today = todayUtc(), years = QUALIFICATION_YEARS } = options;
	const rows = await readRows(db, today);
	const costs = flightCosts(rows.flights);
	return yearReports(rows.flights, rows.activity, years, today, rows.typical)
		.map((report) => costs(simulatedReport(report, rows, rows.typical)))
		.reverse();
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
	const { today = todayUtc(), years = QUALIFICATION_YEARS } = options;
	const rows = await readRows(db, today);
	const entry = years.find((each) => each.activityYear === year) ?? null;
	const report = yearReport(year, rows.flights, rows.activity, entry, today, rows.typical);
	const { totals } = report;
	const isEmpty = totals.flights.flights === 0 && totals.activity.rows === 0 && entry === null;
	return isEmpty ? null : flightCosts(rows.flights)(simulatedReport(report, rows, rows.typical));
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
	const { projection, bar, toBook } = tier;
	return {
		tier: tier.tier,
		name: tier.name,
		state: tier.state,
		metDate: tier.metDate,
		marginPercent: tier.marginPercent,
		projection: projection && {
			rate: projection.rateHundredths === null ? null : projection.rateHundredths / 100,
			onPace: projection.onPace
		},
		bar: bar && {
			threshold: pqpFromTenths(bar.thresholdTenths),
			safe: pqpFromTenths(bar.safeTenths),
			flownOrBookedPercent: bar.flownOrBookedPercent,
			projectedPercent: bar.projectedPercent
		},
		toBook: toBook && {
			pqp: pqpFromTenths(toBook.pqpTenths),
			cabins: toBook.cabins.map(({ cabin, trips, typicalPqp, cost }) => ({
				cabin,
				trips,
				typicalPqp,
				cost
			}))
		},
		chancePercent: tier.chancePercent
	};
}

function rangeJson(range: PaceRange) {
	return { low: pqpFromTenths(range.lowTenths), high: pqpFromTenths(range.highTenths) };
}

function whatIfJson({ cabin, tiers }: PaceWhatIf) {
	return { cabin, tiers: tiers.map(({ tier, chancePercent }) => ({ tier, chancePercent })) };
}

function estimateLineJson(line: EstimateLine) {
	return { pqp: pqpFromTenths(line.pqpTenths), months: line.monthsTenths / 10 };
}

function costRowJson(row: FlightCostRow) {
	return {
		pqpPerDollarHundredths: row.pqpPerDollarHundredths,
		centsPerMile: row.centsPerMile,
		pqpPerFlight: row.pqpPerFlight,
		flights: row.flights,
		priced: row.priced,
		estimated: row.estimated
	};
}

function flightCostsJson({ all, cabins }: YearFlightCosts) {
	return {
		all: costRowJson(all),
		cabins: cabins.map((row: CabinCostRow) => ({ cabin: row.cabin, ...costRowJson(row) }))
	};
}

function paceJson(pace: YearPace) {
	const { currentTenths, flights, activity, yearEndTenths } = pace.estimate;
	return {
		estimate: {
			current: pqpFromTenths(currentTenths),
			flights: flights && estimateLineJson(flights),
			activity: activity && estimateLineJson(activity),
			yearEnd: pqpFromTenths(yearEndTenths)
		},
		tiers: pace.tiers.map(paceTierJson),
		range: pace.range && rangeJson(pace.range),
		whatIfs: pace.whatIfs && pace.whatIfs.map(whatIfJson)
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
 *   `{ estimate, tiers, range, whatIfs }`.
 * - `estimate` is `{ current, flights, activity, yearEnd }`: the year's PQP now, what is projected
 *   from flights and from activity, each `{ pqp, months }` or null when there is nothing to project,
 *   and the PQP at December 31, which is the sum of the rest. A line's `pqp` is whole, and its
 *   `months`, the months remaining, has at most one decimal place. Neither is ever 0.
 * - Each tier of the pace is
 *   `{ tier, name, state, metDate, marginPercent, projection, bar, toBook, chancePercent }`.
 *   `state` is `met`, `pqpReached`, `noPqp` or `projected`. `metDate` is the date, `YYYY-MM-DD`, from
 *   which a met tier is met for good, and null for any other state. `projection` is null unless
 *   `state` is `projected`, when it is `{ rate, onPace }`. `rate` is the burndown rate, a JSON number
 *   with at most two decimal places, converted from exact hundredths, or null over a threshold of zero.
 * - `bar` is `{ threshold, safe, flownOrBookedPercent, projectedPercent }`: the PQP threshold the tier
 *   is measured over, the Safe PQP, which is 120% of it, and the shares of it that `current` and
 *   `yearEnd` are, whole numbers rounded down. `projectedPercent` is null when both lines of the
 *   estimate are. For `met` and `pqpReached` the threshold is the lowest PQP threshold above zero
 *   among the paths whose PQP, and PQF where the path has one, are reached (card #144), which can be
 *   the combined path's when the standing's `path` is `pqp`, and for any other state the PQP-only one.
 *   `bar` is null where that leaves none above zero.
 * - `marginPercent` is a whole number: for `met` `flownOrBookedPercent` less 100, for `pqpReached`
 *   `projectedPercent` less 100, or `flownOrBookedPercent` less 100 where that is null, and for
 *   `projected` the rate in hundredths less 100. It is null for `noPqp`, and with no such share.
 * - `toBook` is `{ pqp, cabins }`, what is still to book to reach the bar's `safe`: `pqp` is `safe` less
 *   `current` and less the activity line's `pqp`, rounded up to a whole PQP, and `cabins` is a list of at
 *   least one `{ cabin, trips, typicalPqp }`, any one of which is enough. `cabin` is `premium_economy`,
 *   `premium_plus`, `first` or `business`, in that order, each at most once. `trips` is how many past trips of
 *   `typicalPqp`, a whole PQP above zero, make up that PQP, rounded up. A cabin with no past trip is left
 *   out, and economy always is. `toBook` is for a tier that is `projected`, with `onPace` true or false,
 *   and for `noPqp`, and it is null for any other tier, where that `pqp` would be zero or less, where
 *   `bar` is null and where there is no cabin to list. It is given for Gold even where a page calls Gold
 *   impossible.
 * - `chancePercent`, `range` and `whatIfs` are the year's simulation, as `src/lib/simulate.ts` says
 *   (card #172). `chancePercent` is the share of the runs whose PQP at December 31 reaches the tier's
 *   PQP-only threshold, a whole number from 0 to 100 rounded down. It is null for a tier that is met or
 *   has its PQP reached, for a threshold of zero, for a year that has nothing to project, which is one
 *   whose `estimate` has neither `flights` nor `activity`, and for a year with no history to draw from.
 * - `range` is `{ low, high }`, the 10th and the 90th percentiles of the runs' PQP at December 31, each
 *   rounded down to a whole 100 PQP, or null for a year with no history to draw from.
 * - `whatIfs` is a list of `{ cabin, tiers }`, one for each cabin of the typical trips, in the order of
 *   `toBook`'s cabins, and `tiers` is `{ tier, chancePercent }` for each tier of the pace, in its order:
 *   the chance with one more typical trip in that cabin, null where the tier's own `chancePercent` is.
 *   It is null where every `chancePercent` is for want of something to project or of history, and an
 *   empty list where no cabin has a past trip. None of the three gives a trip, an airport or a date.
 * - Each cabin of `toBook` also has `cost`, what its trips cost in whole dollars, rounded up to the next
 *   $10, at the PQP per dollar of every flight of the history in that cabin, estimates counted, or null
 *   where that cabin has no flight with a price or none with PQP (card #183).
 * - `flightCosts` is `{ all, cabins }`, the ratios of the year's flights, flown and booked, as
 *   `src/lib/year-costs.ts` says. `all` is the row of every flight of the year, and `cabins` one row for
 *   each cabin with a price, real or estimated, as `{ cabin, ...row }`, in the order of `toBook`'s
 *   cabins, never economy. A row is `{ pqpPerDollarHundredths, centsPerMile, pqpPerFlight, flights,
 *   priced, estimated }`: PQP per dollar in hundredths, rounded down, over the flights with a real
 *   price; dollars per mile in whole cents, rounded up, over those with a price and flown miles; whole
 *   PQP per flight, rounded down, over every flight; and the counts of every flight, those with a real
 *   price and those with an estimated one. Each figure is null where nothing is behind it. It is null
 *   only for a report that was not costed, which neither read gives. It gives no flight, airport or date.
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
		pace: report.pace && paceJson(report.pace),
		flightCosts: report.flightCosts && flightCostsJson(report.flightCosts)
	};
}
