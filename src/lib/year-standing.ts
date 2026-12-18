// Each qualification year's totals and its standing against the year's tier thresholds.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - These functions are pure: they take plain rows and a year's entry from
//   `qualification-years.ts`, and read no database, no clock and no file. The API and the years
//   page call them with what they have read.
// - PQP is counted in whole tenths, as integers, so that every sum is exact. A flight's PQP is a
//   whole number, as the flights table stores it, and is multiplied by ten. A PQP activity row's
//   PQP is given in tenths already, as the activity table stores it, and MAY be negative. Every PQP
//   in a result is in tenths, in a field whose name ends in `Tenths`; a page shows it divided by
//   ten, with one decimal place only when it has one. Thresholds in the file are whole PQP and are
//   multiplied by ten before they are compared.
// - A flight counts toward the calendar year of its departure date, and an activity row toward the
//   year of its date. `groupByYear` is the only place that decides this.
// - Every saved flight is United or United Express, because the import refuses or reroutes any
//   other carrier, so a United-operated flight is any of the year's flights that earned PQP or PQF.
//   An award flight that earns PQP is counted too, by Terry's choice on 2026-12-10, even though
//   United's terms (qualify.html) say "Members must fly at least four paid flight segments operated
//   by United or United Express® during a calendar year to qualify for any Premier status." His
//   reason: he takes far more paid flights than award flights. A partner flight is PQP activity, not a flight, and does not count toward the minimum.
// - A tier is met when the year has its minimum of United-operated flights and meets either path:
//   the PQP threshold alone, or the combined path's lower PQP and its PQF, where the year has one.
// - A booked flight is a saved flight whose departure date is after today, and a flown flight is
//   any other, so a flight dated today is flown. Today is a parameter, `YYYY-MM-DD`, that the caller
//   supplies, so that these functions read no clock. An activity row is never booked: one dated
//   after today counts as it is, in both standings.
// - `yearReport` gives two standings in each tier: the headline, which counts flown and booked
//   flights together, as Terry counts them (2026-12-10: "booked flights are 98% likely to happen so
//   I price them in"), and a second that counts flown flights and activity alone. It also gives the
//   year's pace, `yearPace` of `pace.ts`, so that a report and its pace always agree. For the date a
//   tier is met, it gives the pace the standing at the end of each date that has a row, from
//   `tierStandings`, the function that the headline standing comes from (card #141). Any other
//   standing MUST come from it too, so that a date and a standing cannot disagree.
// - The pace's estimate is projected from the last 12 months, whatever year they fall in (card #152),
//   so `yearReport` and `yearReports` take rows of any year. The rows MUST include every one of the
//   years reported and every one of the last 12 months. Only a year's own rows MAY reach its totals
//   and its standing, and the rest go to the pace alone.
// - The pace takes the typical trips of `trips.ts` too, for what is still to book (card #163). They
//   depend on today and on every flight, and not on the year, so `yearReport` and `yearReports` are
//   given them, and a caller MUST work them out once for an answer, for the same today. A caller that
//   gives none gets a pace whose tiers all have a null `toBook`, as with no past trip.
// - A year's flight costs (card #183) need each flight's price, cabin and miles, which a standing
//   flight does not carry, so `yearReport` gives the costs of the year's own flights with none of
//   them: their counts and PQP per flight. The years API replaces them with `costedReport` in
//   `year-costs.ts`.
// - This file MUST stay usable from both the client and the server, so it MUST NOT import anything
//   from `src/lib/server/`, nor `flight-rules.ts`, which would bring the airport table with it.
import { yearPace, type DayStanding, type YearPace } from './pace.ts';
import { TIERS, type QualificationYear, type TierId } from './qualification-years.ts';
import type { TypicalTrip } from './trips.ts';
import { yearFlightCosts, type YearFlightCosts } from './year-costs.ts';

/** A saved flight, as far as a year's standing needs it. */
export interface StandingFlight {
	/** `YYYY-MM-DD`; its year is the year the flight counts toward. */
	departureDate: string;
	/** Whole PQP, zero or more, as the flights table stores it. */
	pqp: number;
	/** Whether the flight counted as a Premier qualifying flight. */
	pqf: boolean;
}

