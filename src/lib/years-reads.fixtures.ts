// Fictional year reports for the specs of the years and pace pages and of `years-reads.ts`.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - Every flight, activity row and threshold is fictional, on a date far in the future. This file
//   MUST NOT hold anything from Terry's own data, and a page MUST NOT import it: it is for specs only.
import type { EstimateActivity } from './estimate.ts';
import type { CostFlight } from './flight-costs.ts';
import type { Cabin } from './flight-format.ts';
import { validateQualificationYears } from './qualification-years.ts';
import { simulatedReport } from './simulate.ts';
import { typicalTrips, type TripFlight, type TypicalTrip } from './trips.ts';
import { cabinHistoryTotals, costedReport, type CabinHistoryTotals } from './year-costs.ts';
import { yearReport, type StandingFlight, type YearReport } from './year-standing.ts';

function entry(activityYear: number, goldFlights = 4) {
	return {
		activityYear,
		statusYear: activityYear + 1,
		source: 'https://example.com/fictional-thresholds',
		checked: '2097-01-01',
		tiers: {
			silver: { pqp: 6000, combined: { pqp: 4800, pqf: 10 }, unitedFlights: 4 },
			gold: { pqp: 12000, unitedFlights: goldFlights }
		}
	};
}

const check = validateQualificationYears({
	years: [entry(2095), entry(2097), entry(2098), entry(2099), entry(2100, 5)]
});
if (!check.ok) throw new Error(check.errors.join('\n'));
/** A fictional year's thresholds. */
export const thresholds = (year: number) =>
	check.years.find((each) => each.activityYear === year) ?? null;

const flight = (departureDate: string, pqp: number, pqf = false) => ({
	departureDate,
	pqp,
	pqf
});

/** Made-up typical trips, for the years below that have trips to book. */
const typical: TypicalTrip[] = [
	{ cabin: 'premium_economy', typicalPqp: 300 },
	{ cabin: 'premium_plus', typicalPqp: 520 },
	{ cabin: 'first', typicalPqp: 710 },
	{ cabin: 'business', typicalPqp: 1450 }
];

/**
 * A flight of made-up figures as the costs take it: `cents` is its real price, `'estimate'` gives it
 * its PQP as an estimated price, and null gives it none.
 */
export function costFlight(
	pqp: number,
	cabin: Cabin | null,
	cents: number | 'estimate' | null,
	flownMiles: number | null = 1000
): CostFlight {
	return {
		priceCents: cents === 'estimate' ? pqp * 100 : cents,
		isEstimate: cents === 'estimate',
		pqp,
		cabin,
		flownMiles
	};
}

/**
 * A made-up history of every cabin's flights for the cost of the trips to book: Economy Plus and Polaris
 * priced, First with estimates alone, and Premium Plus with no flight, so its trips cost nothing known.
 */
export const history: CabinHistoryTotals = cabinHistoryTotals([
	costFlight(400, 'premium_economy', 31_000),
	costFlight(250, 'premium_economy', 'estimate'),
	costFlight(900, 'first', 'estimate'),
	costFlight(1500, 'business', 98_000),
	costFlight(1300, 'business', 121_000, null),
	costFlight(90, 'economy', 15_000)
]);

/**
 * `report` with its flight costs from `flights`, which MUST be every flight of its year, and the cost of
 * its trips to book from `history` above, unless another is given, as the years API gives them.
 */
export function costed(
	report: YearReport,
	flights: readonly CostFlight[],
	totals: CabinHistoryTotals = history
): YearReport {
	return costedReport(report, flights, totals);
}

/** `flights` as the costs take them with no price, no cabin and no miles. */
export function unpriced(flights: readonly { pqp: number }[]): CostFlight[] {
	return flights.map(({ pqp }) => costFlight(pqp, null, null, null));
}

/** 2097: thresholds and no PQP yet, so all of it is to book, and no flight to cost. */
export const noPqp: YearReport = costed(
	yearReport(2097, [], [], thresholds(2097), '2097-02-01', typical),
	[]
);

/**
 * 2098: a flight booked after today, and a half-PQP row, so both flights and activity are projected, and
 * both tiers have trips to book. One flight is priced in First, and the booked one in Polaris has an
 * estimate.
 */
export const booked: YearReport = costed(
	yearReport(
		2098,
		[flight('2098-02-01', 1000, true), flight('2098-08-14', 3000)],
		[
			{
				date: '2098-02-10',
				description: 'Fictional activity',
				pqpTenths: 125,
				pqf: 1,
				annualRecurring: false
			}
		],
		thresholds(2098),
		'2098-03-03',
		typical
	),
	[costFlight(1000, 'first', 64_000, 2500), costFlight(3000, 'business', 'estimate', 6000)]
);

/**
 * 2099: a row of activity that takes PQP away, so only flights are projected, no past trip, and no
 * priced flight.
 */
export const dated: YearReport = costed(
	yearReport(
		2099,
		[flight('2099-01-20', 2000)],
		[
			{
				date: '2099-02-01',
				description: 'Fictional activity',
				pqpTenths: -37,
				pqf: 0,
				annualRecurring: false
			}
		],
		thresholds(2099),
		'2099-03-03'
	),
	[costFlight(2000, 'premium_economy', null)]
);

