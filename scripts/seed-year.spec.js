import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { QUALIFICATION_YEARS } from '../src/lib/qualification-years.ts';
import { startTestDb, statements } from '../src/lib/server/test-support/miniflare-d1.ts';
import { getTicket } from '../src/lib/server/tickets.ts';
import { getYearReport, listYearReports, todayUtc } from '../src/lib/server/years.ts';
import { TICKET_ID, TICKETED_FLIGHT_ID } from './page-paths.js';
import { currentSeedYear, missingYearMessage, seedYear } from './seed-year.js';

describe('seedYear', () => {
	it('is the year that contains today when it has thresholds', () => {
		expect(seedYear(2027, [2025, 2026, 2027, 2028])).toBe(2027);
	});

	it('falls through a gap year to the earliest later year that has thresholds', () => {
		expect(seedYear(2027, [2025, 2026, 2029, 2030])).toBe(2029);
	});

	it('is null when no year from today on has thresholds', () => {
		expect(seedYear(2028, [2025, 2026, 2027])).toBeNull();
		expect(seedYear(2028, [])).toBeNull();
	});
});

describe('missingYearMessage', () => {
	it('names the year to add after the latest year the file has', () => {
		expect(missingYearMessage(2028, [2026, 2027])).toContain('add the next activity year, 2028,');
		expect(missingYearMessage(2027, [2026])).toContain('add the next activity year, 2027,');
		expect(missingYearMessage(2027, [2026])).toContain('src/lib/qualification-years.json');
	});
});

describe('currentSeedYear', () => {
	it('reads the committed thresholds file', () => {
		expect(currentSeedYear(new Date('2026-12-11T00:00:00Z'))).toBe(2026);
	});

	it('throws the message when no year from the date on has thresholds', () => {
		expect(() => currentSeedYear(new Date('2999-01-01T00:00:00Z'))).toThrow(
			'add the next activity year, 2999,'
		);
	});

	it('is the next year on December 31, and the year itself until then', () => {
		expect(currentSeedYear(new Date('2026-12-30T23:59:59.999Z'), [2026, 2027])).toBe(2026);
		expect(currentSeedYear(new Date('2026-12-31T00:00:00.000Z'), [2026, 2027])).toBe(2027);
		expect(currentSeedYear(new Date('2026-12-31T23:59:59.999Z'), [2026, 2027])).toBe(2027);
		expect(currentSeedYear(new Date('2027-01-01T00:00:00.000Z'), [2026, 2027])).toBe(2027);
	});

	it('is the year that ends on December 31 when no later year has thresholds', () => {
		expect(currentSeedYear(new Date('2026-12-31T23:00:00Z'), [2025, 2026])).toBe(2026);
		expect(() => currentSeedYear(new Date('2027-01-01T00:00:00Z'), [2025, 2026])).toThrow(
			'add the next activity year, 2027,'
		);
	});
});