/** A PQP activity row, as far as a year's standing needs it. */
export interface StandingActivity {
	/** `YYYY-MM-DD`; its year is the year the row counts toward. */
	date: string;
	/** PQP in whole tenths, as the activity table stores it, so `12.5` PQP is `125`. MAY be negative. */
	pqpTenths: number;
	/** The PQF the row earned, a whole number, 0 or 1 in the activity table. */
	pqf: number;
	/** The activity as United or Terry wrote it, which only the pace's estimate reads. */
	description: string;
	/** True for PQP that comes once a year, which only the pace's estimate tells from the rest. */
	annualRecurring: boolean;
}

/** A year's totals. Every PQP is in tenths. */
export interface YearTotals {
	flightPqpTenths: number;
	activityPqpTenths: number;
	/** The flights' PQP and the activity's together. */
	pqpTenths: number;
	flightPqf: number;
	activityPqf: number;
	/** The flights' PQF and the activity's together. */
	pqf: number;
	/** The year's flights, whether they earned anything or not. */
	flights: number;
	/** The year's flights that earned PQP or PQF. */
	unitedFlights: number;
}

/**
 * How a total compares with one threshold. `difference` is the total less the threshold: above zero
 * by how much it is exceeded, below zero by how much it is short, and zero when it is met exactly.
 */
export interface PqpMargin {
	requiredTenths: number;
	differenceTenths: number;
	met: boolean;
}

/** As `PqpMargin`, for a count: PQF or United-operated flights. */
export interface CountMargin {
	required: number;
	difference: number;
	met: boolean;
}

/** Which path met a tier: PQP alone, or the combined path of a lower PQP and PQF. */
export type TierPath = 'pqp' | 'combined';

/** A year's standing against one tier. */
export interface TierStanding {
	tier: TierId;
	/** The tier's name to show, such as `Silver`. */
	name: string;
	/** True when the United-operated flights are met and either path is. */
	met: boolean;
	/**
	 * The path that met the tier, or null when it is not met. When both paths are met it is `pqp`,
	 * the path that needs no PQF.
	 */
	path: TierPath | null;
	/** The PQP-alone path's threshold. */
	pqp: PqpMargin;
	/** The combined path's two thresholds, or null when the year has none. */
	combined: { pqp: PqpMargin; pqf: CountMargin } | null;
	unitedFlights: CountMargin;
}

/** One activity year's totals and, when the file has an entry for it, its standing in each tier. */
export interface YearStanding {
	/** The activity year: the calendar year the flights and activity fall in. */
	year: number;
	totals: YearTotals;
	/** Where the year's thresholds came from, or null when the file has no entry for the year. */
	thresholds: { statusYear: number; source: string; checked: string } | null;
	/** One entry per tier of `TIERS`, in that order, or none when `thresholds` is null. */
	tiers: TierStanding[];
}

/** The calendar year of a `YYYY-MM-DD` date. It throws on any other text. */
export function yearOf(date: string): number {
	const match = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.exec(date);
	if (!match)
		throw new RangeError(`The date ${JSON.stringify(date)} is not written as YYYY-MM-DD.`);
	return Number(match[1]);
}

/** One year's rows, as `groupByYear` gives them. */
export interface YearRows<F extends StandingFlight, A extends StandingActivity> {
	year: number;
	flights: F[];
	activity: A[];
}

/**
 * Groups flights by the year of their departure date and activity rows by the year of their date,
 * keeping each list's order. It returns one entry per year that has a row, sorted by year.
 */
export function groupByYear<F extends StandingFlight, A extends StandingActivity>(
	flights: readonly F[],
	activity: readonly A[]
): YearRows<F, A>[] {
	const byYear = new Map<number, YearRows<F, A>>();
	const rows = (year: number) => {
		let entry = byYear.get(year);
		if (!entry) {
			entry = { year, flights: [], activity: [] };
			byYear.set(year, entry);
		}
		return entry;
	};
	for (const flight of flights) rows(yearOf(flight.departureDate)).flights.push(flight);
	for (const row of activity) rows(yearOf(row.date)).activity.push(row);
	return [...byYear.values()].sort((a, b) => a.year - b.year);
}

