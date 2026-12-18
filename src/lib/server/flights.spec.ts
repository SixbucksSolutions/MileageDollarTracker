import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	createFlight,
	deleteFlight,
	findSavedDuplicates,
	findUpdateConflicts,
	getFlight,
	importFlights,
	listFlights,
	prepareFlightUpdates,
	readFlightsByIds,
	updateFlight,
	type FlightInput,
	type FlightUpdate
} from './flights.ts';
import { flightJson } from './flight-api.ts';
import { startTestDb, type TestDb } from './test-support/miniflare-d1.ts';

// Every value is fictional: made-up routes on dates far in the past or the future.
const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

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
	// The miles are never written from v1.07 (card #181), so a sample that round-trips has none.
	flownMiles: null
};

/**
 * A flight as a read gives it when it is on no ticket: its typed price, else an estimate of its PQP in
 * dollars, or no price at zero PQP.
 */
function priced<T extends { priceCents: number | null; pqp: number }>(flight: T) {
	// A typed price of zero counts as no price (card #181).
	const price =
		flight.priceCents !== null && flight.priceCents > 0
			? { cents: flight.priceCents, source: 'typed' }
			: flight.pqp > 0
				? { cents: flight.pqp * 100, source: 'estimate' }
				: null;
	return { ...flight, ticketId: null, price };
}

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
	it('record 11 as the newest schema version', async () => {
		const row = await db
			.prepare('SELECT version FROM schema_version ORDER BY version DESC LIMIT 1')
			.first<{ version: number }>();
		expect(row?.version).toBe(11);
	});
});

