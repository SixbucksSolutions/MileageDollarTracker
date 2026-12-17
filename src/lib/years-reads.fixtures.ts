// Fictional year reports for the specs of the years and pace pages and of `years-reads.ts`.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - Every flight, activity row and threshold is fictional, on a date far in the future. This file
//   MUST NOT hold anything from Terry's own data, and a page MUST NOT import it: it is for specs only.
import { validateQualificationYears } from './qualification-years.ts';
import type { TypicalTrip } from './trips.ts';
import { yearReport, type YearReport } from './year-standing.ts';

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

/** 2097: thresholds and no PQP yet, so all of it is to book. */
export const noPqp: YearReport = yearReport(2097, [], [], thresholds(2097), '2097-02-01', typical);

/**
 * 2098: a flight booked after today, and a half-PQP row, so both flights and activity are projected, and
 * both tiers have trips to book.
 */
export const booked: YearReport = yearReport(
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
);

/** 2099: a row of activity that takes PQP away, so only flights are projected, and no past trip. */
export const dated: YearReport = yearReport(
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
);

/** 2100: Silver met, and the PQP for Gold but one flight short. */
export const met: YearReport = yearReport(
	2100,
	[
		flight('2100-01-05', 3000),
		flight('2100-02-05', 3000),
		flight('2100-03-05', 3000),
		flight('2100-04-05', 3000)
	],
	[
		{
			date: '2100-05-01',
			description: 'Fictional activity',
			pqpTenths: 12345,
			pqf: 0,
			annualRecurring: false
		}
	],
	thresholds(2100),
	'2100-06-15',
	typical
);

/** 2095: thresholds, but over by the report's day, so no pace. */
export const over: YearReport = yearReport(
	2095,
	[flight('2095-02-01', 100)],
	[],
	thresholds(2095),
	'2101-02-01'
);

/** 2101: no thresholds, so no standing and no pace. */
export const none: YearReport = yearReport(
	2101,
	[flight('2101-02-01', 100)],
	[],
	null,
	'2101-03-01'
);

/** Every report above, earliest year first. */
export const allReports: YearReport[] = [over, noPqp, booked, dated, met, none];