function wholeNumber(value: number, what: string): number {
	if (!Number.isSafeInteger(value)) {
		throw new RangeError(`${what} ${JSON.stringify(value)} is not a whole number.`);
	}
	return value;
}

/** A year's totals from its flights and activity rows. */
export function yearTotals(
	flights: readonly StandingFlight[],
	activity: readonly StandingActivity[]
): YearTotals {
	let flightPqpTenths = 0;
	let flightPqf = 0;
	let unitedFlights = 0;
	for (const flight of flights) {
		const pqp = wholeNumber(flight.pqp, 'A flight’s PQP');
		flightPqpTenths += pqp * 10;
		if (flight.pqf) flightPqf += 1;
		if (pqp !== 0 || flight.pqf) unitedFlights += 1;
	}

	let activityPqpTenths = 0;
	let activityPqf = 0;
	for (const row of activity) {
		activityPqpTenths += wholeNumber(row.pqpTenths, 'An activity row’s PQP in tenths');
		activityPqf += wholeNumber(row.pqf, 'An activity row’s PQF');
	}

	return {
		flightPqpTenths,
		activityPqpTenths,
		pqpTenths: flightPqpTenths + activityPqpTenths,
		flightPqf,
		activityPqf,
		pqf: flightPqf + activityPqf,
		flights: flights.length,
		unitedFlights
	};
}

function pqpMargin(totalTenths: number, thresholdPqp: number): PqpMargin {
	const requiredTenths = thresholdPqp * 10;
	const differenceTenths = totalTenths - requiredTenths;
	return { requiredTenths, differenceTenths, met: differenceTenths >= 0 };
}

function countMargin(total: number, required: number): CountMargin {
	const difference = total - required;
	return { required, difference, met: difference >= 0 };
}

/** The standing of a year's totals in each tier of its entry, in the order of `TIERS`. */
function tierStandings(totals: YearTotals, entry: QualificationYear): TierStanding[] {
	return TIERS.map(({ id, name }): TierStanding => {
		const thresholds = entry.tiers[id];
		const pqp = pqpMargin(totals.pqpTenths, thresholds.pqp);
		const unitedFlights = countMargin(totals.unitedFlights, thresholds.unitedFlights);
		const combined = thresholds.combined && {
			pqp: pqpMargin(totals.pqpTenths, thresholds.combined.pqp),
			pqf: countMargin(totals.pqf, thresholds.combined.pqf)
		};
		const path: TierPath | null = !unitedFlights.met
			? null
			: pqp.met
				? 'pqp'
				: combined && combined.pqp.met && combined.pqf.met
					? 'combined'
					: null;
		return { tier: id, name, met: path !== null, path, pqp, combined, unitedFlights };
	});
}

/**
 * One year's standing: its totals and, when `entry` is the year's entry in the file, its standing in
 * each tier. Every flight and activity row MUST fall in `year`, and `entry`, when given, MUST be
 * that year's, or it throws.
 */
export function yearStanding(
	year: number,
	flights: readonly StandingFlight[],
	activity: readonly StandingActivity[],
	entry: QualificationYear | null
): YearStanding {
	for (const flight of flights) {
		if (yearOf(flight.departureDate) !== year) {
			throw new RangeError(`A flight of ${flight.departureDate} does not fall in ${year}.`);
		}
	}
	for (const row of activity) {
		if (yearOf(row.date) !== year) {
			throw new RangeError(`An activity row of ${row.date} does not fall in ${year}.`);
		}
	}
	if (entry && entry.activityYear !== year) {
		throw new RangeError(`The thresholds of ${entry.activityYear} are not those of ${year}.`);
	}

	const totals = yearTotals(flights, activity);
	if (!entry) return { year, totals, thresholds: null, tiers: [] };

	return {
		year,
		totals,
		thresholds: { statusYear: entry.statusYear, source: entry.source, checked: entry.checked },
		tiers: tierStandings(totals, entry)
	};
}

/**
 * The standing in each tier at the end of each date of the year that has a flight or an activity
 * row, in order, every row up to and including that date counted. The last is the year's headline
 * standing.
 */