// The rows of e2e/seed.sql themselves, in a database with the project's migrations, read as the years
// API reads them, with the server's own today, `todayUtc`.
describe('the seed', () => {
	// A day, written out and not `SEED_LEAD_MS`, so that a shorter lead still has to cross midnight.
	const DAY_MS = 86_400_000;
	const sql = readFileSync(new URL('../e2e/seed.sql', import.meta.url), 'utf8');
	// The committed thresholds, and those of its last year again for a leap year it does not have.
	const latest = QUALIFICATION_YEARS[QUALIFICATION_YEARS.length - 1];
	const years = [
		...QUALIFICATION_YEARS,
		{ ...latest, activityYear: 2096, statusYear: 2097 },
		{ ...latest, activityYear: 2097, statusYear: 2098 }
	];

	/** @type {import('../src/lib/server/test-support/miniflare-d1.ts').TestDb | undefined} */
	let testDb;
	beforeAll(async () => {
		testDb = await startTestDb();
	});
	afterAll(async () => {
		await testDb?.dispose();
	});

	/**
	 * Puts the seed of a year in a database that holds no other year's, as the seed script does.
	 * @param {number} year
	 * @returns {Promise<D1Database>}
	 */
	async function seeded(year) {
		if (testDb === undefined) throw new Error('The test database did not start.');
		const { db } = testDb;
		const seed = statements(sql.replaceAll('{{YEAR}}', String(year)));
		await db.batch(seed.map((statement) => db.prepare(statement)));
		return db;
	}

	/**
	 * The report of a year at a time, the same from the list and from the year's own resource.
	 * @param {D1Database} db
	 * @param {number} year
	 * @param {Date} now
	 */
	async function reportAt(db, year, now) {
		const options = { today: todayUtc(now), years };
		const report = await getYearReport(db, year, options);
		expect(await listYearReports(db, options)).toContainEqual(report);
		return report;
	}

	/**
	 * A tier's pace but for the trips still to book.
	 * @param {import('../src/lib/pace.ts').PaceTier} tier
	 */
	const withoutTrips = (tier) => ({ ...tier, toBook: null });

	/** What e2e/phone.e2e.ts and the checks of the shell rest on. */
	const PACE = {
		estimate: { currentTenths: 107_006, flights: null, activity: null, yearEndTenths: 107_006 },
		tiers: [
			{ tier: 'silver', state: 'met', marginPercent: 78 },
			{
				tier: 'gold',
				state: 'projected',
				marginPercent: -11,
				projection: { rateHundredths: 89, onPace: false },
				bar: { projectedPercent: null }
			}
		]
	};

	it.each([
		[2027, ['2026-12-31', '2027-01-01', '2027-04-16', '2027-04-17', '2027-08-01', '2027-12-31']],
		// A leap year, and the year after it, whose last 12 months begin in a leap year.
		[2096, ['2096-01-01', '2096-02-28', '2096-02-29', '2096-03-01', '2096-12-30', '2096-12-31']],
		[2097, ['2096-12-31', '2097-01-01', '2097-02-28', '2097-03-01', '2097-12-31']]
	])('has the same pace on any day in %i', async (year, days) => {
		const db = await seeded(year);
		// The flights flown by a day project the most on the day of a flight, so each of those is tried.
		const { results } = await db.prepare('SELECT departure_date AS day FROM flights').all();
		expect(results).toHaveLength(10);
		for (const day of [...days, ...results.map((row) => String(row.day))]) {
			const report = await reportAt(db, year, new Date(`${day}T12:00:00Z`));
			expect(report?.totals, day).toMatchObject({
				flights: { flights: 10, pqpTenths: 2000 },
				activity: { rows: 2, pqpTenths: 105_006 }
			});
			expect(report?.pace, day).toMatchObject(PACE);
			expect(report?.pace?.tiers[0].metDate, day).toBe(`${year}-04-17`);
		}
	});

	// The ticket pages are checked against a ticket (card #184), which is not in the seed, because a
	// ticketed flight makes the seeded flight list wider than its tests allow, but in its own file.
	describe('the ticket file', () => {
		const tickets = readFileSync(new URL('../e2e/seed-tickets.sql', import.meta.url), 'utf8');

		/** @param {D1Database} db */
		async function addTicket(db) {
			await db.batch(statements(tickets).map((each) => db.prepare(each)));
		}

		/**
		 * @param {D1Database} db
		 * @param {string} table
		 */
		async function count(db, table) {
			return Number((await db.prepare(`SELECT count(*) AS n FROM ${table}`).first('n')) ?? -1);
		}

		it('is not in the seed, so the seeded flight list has no ticket link', async () => {
			const db = await seeded(2027);
			expect(await count(db, 'tickets')).toBe(0);
			expect(await count(db, 'flights')).toBe(10);
			expect(
				await db.prepare('SELECT count(*) AS n FROM flights WHERE ticket_id IS NOT NULL').first('n')
			).toBe(0);
		});

		it('adds a ticket of two flights, which the ticket pages and the contrast check open', async () => {
			const db = await seeded(2027);
			await addTicket(db);
			const ticket = await getTicket(db, TICKET_ID);
			expect(ticket).toMatchObject({ id: TICKET_ID, airfareCents: 87654 });
			expect(ticket?.flights).toHaveLength(2);
			expect(ticket?.flights.map((flight) => flight.id)).toContain(TICKETED_FLIGHT_ID);
			// Split by PQP, 40 and 60: the shares add up to the airfare exactly.
			expect(ticket?.flights.map((flight) => flight.shareCents).sort()).toEqual([35061, 52593]);
			const { results } = await db
				.prepare(
					'SELECT departure_date AS day, price_cents AS price FROM flights WHERE ticket_id = ?'
				)
				.bind(TICKET_ID)
				.all();
			// Dated in a year with no thresholds, so that the flights are on no year's pace.
			expect(results.map((row) => String(row.day).slice(0, 4))).toEqual(['2090', '2090']);
			// A flight on a ticket keeps no typed price of its own.
			expect(results.map((row) => row.price)).toEqual([null, null]);
		});

		it('can be added twice without a second copy, and the seed takes it away again', async () => {
			const db = await seeded(2027);
			await addTicket(db);
			await addTicket(db);
			expect(await count(db, 'tickets')).toBe(1);
			expect(await count(db, 'flights')).toBe(12);
			await seeded(2027);
			expect(await count(db, 'tickets')).toBe(0);
			expect(await count(db, 'flights')).toBe(10);
		});
	});

	// A run that crosses midnight UTC on December 31 keeps its year (card #134), and its figures.
	it.each([
		'2026-12-30T23:59:59.000Z',
		'2026-12-31T00:00:00.000Z',
		'2026-12-31T12:00:00.000Z',
		'2026-12-31T23:59:59.000Z',
		'2027-01-01T00:00:00.000Z'
	])('has the same pace when it is put in at %s through a day later', async (seededAt) => {
		const start = new Date(seededAt).getTime();
		const year = currentSeedYear(new Date(start), [2026, 2027]);
		const db = await seeded(year);
		const first = await reportAt(db, year, new Date(start));
		expect(first?.pace).toMatchObject(PACE);
		// The trips still to book are left out, because a trip counts once its last flight is past. Silver
		// never has them, and Gold's badge is Impossible, so no page shows them.
		expect(first?.pace?.tiers[0].toBook).toBeNull();
		for (const share of [0.25, 0.5, 0.75, 1]) {
			const later = await reportAt(db, year, new Date(start + share * DAY_MS - 1));
			expect({ ...later?.pace, tiers: later?.pace?.tiers.map(withoutTrips) }).toEqual({
				...first?.pace,
				tiers: first?.pace?.tiers.map(withoutTrips)
			});
		}
	});
});
