import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { validateQualificationYears, type QualificationYear } from '#lib/qualification-years.ts';
import { createFlight, type FlightInput } from './flights.ts';
import { listPacedYears } from './pace-years.ts';
import { startTestDb, type TestDb } from './test-support/miniflare-d1.ts';

// Every row and threshold here is fictional: real airport codes, which the flights table needs, on
// dates far in the future, and made-up values. 2100 has no thresholds.

function fictionalYears(): QualificationYear[] {
	const check = validateQualificationYears({
		years: [2099, 2101].map((activityYear) => ({
			activityYear,
			statusYear: activityYear + 1,
			source: 'https://example.com/fictional-thresholds',
			checked: '2099-01-01',
			tiers: {
				silver: { pqp: 1000, combined: { pqp: 800, pqf: 10 }, unitedFlights: 2 },
				gold: { pqp: 2000, unitedFlights: 3 }
			}
		}))
	});
	if (!check.ok) throw new Error(check.errors.join('\n'));
	return check.years;
}

const YEARS = fictionalYears();

function flight(departureDate: string, pqp: number): FlightInput {
	return {
		departureDate,
		origin: 'SFO',
		destination: 'ORD',
		flightNumber: 1234,
		cabin: null,
		fareClass: null,
		priceCents: null,
		pqp,
		pqf: false,
		flownMiles: null
	};
}

let testDb: TestDb | undefined;
let db: D1Database;

beforeAll(async () => {
	testDb = await startTestDb();
	db = testDb.db;
});

beforeEach(async () => {
	await testDb?.reset();
});

afterAll(async () => {
	await testDb?.dispose();
});

describe('listPacedYears', () => {
	it('gives the current year of the thresholds from an empty database, dated today', async () => {
		const years = await listPacedYears(db, { years: YEARS, today: '2099-06-15' });
		expect(years.map((report) => report.year)).toEqual([2099]);
		expect(years[0].pace?.date).toBe('2099-06-15');
		expect(years[0].pace?.basis).toBe('today');
	});

	it('adds a later year once a flight is booked in it, earliest year first', async () => {
		await createFlight(db, flight('2101-02-01', 300));
		const years = await listPacedYears(db, { years: YEARS, today: '2099-06-15' });
		expect(years.map((report) => report.year)).toEqual([2099, 2101]);
		expect(years[1].pace?.date).toBe('2101-02-01');
		expect(years[1].pace?.basis).toBe('latestFlight');
	});

	it('dates a year by its latest flight, flown or booked, when that is later than today', async () => {
		await createFlight(db, flight('2099-03-01', 300));
		await createFlight(db, flight('2099-11-20', 300));
		const [report] = await listPacedYears(db, { years: YEARS, today: '2099-06-15' });
		expect(report.pace?.date).toBe('2099-11-20');
		expect(report.pace?.basis).toBe('latestFlight');
	});

	it('leaves out a year that is over, a year with no thresholds and one not yet started', async () => {
		await createFlight(db, flight('2099-03-01', 300));
		await createFlight(db, flight('2100-03-01', 300));
		// 2099 is over, 2100 is under way but has no thresholds, and 2101 has no flight yet.
		expect(await listPacedYears(db, { years: YEARS, today: '2100-06-15' })).toEqual([]);
		// A flight in 2101 starts its pace, and the other two stay out.
		await createFlight(db, flight('2101-01-10', 300));
		const years = await listPacedYears(db, { years: YEARS, today: '2100-06-15' });
		expect(years.map((report) => report.year)).toEqual([2101]);
	});

	it('gives nothing when every year is over', async () => {
		await createFlight(db, flight('2099-03-01', 300));
		expect(await listPacedYears(db, { years: YEARS, today: '2102-01-01' })).toEqual([]);
	});

	it('gives whole year reports, so that the page shows the pace as it is', async () => {
		await createFlight(db, flight('2099-03-01', 300));
		const [report] = await listPacedYears(db, { years: YEARS, today: '2099-06-15' });
		expect(report.totals.flights.pqpTenths).toBe(3000);
		expect(report.pace?.tiers.map((tier) => tier.name)).toEqual(['Silver', 'Gold']);
		expect(JSON.parse(JSON.stringify(report))).toEqual(report);
	});
});
