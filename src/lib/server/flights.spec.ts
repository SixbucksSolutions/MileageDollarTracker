import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
	createFlight,
	deleteFlight,
	getFlight,
	listFlights,
	updateFlight,
	type FlightInput
} from './flights.ts';
import { startTestDb, type TestDb } from './test-support/miniflare-d1.ts';

// Every value is fictional: made-up routes on dates far in the past or the future.
const sample: FlightInput = {
	departureDate: '2199-11-30',
	origin: 'ZZA',
	destination: 'ZZB',
	flightNumber: 4321,
	cabin: 'premium_economy',
	fareClass: 'Q',
	priceCents: 12345,
	pqp: 678,
	pqf: true,
	flownMiles: 910
};

// The tests run against real D1, served by Miniflare's workerd, with the files in `migrations/`
// applied. Each test starts from a database that was dropped and migrated again.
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

describe('the migrations', () => {
	it('record 3 as the newest schema version', async () => {
		const row = await db
			.prepare('SELECT version FROM schema_version ORDER BY version DESC LIMIT 1')
			.first<{ version: number }>();
		expect(row?.version).toBe(3);
	});
});

describe('createFlight and getFlight', () => {
	it('round-trips every field', async () => {
		const id = await createFlight(db, sample);
		expect(await getFlight(db, id)).toEqual({ id, airline: 'UA', currency: 'USD', ...sample });
	});

	it('round-trips a false pqf, a null flownMiles and every cabin', async () => {
		for (const cabin of ['economy', 'premium_economy', 'business', 'first'] as const) {
			const input = { ...sample, cabin, pqf: false, flownMiles: null };
			const id = await createFlight(db, input);
			expect(await getFlight(db, id)).toEqual({ id, airline: 'UA', currency: 'USD', ...input });
		}
	});

	it('stores a flownMiles left undefined as null', async () => {
		const input = { ...sample, flownMiles: undefined } as unknown as FlightInput;
		const id = await createFlight(db, input);
		expect(await getFlight(db, id)).toEqual({
			id,
			airline: 'UA',
			currency: 'USD',
			...sample,
			flownMiles: null
		});
	});

	it('round-trips a null flightNumber, and stores one left undefined as null', async () => {
		const nullId = await createFlight(db, { ...sample, flightNumber: null });
		expect(await getFlight(db, nullId)).toEqual({
			id: nullId,
			airline: 'UA',
			currency: 'USD',
			...sample,
			flightNumber: null
		});
		const input = { ...sample, flightNumber: undefined } as unknown as FlightInput;
		const undefinedId = await createFlight(db, input);
		expect((await getFlight(db, undefinedId))?.flightNumber).toBeNull();
	});

	it('round-trips the smallest and the largest flight number', async () => {
		for (const flightNumber of [1, 9999]) {
			const id = await createFlight(db, { ...sample, flightNumber });
			expect((await getFlight(db, id))?.flightNumber).toBe(flightNumber);
		}
	});

	it('writes UA to both carrier columns, whatever the input carries', async () => {
		const sneaky = {
			...sample,
			operatingCarrier: 'ZZ',
			marketingCarrier: 'Z9',
			airline: 'ZQ'
		} as unknown as FlightInput;
		const createdId = await createFlight(db, sneaky);
		const updatedId = await createFlight(db, sample);
		await updateFlight(db, updatedId, sneaky);
		for (const id of [createdId, updatedId]) {
			const row = await db
				.prepare('SELECT operating_carrier, marketing_carrier FROM flights WHERE id = ?')
				.bind(id)
				.first();
			expect(row).toEqual({ operating_carrier: 'UA', marketing_carrier: 'UA' });
			expect((await getFlight(db, id))?.airline).toBe('UA');
		}
	});

	it('writes USD to the currency column, whatever the input carries', async () => {
		const sneaky = { ...sample, currency: 'EUR' } as unknown as FlightInput;
		const createdId = await createFlight(db, sneaky);
		const updatedId = await createFlight(db, sample);
		await updateFlight(db, updatedId, sneaky);
		for (const id of [createdId, updatedId]) {
			const row = await db.prepare('SELECT currency FROM flights WHERE id = ?').bind(id).first();
			expect(row).toEqual({ currency: 'USD' });
			expect((await getFlight(db, id))?.currency).toBe('USD');
		}
	});

	it('reads the currency of a row saved before the currency was a constant', async () => {
		const id = await createFlight(db, sample);
		await db.prepare("UPDATE flights SET currency = 'EUR' WHERE id = ?").bind(id).run();
		expect((await getFlight(db, id))?.currency).toBe('EUR');
		expect((await listFlights(db))[0].currency).toBe('EUR');
	});

	it('reads the airline from the operating_carrier column', async () => {
		const id = await createFlight(db, sample);
		await db.prepare("UPDATE flights SET operating_carrier = 'ZQ' WHERE id = ?").bind(id).run();
		expect((await getFlight(db, id))?.airline).toBe('ZQ');
		expect((await listFlights(db))[0].airline).toBe('ZQ');
	});

	it('stores pqf as 0 or 1 and money as an integer', async () => {
		const id = await createFlight(db, { ...sample, pqf: false });
		const row = await db
			.prepare(
				'SELECT pqf, typeof(pqf) AS pqf_type, typeof(price_cents) AS price_type FROM flights WHERE id = ?'
			)
			.bind(id)
			.first();
		expect(row).toMatchObject({ pqf: 0, pqf_type: 'integer', price_type: 'integer' });
	});

	it('assigns increasing ids', async () => {
		const first = await createFlight(db, sample);
		const second = await createFlight(db, sample);
		expect(second).toBeGreaterThan(first);
	});

	it('returns null for a missing id', async () => {
		expect(await getFlight(db, 999)).toBeNull();
	});
});