describe('createFlight and getFlight', () => {
	it('round-trips every field', async () => {
		const id = await createFlight(db, sample);
		expect(await getFlight(db, id)).toEqual(
			priced({ id, airline: 'UA', currency: 'USD', ...sample })
		);
	});

	it('round-trips a false pqf, a null flownMiles and every cabin', async () => {
		for (const cabin of [
			'economy',
			'premium_economy',
			'premium_plus',
			'business',
			'first'
		] as const) {
			const input = { ...sample, cabin, pqf: false, flownMiles: null };
			const id = await createFlight(db, input);
			expect(await getFlight(db, id)).toEqual(
				priced({ id, airline: 'UA', currency: 'USD', ...input })
			);
		}
	});

	it('never writes the flown miles: a new flight has none, and an edit keeps those saved before (card #181)', async () => {
		const id = await createFlight(db, { ...sample, flownMiles: 910 });
		expect((await getFlight(db, id))?.flownMiles).toBeNull();
		await db.prepare('UPDATE flights SET flown_miles = 4242 WHERE uuid = ?').bind(id).run();
		expect(await updateFlight(db, id, { ...sample, flownMiles: 1 })).toBe('done');
		expect((await getFlight(db, id))?.flownMiles).toBe(4242);
		expect(await updateFlight(db, id, { ...sample, flownMiles: null })).toBe('done');
		expect((await getFlight(db, id))?.flownMiles).toBe(4242);
	});

	it('stores a flownMiles left undefined as null', async () => {
		const input = { ...sample, flownMiles: undefined } as unknown as FlightInput;
		const id = await createFlight(db, input);
		expect(await getFlight(db, id)).toEqual(
			priced({
				id,
				airline: 'UA',
				currency: 'USD',
				...sample,
				flownMiles: null
			})
		);
	});

	it('round-trips a null flightNumber, and stores one left undefined as null', async () => {
		const nullId = await createFlight(db, { ...sample, flightNumber: null });
		expect(await getFlight(db, nullId)).toEqual(
			priced({
				id: nullId,
				airline: 'UA',
				currency: 'USD',
				...sample,
				flightNumber: null
			})
		);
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

	it('leaves the carrier and currency columns to their defaults, whatever the input carries', async () => {
		const sneaky = {
			...sample,
			operatingCarrier: 'ZZ',
			marketingCarrier: 'Z9',
			airline: 'ZQ',
			currency: 'EUR'
		} as unknown as FlightInput;
		const id = await createFlight(db, sneaky);
		const row = await db
			.prepare('SELECT operating_carrier, marketing_carrier, currency FROM flights WHERE uuid = ?')
			.bind(id)
			.first();
		expect(row).toEqual({ operating_carrier: 'UA', marketing_carrier: 'UA', currency: 'USD' });
		expect(await getFlight(db, id)).toMatchObject({ airline: 'UA', currency: 'USD' });
	});

	it('names no carrier column in any statement, and no currency column in a write', async () => {
		const sql: string[] = [];
		const recording = {
			prepare(text: string) {
				sql.push(text);
				return db.prepare(text);
			}
		} as unknown as D1Database;
		const id = await createFlight(recording, sample);
		await updateFlight(recording, id, sample);
		const writes = sql.length;
		await getFlight(recording, id);
		await listFlights(recording);
		await deleteFlight(recording, id);
		expect(writes).toBe(2);
		expect(sql).toHaveLength(5);
		for (const text of sql) expect(text).not.toMatch(/carrier/);
		for (const text of sql.slice(0, writes)) expect(text).not.toMatch(/currency/);
	});

	it('leaves the carrier and currency columns alone on an update', async () => {
		const id = await createFlight(db, sample);
		await db
			.prepare(
				"UPDATE flights SET operating_carrier = 'ZQ', marketing_carrier = 'Z9', currency = 'EUR' WHERE uuid = ?"
			)
			.bind(id)
			.run();
		const sneaky = { ...sample, currency: 'USD', airline: 'UA' } as unknown as FlightInput;
		expect(await updateFlight(db, id, sneaky)).toBe('done');
		const row = await db
			.prepare('SELECT operating_carrier, marketing_carrier, currency FROM flights WHERE uuid = ?')
			.bind(id)
			.first();
		expect(row).toEqual({ operating_carrier: 'ZQ', marketing_carrier: 'Z9', currency: 'EUR' });
	});

	it('reads the currency of a row saved before the currency was a constant', async () => {
		const id = await createFlight(db, sample);
		await db.prepare("UPDATE flights SET currency = 'EUR' WHERE uuid = ?").bind(id).run();
		expect((await getFlight(db, id))?.currency).toBe('EUR');
		expect((await listFlights(db))[0].currency).toBe('EUR');
	});

	it('reads a null currency as USD', async () => {
		const id = await createFlight(db, sample);
		await db.prepare('UPDATE flights SET currency = NULL WHERE uuid = ?').bind(id).run();
		expect((await getFlight(db, id))?.currency).toBe('USD');
		expect((await listFlights(db))[0].currency).toBe('USD');
	});

	it('reports the airline as UA, whatever the carrier columns hold', async () => {
		const id = await createFlight(db, sample);
		for (const carrier of ['ZQ', null]) {
			await db
				.prepare('UPDATE flights SET operating_carrier = ?, marketing_carrier = ? WHERE uuid = ?')
				.bind(carrier, carrier, id)
				.run();
			expect((await getFlight(db, id))?.airline).toBe('UA');
			expect((await listFlights(db))[0].airline).toBe('UA');
		}
	});

	it('stores pqf as 0 or 1 and money as an integer', async () => {
		const id = await createFlight(db, { ...sample, pqf: false });
		const row = await db
			.prepare(
				'SELECT pqf, typeof(pqf) AS pqf_type, typeof(price_cents) AS price_type FROM flights WHERE uuid = ?'
			)
			.bind(id)
			.first();
		expect(row).toMatchObject({ pqf: 0, pqf_type: 'integer', price_type: 'integer' });
	});

	it('returns a fresh lower-case UUIDv4 for every flight, and stores it in the uuid column', async () => {
		const ids = new Set<string>();
		for (let i = 0; i < 20; i++) {
			const id = await createFlight(db, sample);
			expect(id).toMatch(uuidV4);
			ids.add(id);
			const row = await db.prepare('SELECT uuid FROM flights WHERE uuid = ?').bind(id).first();
			expect(row).toEqual({ uuid: id });
		}
		expect(ids.size).toBe(20);
	});

	it('writes the uuid from crypto.randomUUID', async () => {
		const spy = vi
			.spyOn(crypto, 'randomUUID')
			.mockReturnValue('3f2b8c1e-9d4a-4e7b-8a6c-0b1d2e3f4a5b');
		try {
			expect(await createFlight(db, sample)).toBe('3f2b8c1e-9d4a-4e7b-8a6c-0b1d2e3f4a5b');
		} finally {
			spy.mockRestore();
		}
	});

	it('returns null for a missing id, and for the rowid of a saved flight', async () => {
		await createFlight(db, sample);
		expect(await getFlight(db, '3f2b8c1e-9d4a-4e7b-8a6c-0b1d2e3f4a5b')).toBeNull();
		const row = await db.prepare('SELECT rowid FROM flights').first<{ rowid: number }>();
		expect(await getFlight(db, String(row?.rowid))).toBeNull();
	});
});

describe('an unknown cabin, fare class and price', () => {
	const unknown: FlightInput = { ...sample, cabin: null, fareClass: null, priceCents: null };

	it('round-trips as null, each alone and all together', async () => {
		for (const input of [
			unknown,
			{ ...sample, cabin: null },
			{ ...sample, fareClass: null },
			{ ...sample, priceCents: null }
		]) {
			const id = await createFlight(db, input);
			const expected = priced({ id, airline: 'UA', currency: 'USD', ...input });
			expect(await getFlight(db, id)).toEqual(expected);
			expect((await listFlights(db)).find((flight) => flight.id === id)).toEqual(expected);
		}
	});

	it('round-trips with a null flight number and null flown miles as well', async () => {
		const input = { ...unknown, flightNumber: null, flownMiles: null };
		const id = await createFlight(db, input);
		expect(await getFlight(db, id)).toEqual(
			priced({ id, airline: 'UA', currency: 'USD', ...input })
		);
	});

	it('is stored as SQL NULL', async () => {
		const id = await createFlight(db, unknown);
		const row = await db
			.prepare(
				'SELECT typeof(cabin) AS cabin, typeof(fare_class) AS fare_class, typeof(price_cents) AS price_cents FROM flights WHERE uuid = ?'
			)
			.bind(id)
			.first();
		expect(row).toEqual({ cabin: 'null', fare_class: 'null', price_cents: 'null' });
	});

	it('stores each one left undefined as null', async () => {
		const input = {
			...sample,
			cabin: undefined,
			fareClass: undefined,
			priceCents: undefined
		} as unknown as FlightInput;
		const id = await createFlight(db, input);
		expect(await getFlight(db, id)).toEqual(
			priced({
				id,
				airline: 'UA',
				currency: 'USD',
				...unknown
			})
		);
	});

	it('is set by an update, and replaced by known values in the next one', async () => {
		const id = await createFlight(db, sample);
		expect(await updateFlight(db, id, unknown)).toBe('done');
		expect(await getFlight(db, id)).toEqual(
			priced({ id, airline: 'UA', currency: 'USD', ...unknown })
		);
		expect(await updateFlight(db, id, sample)).toBe('done');
		expect(await getFlight(db, id)).toEqual(
			priced({ id, airline: 'UA', currency: 'USD', ...sample })
		);
	});

	it('deletes like any other flight', async () => {
		const id = await createFlight(db, unknown);
		expect(await deleteFlight(db, id)).toBe('done');
		expect(await getFlight(db, id)).toBeNull();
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
	const markerId = '5151515a-bbbb-4ccc-8ddd-eeeeeeeeeeee';
	const distinctive = [
		marker.departureDate,
		marker.origin,
		marker.destination,
		marker.priceCents,
		marker.pqp,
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

	/** Sets a flight's created_at, which has a resolution of one second. */
	async function createdAt(id: string, value: string) {
		await db.prepare('UPDATE flights SET created_at = ? WHERE uuid = ?').bind(value, id).run();
	}

	it('orders by newest departure date, then newest added first', async () => {
		const oldest = await createFlight(db, { ...sample, departureDate: '1901-03-04' });
		const newest = await createFlight(db, { ...sample, departureDate: '2200-01-02' });
		// Two flights on one date, so only created_at tells them apart. The one added first has the
		// route that would sort second, so a route order would also show up as a failure.
		const addedFirst = await createFlight(db, { ...sample, origin: 'ZZC' });
		const addedSecond = await createFlight(db, { ...sample, origin: 'ZZA' });
		await createdAt(addedFirst, '2199-01-01 00:00:01');
		await createdAt(addedSecond, '2199-01-01 00:00:02');
		const flights = await listFlights(db);
		expect(flights.map((flight) => flight.id)).toEqual([newest, addedSecond, addedFirst, oldest]);
	});

	it('lists the flight with the later created_at first, whichever was saved first', async () => {
		const savedFirst = await createFlight(db, sample);
		const savedSecond = await createFlight(db, sample);
		await createdAt(savedFirst, '2199-01-01 00:00:09');
		await createdAt(savedSecond, '2199-01-01 00:00:01');
		const flights = await listFlights(db);
		expect(flights.map((flight) => flight.id)).toEqual([savedFirst, savedSecond]);
	});

	it('orders flights saved in the same second most recently saved first, whatever their uuids', async () => {
		// The uuids ascend in the order saved, so an order by uuid would list them oldest first.
		const ids = ['1', '2', '3'].map((n) => `00000000-0000-4000-8000-00000000000${n}`);
		for (const id of ids) {
			const created = await createFlight(db, sample);
			await db.prepare('UPDATE flights SET uuid = ? WHERE uuid = ?').bind(id, created).run();
			await createdAt(id, '2199-01-01 00:00:05');
		}
		const expected = [...ids].reverse();
		expect((await listFlights(db)).map((flight) => flight.id)).toEqual(expected);
		expect((await listFlights(db)).map((flight) => flight.id)).toEqual(expected);
	});

	it('lists the flights of one import, saved in the same second, later in the import first', async () => {
		const earlier = await createFlight(db, { ...sample, flightNumber: 9 });
		await createdAt(earlier, '2000-01-01 00:00:00');
		const imported = await importFlights(
			db,
			Array.from({ length: 5 }, (_, i) => ({ ...sample, flightNumber: i + 1 }))
		);
		if (!imported.ok) throw new Error('The import was refused.');
		const listed = await listFlights(db);
		expect(listed.map((flight) => flight.id)).toEqual([
			...imported.flights.map((flight) => flight.id).reverse(),
			earlier
		]);
		expect(listed.map((flight) => flight.flightNumber)).toEqual([5, 4, 3, 2, 1, 9]);
	});

	it('returns no integer key from any read', async () => {
		await createFlight(db, sample);
		for (const flight of await listFlights(db)) {
			expect(typeof flight.id).toBe('string');
			expect(Object.keys(flight)).not.toContain('uuid');
		}
	});
});

describe('updateFlight', () => {
	it('replaces every field and returns done', async () => {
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
		expect(await updateFlight(db, id, changed)).toBe('done');
		expect(await getFlight(db, id)).toEqual(
			priced({ id, airline: 'UA', currency: 'USD', ...changed })
		);
	});

	it('changes updated_at and leaves created_at alone', async () => {
		const id = await createFlight(db, sample);
		await db
			.prepare(
				"UPDATE flights SET created_at = '1901-01-01 00:00:00', updated_at = '1901-01-01 00:00:00' WHERE uuid = ?"
			)
			.bind(id)
			.run();
		await updateFlight(db, id, { ...sample, pqp: 1 });
		const row = await db
			.prepare('SELECT created_at, updated_at FROM flights WHERE uuid = ?')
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

	it('returns not-found for a missing id, and for the rowid of a saved flight', async () => {
		expect(await updateFlight(db, '3f2b8c1e-9d4a-4e7b-8a6c-0b1d2e3f4a5b', sample)).toBe(
			'not-found'
		);
		await createFlight(db, sample);
		const row = await db.prepare('SELECT rowid FROM flights').first<{ rowid: number }>();
		expect(await updateFlight(db, String(row?.rowid), { ...sample, pqp: 1 })).toBe('not-found');
	});

	it('never changes the flight’s uuid', async () => {
		const id = await createFlight(db, sample);
		await updateFlight(db, id, { ...sample, pqp: 1 });
		await updateFlight(db, id, { ...sample, origin: 'ZZC' });
		const rows = await db.prepare('SELECT uuid FROM flights').all<{ uuid: string }>();
		expect(rows.results).toEqual([{ uuid: id }]);
	});

	it('throws when the new values break a constraint, and keeps the old row', async () => {
		const id = await createFlight(db, sample);
		await expect(updateFlight(db, id, { ...sample, destination: sample.origin })).rejects.toThrow();
		expect(await getFlight(db, id)).toEqual(
			priced({ id, airline: 'UA', currency: 'USD', ...sample })
		);
	});
});

describe('deleteFlight', () => {
	it('deletes the flight and returns done', async () => {
		const id = await createFlight(db, sample);
		const other = await createFlight(db, sample);
		expect(await deleteFlight(db, id)).toBe('done');
		expect(await getFlight(db, id)).toBeNull();
		expect(await getFlight(db, other)).not.toBeNull();
	});

	it('returns not-found for a missing id, and for one already deleted', async () => {
		expect(await deleteFlight(db, '3f2b8c1e-9d4a-4e7b-8a6c-0b1d2e3f4a5b')).toBe('not-found');
		const id = await createFlight(db, sample);
		await deleteFlight(db, id);
		expect(await deleteFlight(db, id)).toBe('not-found');
	});
});

describe('the flights table constraints', () => {
	// The raw row still has both carrier columns and the currency column, which the app leaves to
	// their defaults.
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

	const insert = `INSERT INTO flights (uuid, departure_date, origin, destination, operating_carrier,
		marketing_carrier, flight_number, cabin, fare_class, price_cents, currency, pqp, pqf,
		flown_miles)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

	/**
	 * Inserts a row with D1's own prepare, bind and run, so no code under test can tidy it up. The
	 * row gets a fresh uuid, as every writer supplies one from migration 0005 on.
	 */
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
				crypto.randomUUID(),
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
		expect((await insertRow({})).meta.changes).toBeGreaterThanOrEqual(1);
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
		expect(result.meta.changes).toBeGreaterThanOrEqual(1);
	});

	it.each([1, 9999, null])('accepts the flight number %s', async (flightNumber) => {
		expect((await insertRow({ flightNumber })).meta.changes).toBeGreaterThanOrEqual(1);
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

	it('accepts a null cabin, fare class and price, alone and together', async () => {
		for (const overrides of [
			{ cabin: null },
			{ fareClass: null },
			{ priceCents: null },
			{ cabin: null, fareClass: null, priceCents: null }
		]) {
			expect((await insertRow(overrides)).meta.changes).toBe(1);
		}
	});

	it('accepts null carriers and a null currency', async () => {
		const result = await insertRow({
			operatingCarrier: null,
			marketingCarrier: null,
			currency: null
		});
		expect(result.meta.changes).toBe(1);
	});

	it('leaves the flight number NULL for an insert that does not name the column', async () => {
		await db
			.prepare(
				`INSERT INTO flights (uuid, departure_date, origin, destination, pqp, pqf)
				VALUES (?, '2199-11-30', 'ZZA', 'ZZB', 5, 0)`
			)
			.bind(crypto.randomUUID())
			.run();
		const row = await db
			.prepare('SELECT flight_number FROM flights')
			.first<{ flight_number: number | null }>();
		expect(row?.flight_number).toBeNull();
	});

	it('defaults the carriers to UA and the currency to USD, and the cabin, fare class and price to NULL', async () => {
		await db
			.prepare(
				`INSERT INTO flights (uuid, departure_date, origin, destination, pqp, pqf)
				VALUES (?, '2199-11-30', 'ZZA', 'ZZB', 5, 0)`
			)
			.bind(crypto.randomUUID())
			.run();
		const row = await db
			.prepare(
				'SELECT operating_carrier, marketing_carrier, currency, cabin, fare_class, price_cents FROM flights'
			)
			.first();
		expect(row).toEqual({
			operating_carrier: 'UA',
			marketing_carrier: 'UA',
			currency: 'USD',
			cabin: null,
			fare_class: null,
			price_cents: null
		});
	});

	it('refuses a row with a required column missing', async () => {
		await expect(
			db
				.prepare("INSERT INTO flights (uuid, departure_date) VALUES (?, '2199-11-30')")
				.bind(crypto.randomUUID())
				.run()
		).rejects.toThrow(/constraint/i);
	});

	it('refuses a row with no uuid, because no trigger fills it any more', async () => {
		await expect(
			db
				.prepare(
					`INSERT INTO flights (departure_date, origin, destination, pqp, pqf)
					VALUES ('2199-11-30', 'ZZA', 'ZZB', 5, 0)`
				)
				.run()
		).rejects.toThrow(/NOT NULL/);
	});
});

describe('importFlights and findSavedDuplicates', () => {
	// Fictional flights on one date and route, numbered from 1.
	const numbered = (count: number): FlightInput[] =>
		Array.from({ length: count }, (_, i) => ({ ...sample, flightNumber: i + 1 }));

	it('saves every flight and returns them in the order given, with every field', async () => {
		const inputs: FlightInput[] = [
			{ ...sample, flightNumber: 2, cabin: null, fareClass: null, priceCents: null },
			{
				...sample,
				flightNumber: 1,
				pqf: false,
				flownMiles: null,
				priceCents: Number.MAX_SAFE_INTEGER
			},
			{ ...sample, flightNumber: 3, departureDate: '1901-03-04', cabin: 'first', priceCents: 0 }
		];
		const result = await importFlights(db, inputs);
		if (!result.ok) throw new Error('The import was refused.');
		expect(result.flights).toHaveLength(3);
		result.flights.forEach((flight, i) => {
			expect(flight.id).toMatch(uuidV4);
			expect(flight).toEqual(
				priced({ ...inputs[i], id: flight.id, airline: 'UA', currency: 'USD' })
			);
		});
		for (const flight of result.flights) expect(await getFlight(db, flight.id)).toEqual(flight);
	});

	it('does nothing for no flights', async () => {
		expect(await importFlights(db, [])).toEqual({ ok: true, flights: [] });
		expect(await findSavedDuplicates(db, [])).toEqual([]);
		expect(await listFlights(db)).toEqual([]);
	});

	it('finds each flight that repeats a saved one, naming the earliest saved', async () => {
		const first = await createFlight(db, { ...sample, flightNumber: 2, pqp: 1 });
		const later = await createFlight(db, { ...sample, flightNumber: 2, pqp: 2 });
		// `created_at` has a resolution of one second, so the second one is moved a day later.
		await db
			.prepare("UPDATE flights SET created_at = datetime(created_at, '+1 day') WHERE uuid = ?")
			.bind(later)
			.run();
		// A saved flight with no number repeats nothing.
		await createFlight(db, { ...sample, flightNumber: null });
		// The airline is not compared, and the price and the cabin do not count.
		const found = await findSavedDuplicates(db, [
			...numbered(3),
			{ ...sample, flightNumber: 2, cabin: null, priceCents: null }
		]);
		expect(found).toEqual([
			{ index: 1, savedId: first },
			{ index: 3, savedId: first }
		]);
	});

	it('saves none when a flight was saved after the caller checked, and names it', async () => {
		// The caller's check found nothing, and then another request saved one of the flights.
		const inputs = numbered(5);
		expect(await findSavedDuplicates(db, inputs)).toEqual([]);
		const savedId = await createFlight(db, inputs[3]);
		expect(await importFlights(db, inputs)).toEqual({
			ok: false,
			duplicates: [{ index: 3, savedId }]
		});
		expect((await listFlights(db)).map((flight) => flight.id)).toEqual([savedId]);
	});

	it('throws the database’s error, and saves none, when a row breaks a constraint', async () => {
		const inputs = numbered(3);
		inputs[2] = { ...inputs[2], origin: 'zz' };
		await expect(importFlights(db, inputs)).rejects.toThrow(/CHECK constraint failed/);
		expect(await listFlights(db)).toEqual([]);
	});

	it('saves a thousand flights in one import', async () => {
		const result = await importFlights(db, numbered(1000));
		expect(result.ok && result.flights.map((flight) => flight.flightNumber)).toEqual(
			numbered(1000).map((input) => input.flightNumber)
		);
		expect(await listFlights(db)).toHaveLength(1000);
	});
});

describe('prepareFlightUpdates, findUpdateConflicts and readFlightsByIds (card #66)', () => {
	/** An update of a saved flight of `sample`'s PQP and PQF to the given values. */
	const correction = (id: string, pqp: number, pqf: boolean): FlightUpdate => ({
		id,
		pqp,
		pqf,
		previousPqp: sample.pqp,
		previousPqf: sample.pqf
	});

	it('prepares nothing for no updates, and finds no conflict', async () => {
		expect(prepareFlightUpdates(db, [])).toEqual([]);
		expect(await findUpdateConflicts(db, [])).toEqual([]);
		expect(await readFlightsByIds(db, [])).toEqual([]);
	});

	it('changes only the PQP, the PQF and updated_at of each flight named', async () => {
		const id = await createFlight(db, sample);
		const otherId = await createFlight(db, { ...sample, flightNumber: 1234, pqp: 5 });
		await db
			.prepare(
				"UPDATE flights SET created_at = '1901-01-01 00:00:00', updated_at = '1901-01-01 00:00:00'"
			)
			.run();
		await db.batch(prepareFlightUpdates(db, [correction(id, 700, false)]));
		expect(await getFlight(db, id)).toEqual(
			priced({
				id,
				airline: 'UA',
				currency: 'USD',
				...sample,
				pqp: 700,
				pqf: false
			})
		);
		const rows = await db
			.prepare('SELECT uuid, created_at, updated_at FROM flights')
			.all<{ uuid: string; created_at: string; updated_at: string }>();
		const byId = new Map(rows.results.map((row) => [row.uuid, row]));
		expect(byId.get(id)?.created_at).toBe('1901-01-01 00:00:00');
		expect(byId.get(id)?.updated_at).not.toBe('1901-01-01 00:00:00');
		expect(await getFlight(db, otherId)).toMatchObject({ pqp: 5, pqf: true });
		expect(byId.get(otherId)?.updated_at).toBe('1901-01-01 00:00:00');
	});

	it('applies each update to its own flight', async () => {
		const first = await createFlight(db, sample);
		const second = await createFlight(db, { ...sample, flightNumber: 1234 });
		await db.batch(
			prepareFlightUpdates(db, [correction(second, 2, true), correction(first, 1, false)])
		);
		expect(await readFlightsByIds(db, [first, second])).toMatchObject([
			{ id: first, pqp: 1, pqf: false },
			{ id: second, pqp: 2, pqf: true }
		]);
	});

	it.each<[string, Partial<FlightUpdate>]>([
		['a stale previousPqp', { previousPqp: sample.pqp + 1 }],
		['a stale previousPqf', { previousPqf: !sample.pqf }]
	])('finds %s a conflict, and its guard fails the batch and saves nothing', async (_, change) => {
		const id = await createFlight(db, sample);
		const otherId = await createFlight(db, { ...sample, flightNumber: 1234 });
		const updates = [correction(otherId, 1, true), { ...correction(id, 2, false), ...change }];
		expect(await findUpdateConflicts(db, updates)).toEqual([{ index: 1, id }]);
		await expect(db.batch(prepareFlightUpdates(db, updates))).rejects.toThrow(/NOT NULL/);
		expect(await listFlights(db)).toHaveLength(2);
		expect(await getFlight(db, id)).toMatchObject({ pqp: sample.pqp, pqf: sample.pqf });
		expect(await getFlight(db, otherId)).toMatchObject({ pqp: sample.pqp, pqf: sample.pqf });
	});

	it('finds a flight that is gone a conflict, and its guard fails the batch', async () => {
		const id = await createFlight(db, sample);
		const goneId = await createFlight(db, { ...sample, flightNumber: 1234 });
		await deleteFlight(db, goneId);
		const updates = [correction(goneId, 1, true), correction(id, 2, false)];
		expect(await findUpdateConflicts(db, updates)).toEqual([{ index: 0, id: goneId }]);
		await expect(db.batch(prepareFlightUpdates(db, updates))).rejects.toThrow(/NOT NULL/);
		expect(await listFlights(db)).toEqual([
			priced({ id, airline: 'UA', currency: 'USD', ...sample })
		]);
	});

	it('throws when a flight to read is missing', async () => {
		await expect(readFlightsByIds(db, [crypto.randomUUID()])).rejects.toThrow(/cannot be read/);
	});
});

describe('the price of each flight (card #178)', () => {
	// A fictional ticket of 300.01 US dollars, split over flights of 100 and 200 PQP.
	const TICKET = 'aaaaaaaa-0000-4000-8000-00000000000a';
	const first: FlightInput = {
		...sample,
		departureDate: '2199-05-01',
		flightNumber: 11,
		priceCents: null,
		pqp: 100
	};
	const second: FlightInput = { ...first, departureDate: '2199-05-02', flightNumber: 12, pqp: 200 };

	/** Saves `first` and `second` on a ticket, and a flight on none, and returns their ids. */
	async function saveTicket(): Promise<{ a: string; b: string; alone: string }> {
		const a = await createFlight(db, first);
		const b = await createFlight(db, second);
		const alone = await createFlight(db, { ...sample, priceCents: null, pqp: 250 });
		await db.batch([
			db.prepare('INSERT INTO tickets (uuid, airfare_cents) VALUES (?, ?)').bind(TICKET, 30001),
			db.prepare('UPDATE flights SET ticket_id = ? WHERE uuid IN (?, ?)').bind(TICKET, a, b)
		]);
		return { a, b, alone };
	}

	it("lists each flight of a ticket with its share, which add up to the ticket's airfare", async () => {
		const { a, b, alone } = await saveTicket();
		const byId = new Map((await listFlights(db)).map((flight) => [flight.id, flight]));
		expect(byId.get(a)).toMatchObject({
			ticketId: TICKET,
			priceCents: null,
			price: { cents: 10000, source: 'ticket' }
		});
		expect(byId.get(b)).toMatchObject({
			ticketId: TICKET,
			priceCents: null,
			price: { cents: 20001, source: 'ticket' }
		});
		expect(byId.get(alone)).toMatchObject({
			ticketId: null,
			price: { cents: 25000, source: 'estimate' }
		});
	});

	it('reads one flight of a ticket with its share, from all of its flights', async () => {
		const { a, b } = await saveTicket();
		expect((await getFlight(db, a))?.price).toEqual({ cents: 10000, source: 'ticket' });
		expect((await getFlight(db, b))?.price).toEqual({ cents: 20001, source: 'ticket' });
		expect((await readFlightsByIds(db, [b])).map((flight) => flight.price)).toEqual([
			{ cents: 20001, source: 'ticket' }
		]);
	});

	it('re-splits the ticket when the import corrects a PQP', async () => {
		const { a, b } = await saveTicket();
		await db.batch(
			prepareFlightUpdates(db, [
				{ id: a, pqp: 400, pqf: true, previousPqp: 100, previousPqf: true }
			])
		);
		const [corrected] = await readFlightsByIds(db, [a]);
		expect(corrected.price).toEqual({ cents: 20000, source: 'ticket' });
		expect((await getFlight(db, b))?.price).toEqual({ cents: 10001, source: 'ticket' });
		// The share is worked out on the read, and nothing is stored.
		const stored = await db
			.prepare('SELECT price_cents FROM flights WHERE uuid IN (?, ?)')
			.bind(a, b)
			.all();
		expect(stored.results).toEqual([{ price_cents: null }, { price_cents: null }]);
	});

	it('gives an imported flight its typed price, or an estimate from its PQP', async () => {
		const result = await importFlights(db, [
			{ ...sample, flightNumber: 1, priceCents: 4567 },
			{ ...sample, flightNumber: 2, priceCents: null, pqp: 89 },
			{ ...sample, flightNumber: 3, priceCents: null, pqp: 0 }
		]);
		if (!result.ok) throw new Error('The import was refused.');
		expect(result.flights.map((flight) => flight.price)).toEqual([
			{ cents: 4567, source: 'typed' },
			{ cents: 8900, source: 'estimate' },
			null
		]);
	});

	it('counts a typed price in another currency as no price', async () => {
		const id = await createFlight(db, { ...sample, priceCents: 4567, pqp: 12 });
		await db.prepare("UPDATE flights SET currency = 'EUR' WHERE uuid = ?").bind(id).run();
		expect(await getFlight(db, id)).toMatchObject({
			priceCents: 4567,
			currency: 'EUR',
			price: { cents: 1200, source: 'estimate' }
		});
	});

	it('reads a ticket_id whose ticket is not saved as no ticket', async () => {
		const id = await createFlight(db, { ...sample, priceCents: 4567 });
		await db.prepare('UPDATE flights SET ticket_id = ? WHERE uuid = ?').bind(TICKET, id).run();
		expect(await getFlight(db, id)).toMatchObject({
			ticketId: null,
			price: { cents: 4567, source: 'typed' }
		});
	});

	it("gives the API's JSON of a flight on a ticket its share as its price, and no estimate", async () => {
		const { a, alone } = await saveTicket();
		const json = flightJson((await getFlight(db, a))!);
		expect(json).toMatchObject({
			priceCents: 10000,
			currency: 'USD',
			estimatedPriceCents: null,
			ticketId: TICKET
		});
		expect(Object.keys(json)).not.toContain('price');
		expect(flightJson((await getFlight(db, alone))!)).toMatchObject({
			priceCents: null,
			estimatedPriceCents: 25000,
			ticketId: null
		});
	});

	it('refuses a price above zero for a flight on a ticket, and writes nothing (card #181)', async () => {
		const { a } = await saveTicket();
		expect(await updateFlight(db, a, { ...first, pqp: 7, priceCents: 1 })).toBe('on-ticket');
		expect(await getFlight(db, a)).toMatchObject({ pqp: 100, priceCents: null });
	});

	it('takes an edit of a flight on a ticket with no price, or a price of zero, and keeps it null', async () => {
		const { a } = await saveTicket();
		expect(await updateFlight(db, a, { ...first, pqp: 400 })).toBe('done');
		expect(await updateFlight(db, a, { ...first, pqp: 400, priceCents: 0 })).toBe('done');
		expect(await getFlight(db, a)).toMatchObject({
			pqp: 400,
			priceCents: null,
			price: { cents: 20000, source: 'ticket' }
		});
	});

	it('refuses to delete a flight on a ticket, and deletes it once its ticket is gone', async () => {
		const { a } = await saveTicket();
		expect(await deleteFlight(db, a)).toBe('on-ticket');
		expect(await getFlight(db, a)).not.toBeNull();
		await db.prepare('DELETE FROM tickets WHERE uuid = ?').bind(TICKET).run();
		// A ticket_id with no saved ticket counts as none.
		expect(await deleteFlight(db, a)).toBe('done');
	});

	it('takes a price for a flight whose ticket_id names no saved ticket', async () => {
		const id = await createFlight(db, { ...sample, priceCents: null });
		await db.prepare('UPDATE flights SET ticket_id = ? WHERE uuid = ?').bind(TICKET, id).run();
		expect(await updateFlight(db, id, { ...sample, priceCents: 4567 })).toBe('done');
		expect((await getFlight(db, id))?.price).toEqual({ cents: 4567, source: 'typed' });
	});
});