function dayStandings(
	flights: readonly StandingFlight[],
	activity: readonly StandingActivity[],
	entry: QualificationYear
): DayStanding[] {
	const dates = new Set([
		...flights.map((flight) => flight.departureDate),
		...activity.map((row) => row.date)
	]);
	return [...dates].sort().map((date) => ({
		date,
		tiers: tierStandings(
			yearTotals(
				flights.filter((flight) => flight.departureDate <= date),
				activity.filter((row) => row.date <= date)
			),
			entry
		)
	}));
}

/**
 * The standing of every year that has a flight, an activity row or an entry in `years`, sorted by
 * year. A year with an entry and no rows has totals of zero, so that a year just begun shows how far
 * it has to go.
 */
export function yearStandings(
	flights: readonly StandingFlight[],
	activity: readonly StandingActivity[],
	years: readonly QualificationYear[]
): YearStanding[] {
	const grouped = new Map(groupByYear(flights, activity).map((rows) => [rows.year, rows]));
	const allYears = new Set([...grouped.keys(), ...years.map((entry) => entry.activityYear)]);
	return [...allYears]
		.sort((a, b) => a - b)
		.map((year) => {
			const rows = grouped.get(year);
			const entry = years.find((candidate) => candidate.activityYear === year) ?? null;
			return yearStanding(year, rows?.flights ?? [], rows?.activity ?? [], entry);
		});
}

/** A group of flights' totals. Every PQP is in tenths. */
export interface FlightTotals {
	pqpTenths: number;
	pqf: number;
	/** The flights, whether they earned anything or not. */
	flights: number;
	/** The flights that earned PQP or PQF. */
	unitedFlights: number;
}

/** A year's activity rows' totals. Every PQP is in tenths. */
export interface ActivityTotals {
	pqpTenths: number;
	pqf: number;
	rows: number;
}

/** What a standing compares with the thresholds. Every PQP is in tenths. */
export interface CountedTotals {
	pqpTenths: number;
	pqf: number;
	unitedFlights: number;
}

/** A year's totals with its flown and booked flights apart. */
export interface ReportTotals {
	/** Flights dated today or earlier. */
	flown: FlightTotals;
	/** Flights dated after today. */
	booked: FlightTotals;
	/** Flown and booked flights together. */
	flights: FlightTotals;
	activity: ActivityTotals;
	/** Flown flights and activity: what `flownTiers` compares. */
	flownAndActivity: CountedTotals;
	/** Every flight and activity: what `tiers` compares. */
	all: CountedTotals;
}

/** One activity year's totals and its two standings in each tier, as of a given day. */
export interface YearReport {
	/** The activity year: the calendar year the flights and activity fall in. */
	year: number;
	/** The day, `YYYY-MM-DD`, that flown and booked flights were told apart on. */
	asOf: string;
	/** Where the year's thresholds came from, or null when the file has no entry for the year. */
	thresholds: YearStanding['thresholds'];
	totals: ReportTotals;
	/** The headline standing, flown and booked flights counted together; none without thresholds. */
	tiers: TierStanding[];
	/** The standing of flown flights and activity alone; none without thresholds. */
	flownTiers: TierStanding[];
	/**
	 * The estimate of the PQP at December 31 and the pace toward each tier, as `pace.ts` says, or null
	 * for a year with no thresholds, a finished year, and a year not yet started with no flight in it.
	 */
	pace: YearPace | null;
	/**
	 * The ratios of the year's flights, all of them and each cabin's (card #183). A standing flight
	 * carries no price, cabin or miles, so `yearReport` and `yearReports` give those of the year's
	 * flights with none, and `costedReport` in `year-costs.ts` gives them with each flight's on the
	 * server.
	 */
	flightCosts: YearFlightCosts;
}

/** True when a flight is booked: its departure date is after `today`. A flight dated today is flown. */
export function isBooked(flight: StandingFlight, today: string): boolean {
	return flight.departureDate > today;
}

function checkToday(today: string): void {
	try {
		yearOf(today);
	} catch {
		throw new RangeError(`Today, ${JSON.stringify(today)}, is not written as YYYY-MM-DD.`);
	}
}