describe('bound parameters', () => {
	// Each marker is long enough or odd enough that it cannot appear in SQL text by chance.
	const marker: FlightInput = {
		departureDate: '2199-12-29',
		origin: 'QXJ',
		destination: 'QXK',
		flightNumber: 6173,
		cabin: 'business',
		fareClass: 'W',
		priceCents: 7391357,
		pqp: 4242424,
		pqf: true,
		flownMiles: 8686868
	};
	const markerId = 5151515;
	const distinctive = [
		marker.departureDate,
		marker.origin,
		marker.destination,
		marker.priceCents,
		marker.pqp,
		marker.flownMiles,
		marker.flightNumber,
		markerId
	];

	/** Wraps a database so every SQL text and every bound value is recorded. */
	function recording(inner: D1Database) {
		const sql: string[] = [];
		const bound: unknown[] = [];
		const wrapped = {
			prepare(text: string) {
				sql.push(text);
				const statement = inner.prepare(text);
				// Only `bind` is offered, so a query that skips it cannot run.
				return {
					bind(...values: unknown[]) {
						bound.push(...values);
						return statement.bind(...values);
					}
				};
			}
		} as unknown as D1Database;
		return { wrapped, sql, bound };
	}

	it('keep every value out of the SQL text and send it through bind', async () => {
		const { wrapped, sql, bound } = recording(db);
		const id = await createFlight(wrapped, marker);
		await updateFlight(wrapped, id, marker);
		await updateFlight(wrapped, markerId, marker);
		await getFlight(wrapped, markerId);
		await deleteFlight(wrapped, markerId);
		await listFlights(wrapped);

		expect(sql.length).toBeGreaterThanOrEqual(6);
		for (const value of distinctive) {
			for (const text of sql) {
				expect(text).not.toContain(String(value));
			}
			expect(bound).toContain(value);
		}
	});
});

describe('listFlights', () => {
	it('returns an empty list for an empty table', async () => {
		expect(await listFlights(db)).toEqual([]);
	});

	it('orders by newest departure date, then newest id', async () => {
		const oldest = await createFlight(db, { ...sample, departureDate: '1901-03-04' });
		const sameDayFirst = await createFlight(db, { ...sample, departureDate: '2199-11-30' });
		const newest = await createFlight(db, { ...sample, departureDate: '2200-01-02' });
		const sameDaySecond = await createFlight(db, { ...sample, departureDate: '2199-11-30' });
		const flights = await listFlights(db);
		expect(flights.map((flight) => flight.id)).toEqual([
			newest,
			sameDaySecond,
			sameDayFirst,
			oldest
		]);
	});
});