/** The rows of `met` below. */
const metFlights = [
	flight('2100-01-05', 3000),
	flight('2100-02-05', 3000),
	flight('2100-03-05', 3000),
	flight('2100-04-05', 3000)
];
const metActivity = [
	{
		date: '2100-05-01',
		description: 'Fictional activity',
		pqpTenths: 12345,
		pqf: 0,
		annualRecurring: false
	}
];

/**
 * The costs of `met`'s flights: two priced in Economy Plus, one with miles and one without, an
 * estimate in Premium Plus and one in economy with no price.
 */
const metCosts = [
	costFlight(3000, 'premium_economy', 210_000, 3100),
	costFlight(3000, 'premium_economy', 190_000, null),
	costFlight(3000, 'premium_plus', 'estimate', 4400),
	costFlight(3000, 'economy', null)
];

/** 2100: Silver met, and the PQP for Gold but one flight short. */
export const met: YearReport = costed(
	yearReport(2100, metFlights, metActivity, thresholds(2100), '2100-06-15', typical),
	metCosts
);

/** 2095: thresholds, but over by the report's day, so no pace. */
export const over: YearReport = costed(
	yearReport(2095, [flight('2095-02-01', 100)], [], thresholds(2095), '2101-02-01'),
	[costFlight(100, 'business', 52_000, 700)]
);

/** 2101: no thresholds, so no standing and no pace. */
export const none: YearReport = costed(
	yearReport(2101, [flight('2101-02-01', 100)], [], null, '2101-03-01'),
	[costFlight(100, null, 9_900)]
);

/** Every report above, earliest year first. */
export const allReports: YearReport[] = [over, noPqp, booked, dated, met, none];

/** A flight of a made-up trip from the made-up home `ZHM`, for the simulated years below. */
const leg = (
	departureDate: string,
	origin: string,
	destination: string,
	pqp: number,
	cabin: Cabin
): StandingFlight & TripFlight => ({ departureDate, origin, destination, cabin, pqp, pqf: true });

/** A trip from home and back four days later, its PQP split over the two flights. */
const trip = (departureDate: string, pqp: number, cabin: Cabin) => {
	const back = `${departureDate.slice(0, 8)}${String(Number(departureDate.slice(8)) + 4).padStart(2, '0')}`;
	return [
		leg(departureDate, 'ZHM', 'ZQA', pqp - Math.floor(pqp / 2), cabin),
		leg(back, 'ZQA', 'ZHM', Math.floor(pqp / 2), cabin)
	];
};

/** The rows of the simulated years below: a trip a month through 2097, and fewer in 2096. */
const historyFlights = [
	...[1, 4, 7, 10].flatMap((month) =>
		trip(`2096-${String(month).padStart(2, '0')}-05`, 300, 'premium_economy')
	),
	...Array.from({ length: 12 }, (_, index) =>
		trip(`2097-${String(index + 1).padStart(2, '0')}-05`, 700, index % 2 ? 'business' : 'first')
	).flat(),
	...trip('2098-01-10', 600, 'first'),
	// Booked after March 3, 2098.
	...trip('2098-08-14', 900, 'business')
];
const historyActivity: (EstimateActivity & { pqf: number })[] = [
	{
		date: '2097-06-01',
		description: 'Fictional activity',
		pqpTenths: 500,
		pqf: 0,
		annualRecurring: false
	},
	{
		date: '2098-01-01',
		description: 'Fictional activity',
		pqpTenths: 1000,
		pqf: 0,
		annualRecurring: true
	}
];

/** A year's report as the years API gives it, with its simulation (card #172). */
function simulated(
	year: number,
	flights: (StandingFlight & TripFlight)[],
	activity: (EstimateActivity & { pqf: number })[],
	today: string,
	trips: readonly TypicalTrip[] = typicalTrips(today, flights)
): YearReport {
	const report = yearReport(year, flights, activity, thresholds(year), today, trips);
	// Each flight is priced at a made-up $1.50 a PQP over a made-up 1,000 miles.
	const costs = (rows: typeof flights) =>
		rows.map(({ pqp, cabin }) => costFlight(pqp, cabin, pqp * 150));
	const own = flights.filter(({ departureDate }) => departureDate.startsWith(`${year}-`));
	return costed(
		simulatedReport(report, { flights, activity }, trips),
		costs(own),
		cabinHistoryTotals(costs(flights))
	);
}

/**
 * 2098 on March 3, simulated from the trips of 2096 and 2097: both tiers projected, Silver with a chance
 * between 0 and 100, a range wider than one figure, and a what-if for each cabin of the past trips.
 */
export const chances: YearReport = simulated(2098, historyFlights, historyActivity, '2098-03-03');

/** 2098 on its December 31: a history and nothing to project, so a range and no chance or what-if. */
export const lastDay: YearReport = simulated(2098, historyFlights, historyActivity, '2098-12-31');

/** `met` above, simulated: one tier met and one with its PQP reached, so neither has a chance. */
export const metChances: YearReport = simulated(
	2100,
	metFlights.map((each) => leg(each.departureDate, 'ZHM', 'ZQA', each.pqp, 'first')),
	metActivity,
	'2100-06-15',
	typical
);

/** Every simulated report above. */
export const simulatedReports: YearReport[] = [chances, lastDay, metChances];