function flightTotals(totals: YearTotals): FlightTotals {
	return {
		pqpTenths: totals.flightPqpTenths,
		pqf: totals.flightPqf,
		flights: totals.flights,
		unitedFlights: totals.unitedFlights
	};
}

function counted(totals: YearTotals): CountedTotals {
	return { pqpTenths: totals.pqpTenths, pqf: totals.pqf, unitedFlights: totals.unitedFlights };
}

/** Rows of flights and activity, of one year or of any. */
interface Rows {
	flights: readonly StandingFlight[];
	activity: readonly StandingActivity[];
}

const NO_ROWS: Rows = { flights: [], activity: [] };

/** One year's report from its own rows, as `yearReport` gives it, with its pace from `all` of them. */
function reportOf(
	year: number,
	{ flights, activity }: Rows,
	all: Rows,
	entry: QualificationYear | null,
	today: string,
	typical: readonly TypicalTrip[]
): YearReport {
	const flown = flights.filter((flight) => !isBooked(flight, today));
	const booked = flights.filter((flight) => isBooked(flight, today));

	const headline = yearStanding(year, flights, activity, entry);
	const flownStanding = yearStanding(year, flown, activity, entry);

	const report: Omit<YearReport, 'pace' | 'flightCosts'> = {
		year,
		asOf: today,
		thresholds: headline.thresholds,
		totals: {
			flown: flightTotals(flownStanding.totals),
			booked: flightTotals(yearTotals(booked, [])),
			flights: flightTotals(headline.totals),
			activity: {
				pqpTenths: headline.totals.activityPqpTenths,
				pqf: headline.totals.activityPqf,
				rows: activity.length
			},
			flownAndActivity: counted(flownStanding.totals),
			all: counted(headline.totals)
		},
		tiers: headline.tiers,
		flownTiers: flownStanding.tiers
	};
	const days = entry === null ? [] : dayStandings(flights, activity, entry);
	return {
		...report,
		pace: yearPace(report, all, days, typical),
		flightCosts: yearFlightCosts(
			flights.map(({ pqp }) => ({
				priceCents: null,
				isEstimate: false,
				pqp,
				cabin: null,
				flownMiles: null
			}))
		)
	};
}

/**
 * One year's report as of `today`: its totals with flown and booked flights apart, its headline
 * standing in each tier, which counts both, its standing on flown flights and activity alone, and
 * its pace, whose estimate reads the last 12 months. The rows MAY be of any year, and MUST include
 * every one of `year` and of the last 12 months. `typical` is what `typicalTrips` gives for `today` and
 * every flight of every year. `entry` MUST be that of `year` and `today` MUST be written as
 * `YYYY-MM-DD`, or it throws.
 */
export function yearReport(
	year: number,
	flights: readonly StandingFlight[],
	activity: readonly StandingActivity[],
	entry: QualificationYear | null,
	today: string,
	typical: readonly TypicalTrip[] = []
): YearReport {
	checkToday(today);
	const own = groupByYear(flights, activity).find((rows) => rows.year === year);
	return reportOf(year, own ?? NO_ROWS, { flights, activity }, entry, today, typical);
}

/**
 * The report of every year that has a flight, an activity row or an entry in `years`, as of
 * `today`, sorted by year, as `yearStandings` sorts them. Each is what `yearReport` gives for the
 * same rows.
 */
export function yearReports(
	flights: readonly StandingFlight[],
	activity: readonly StandingActivity[],
	years: readonly QualificationYear[],
	today: string,
	typical: readonly TypicalTrip[] = []
): YearReport[] {
	checkToday(today);
	const grouped = new Map(groupByYear(flights, activity).map((rows) => [rows.year, rows]));
	const allYears = new Set([...grouped.keys(), ...years.map((entry) => entry.activityYear)]);
	return [...allYears]
		.sort((a, b) => a - b)
		.map((year) => {
			const entry = years.find((candidate) => candidate.activityYear === year) ?? null;
			const own = grouped.get(year) ?? NO_ROWS;
			return reportOf(year, own, { flights, activity }, entry, today, typical);
		});
}