describe('updateFlight', () => {
	it('replaces every field and returns true', async () => {
		const id = await createFlight(db, sample);
		const changed: FlightInput = {
			departureDate: '1901-03-04',
			origin: 'ZZC',
			destination: 'ZZD',
			flightNumber: 9999,
			cabin: 'first',
			fareClass: 'F',
			priceCents: 0,
			pqp: 0,
			pqf: false,
			flownMiles: null
		};
		expect(await updateFlight(db, id, changed)).toBe(true);
		expect(await getFlight(db, id)).toEqual({ id, airline: 'UA', currency: 'USD', ...changed });
	});

	it('changes updated_at and leaves created_at alone', async () => {
		const id = await createFlight(db, sample);
		await db
			.prepare(
				"UPDATE flights SET created_at = '1901-01-01 00:00:00', updated_at = '1901-01-01 00:00:00' WHERE id = ?"
			)
			.bind(id)
			.run();
		await updateFlight(db, id, { ...sample, pqp: 1 });
		const row = await db
			.prepare('SELECT created_at, updated_at FROM flights WHERE id = ?')
			.bind(id)
			.first<{ created_at: string; updated_at: string }>();
		expect(row?.created_at).toBe('1901-01-01 00:00:00');
		expect(row?.updated_at).not.toBe('1901-01-01 00:00:00');
		expect(row?.updated_at).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
	});

	it('changes only the flight with that id', async () => {
		const id = await createFlight(db, sample);
		const other = await createFlight(db, sample);
		await updateFlight(db, id, { ...sample, pqp: 1 });
		expect((await getFlight(db, other))?.pqp).toBe(sample.pqp);
	});

	it('returns false for a missing id', async () => {
		expect(await updateFlight(db, 999, sample)).toBe(false);
	});

	it('throws when the new values break a constraint, and keeps the old row', async () => {
		const id = await createFlight(db, sample);
		await expect(updateFlight(db, id, { ...sample, destination: sample.origin })).rejects.toThrow();
		expect(await getFlight(db, id)).toEqual({ id, airline: 'UA', currency: 'USD', ...sample });
	});
});

describe('deleteFlight', () => {
	it('deletes the flight and returns true', async () => {
		const id = await createFlight(db, sample);
		const other = await createFlight(db, sample);
		expect(await deleteFlight(db, id)).toBe(true);
		expect(await getFlight(db, id)).toBeNull();
		expect(await getFlight(db, other)).not.toBeNull();
	});

	it('returns false for a missing id, and for one already deleted', async () => {
		expect(await deleteFlight(db, 999)).toBe(false);
		const id = await createFlight(db, sample);
		await deleteFlight(db, id);
		expect(await deleteFlight(db, id)).toBe(false);
	});
});

describe('the flights table constraints', () => {
	// The raw row still has both carrier columns, which the app fills with the airline constant.
	type RawRow = Partial<
		Record<keyof FlightInput | 'operatingCarrier' | 'marketingCarrier' | 'currency', unknown>
	>;

	const rejected: [string, RawRow][] = [
		['a date with the wrong shape', { departureDate: '2199-1-30' }],
		['a date with letters', { departureDate: '2199-11-3a' }],
		['a lowercase origin', { origin: 'zza' }],
		['a two-letter origin', { origin: 'ZZ' }],
		['a four-letter origin', { origin: 'ZZAA' }],
		['a lowercase destination', { destination: 'zzb' }],
		['a two-letter destination', { destination: 'ZZ' }],
		['a destination equal to the origin', { destination: 'ZZA' }],
		['a lowercase operating carrier', { operatingCarrier: 'zq' }],
		['a one-character operating carrier', { operatingCarrier: 'Z' }],
		['a three-character marketing carrier', { marketingCarrier: 'ZZZ' }],
		['an unknown cabin', { cabin: 'coach' }],
		['a capitalized cabin', { cabin: 'Economy' }],
		['a lowercase fare class', { fareClass: 'q' }],
		['a two-letter fare class', { fareClass: 'QQ' }],
		['a fractional price', { priceCents: 12.5 }],
		['a negative price', { priceCents: -1 }],
		['a price stored as text', { priceCents: 'abc' }],
		['a lowercase currency', { currency: 'usd' }],
		['a two-letter currency', { currency: 'US' }],
		['a fractional pqp', { pqp: 1.5 }],
		['a negative pqp', { pqp: -1 }],
		['a pqf of 2', { pqf: 2 }],
		['a pqf of -1', { pqf: -1 }],
		['a flown mileage of 0', { flownMiles: 0 }],
		['a negative flown mileage', { flownMiles: -5 }],
		['a fractional flown mileage', { flownMiles: 10.5 }],
		['a flight number of 0', { flightNumber: 0 }],
		['a flight number of 10000', { flightNumber: 10000 }],
		['a negative flight number', { flightNumber: -1 }],
		['a fractional flight number', { flightNumber: 12.5 }],
		['a flight number stored as text', { flightNumber: 'abc' }],
		['a flight number that only starts with digits', { flightNumber: '12abc' }]
	];

	const insert = `INSERT INTO flights (departure_date, origin, destination, operating_carrier,
		marketing_carrier, flight_number, cabin, fare_class, price_cents, currency, pqp, pqf,
		flown_miles)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

	/** Inserts a row with D1's own prepare, bind and run, so no code under test can tidy it up. */
	async function insertRow(overrides: RawRow) {
		const row = {
			...sample,
			operatingCarrier: 'UA',
			marketingCarrier: 'UA',
			currency: 'USD',
			pqf: 1,
			...overrides
		} as Record<string, string | number | null>;
		return db
			.prepare(insert)
			.bind(
				row.departureDate,
				row.origin,
				row.destination,
				row.operatingCarrier,
				row.marketingCarrier,
				row.flightNumber,
				row.cabin,
				row.fareClass,
				row.priceCents,
				row.currency,
				row.pqp,
				row.pqf,
				row.flownMiles
			)
			.run();
	}

	it('accepts the sample row, so each refusal below is caused by its own change', async () => {
		expect((await insertRow({})).meta.changes).toBe(1);
	});

	it.each(rejected)('refuses %s', async (_name, overrides) => {
		await expect(insertRow(overrides)).rejects.toThrow(/constraint/i);
	});

	it('accepts digit carriers, a null flown mileage and a zero price', async () => {
		const result = await insertRow({
			operatingCarrier: '9W',
			marketingCarrier: '3U',
			flownMiles: null,
			priceCents: 0
		});
		expect(result.meta.changes).toBe(1);
	});

	it.each([1, 9999, null])('accepts the flight number %s', async (flightNumber) => {
		expect((await insertRow({ flightNumber })).meta.changes).toBe(1);
	});

	it('stores the text "12" as the integer 12, because the column has integer affinity', async () => {
		// A text value that SQLite can convert to an integer without loss, such as '12', ' 12', '0012',
		// '12.0' or '1e1', is converted before the CHECK runs, so the constraint cannot refuse it. The
		// form and the code bind numbers, so this never arises.
		await insertRow({ flightNumber: '12' });
		const row = await db
			.prepare('SELECT flight_number, typeof(flight_number) AS kind FROM flights')
			.first();
		expect(row).toEqual({ flight_number: 12, kind: 'integer' });
	});

	it('leaves the flight number NULL for an insert that does not name the column', async () => {
		// This is how the code deployed before this migration writes a flight.
		await db
			.prepare(
				`INSERT INTO flights (departure_date, origin, destination, operating_carrier,
				marketing_carrier, cabin, fare_class, price_cents, pqp, pqf)
				VALUES ('2199-11-30', 'ZZA', 'ZZB', 'UA', 'UA', 'economy', 'Q', 100, 5, 0)`
			)
			.run();
		const row = await db
			.prepare('SELECT flight_number FROM flights')
			.first<{ flight_number: number | null }>();
		expect(row?.flight_number).toBeNull();
	});

	it('defaults the currency to USD', async () => {
		await db
			.prepare(
				`INSERT INTO flights (departure_date, origin, destination, operating_carrier,
				marketing_carrier, cabin, fare_class, price_cents, pqp, pqf)
				VALUES ('2199-11-30', 'ZZA', 'ZZB', 'ZQ', 'Z9', 'economy', 'Q', 100, 5, 0)`
			)
			.run();
		const row = await db.prepare('SELECT currency FROM flights').first<{ currency: string }>();
		expect(row?.currency).toBe('USD');
	});

	it('refuses a row with a required column missing', async () => {
		await expect(
			db.prepare("INSERT INTO flights (departure_date) VALUES ('2199-11-30')").run()
		).rejects.toThrow(/constraint/i);
	});
});
