// Tests migration 0005, which rebuilds the flights table, against real D1 and the real migration
// file. Every value is fictional: made-up routes on dates far in the past or the future.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { deleteFlight, getFlight, listFlights, updateFlight, type FlightInput } from './flights.ts';
import { startTestDb, type TestDb } from './test-support/miniflare-d1.ts';

let testDb: TestDb | undefined;
let db: D1Database;

beforeAll(async () => {
	testDb = await startTestDb();
	db = testDb.db;
});

beforeEach(async () => {
	// Every test starts at version 4, and applies 0005 itself when it needs to.
	await testDb?.reset(4);
});

afterAll(async () => {
	await testDb?.dispose();
});

// The statements the v0.02 code issues, word for word as `src/lib/server/flights.ts` at commit
// 0f4cbab builds them, captured by running that file's five functions against a database that
// records each SQL text. `git show 0f4cbab:src/lib/server/flights.ts` shows the source to check
// them against. That code is still deployed while the deploy workflow migrates the database, so it
// MUST keep working against the rebuilt table.
const v002 = {
	list: 'SELECT uuid, departure_date, origin, destination, operating_carrier, flight_number, cabin, fare_class, price_cents, currency, pqp, pqf, flown_miles FROM flights ORDER BY departure_date DESC, created_at DESC, uuid',
	get: 'SELECT uuid, departure_date, origin, destination, operating_carrier, flight_number, cabin, fare_class, price_cents, currency, pqp, pqf, flown_miles FROM flights WHERE uuid = ?',
	insert:
		'INSERT INTO flights (uuid, departure_date, origin, destination, operating_carrier, marketing_carrier, flight_number, cabin, fare_class, price_cents, currency, pqp, pqf, flown_miles) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
	update:
		"UPDATE flights SET departure_date = ?, origin = ?, destination = ?, operating_carrier = ?, marketing_carrier = ?, flight_number = ?, cabin = ?, fare_class = ?, price_cents = ?, currency = ?, pqp = ?, pqf = ?, flown_miles = ?, updated_at = datetime('now') WHERE uuid = ?",
	delete: 'DELETE FROM flights WHERE uuid = ?'
};

/** The values the v0.02 code binds after the uuid, in the column order of its insert and update. */
function v002Params(date: string, flightNumber: number | null): (string | number | null)[] {
	return [
		date,
		'ZZA',
		'ZZB',
		'UA',
		'UA',
		flightNumber,
		'business',
		'J',
		54321,
		'USD',
		321,
		1,
		2100
	];
}

const ROW_A = '3f2b8c1e-9d4a-4e7b-8a6c-0b1d2e3f4a5b';
const ROW_B = '0a1b2c3d-4e5f-4a7b-9c8d-e0f1a2b3c4d5';
const ROW_C = 'f0e1d2c3-b4a5-4697-a8b9-cadbecfd0e1f';
const ROW_D = '11111111-2222-4333-b444-555555555555';

/**
 * Fills the version 4 table with fictional rows of every kind the deployed app can hold: one the
 * v0.02 code wrote, one with no flight number, as a row saved before migration 0003 has, one with
 * no flown miles and an older currency, one with carriers other than UA, and one inserted with no
 * uuid, which the trigger of migration 0004 fills. Each gets its own timestamps.
 */
async function insertVersion4Rows(): Promise<void> {
	const insert = (uuid: string | null, values: Record<string, string | number | null>) => {
		const names = Object.keys(values);
		const columns = uuid === null ? names : ['uuid', ...names];
		const params = uuid === null ? Object.values(values) : [uuid, ...Object.values(values)];
		return db
			.prepare(
				`INSERT INTO flights (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`
			)
			.bind(...params);
	};
	const base = {
		departure_date: '2199-11-30',
		origin: 'ZZA',
		destination: 'ZZB',
		operating_carrier: 'UA',
		marketing_carrier: 'UA',
		flight_number: 4321,
		cabin: 'economy',
		fare_class: 'Y',
		price_cents: 12345,
		currency: 'USD',
		pqp: 678,
		pqf: 1,
		flown_miles: 910,
		created_at: '2199-12-01 10:00:00',
		updated_at: '2199-12-02 11:00:00'
	};
	await db.batch([
		insert(ROW_A, base),
		insert(ROW_B, {
			...base,
			departure_date: '1901-03-04',
			flight_number: null,
			cabin: 'first',
			fare_class: 'F',
			price_cents: 0,
			pqp: 0,
			pqf: 0,
			created_at: '1901-03-05 00:00:01',
			updated_at: '1901-03-05 00:00:01'
		}),
		insert(ROW_C, {
			...base,
			departure_date: '2200-01-02',
			cabin: 'premium_economy',
			fare_class: 'W',
			currency: 'EUR',
			flown_miles: null
		}),
		insert(ROW_D, {
			...base,
			operating_carrier: 'Z9',
			marketing_carrier: 'ZQ',
			flight_number: 9999,
			cabin: 'business',
			fare_class: 'Z'
		}),
		insert(null, { ...base, departure_date: '1902-02-02', flight_number: 1 })
	]);
}

/** Every row with every column but the integer id, which the rebuild drops, ordered by uuid. */
async function rowsWithoutId(): Promise<Record<string, unknown>[]> {
	const { results } = await db
		.prepare('SELECT * FROM flights ORDER BY uuid')
		.all<Record<string, unknown>>();
	return results.map((row) => {
		const rest = { ...row };
		delete rest.id;
		return rest;
	});
}

async function schemaVersion(): Promise<number | undefined> {
	const row = await db
		.prepare('SELECT version FROM schema_version ORDER BY version DESC LIMIT 1')
		.first<{ version: number }>();
	return row?.version;
}

/** The names of the schema objects of one type that belong to the flights table. */
async function objects(type: 'index' | 'trigger' | 'table'): Promise<string[]> {
	const { results } = await db
		.prepare(
			"SELECT name FROM sqlite_master WHERE type = ? AND tbl_name LIKE 'flights%' ORDER BY name"
		)
		.bind(type)
		.all<{ name: string }>();
	return results.map((row) => row.name);
}

describe('migration 0005, on a table that already has flights', () => {
	it('keeps every row, with its values, its uuid and its timestamps unchanged', async () => {
		await insertVersion4Rows();
		const before = await rowsWithoutId();
		expect(before).toHaveLength(5);
		expect(before.every((row) => typeof row.uuid === 'string')).toBe(true);
		await testDb!.applyMigration(5);
		expect(await rowsWithoutId()).toEqual(before);
	});

	it('keeps the row with no flight number', async () => {
		await insertVersion4Rows();
		await testDb!.applyMigration(5);
		const row = await db
			.prepare('SELECT flight_number, typeof(flight_number) AS kind FROM flights WHERE uuid = ?')
			.bind(ROW_B)
			.first();
		expect(row).toEqual({ flight_number: null, kind: 'null' });
	});

	it('keeps the type of every value', async () => {
		await insertVersion4Rows();
		const types =
			'SELECT typeof(uuid), typeof(flight_number), typeof(price_cents), typeof(pqp), typeof(pqf), typeof(flown_miles) FROM flights ORDER BY uuid';
		const before = await db.prepare(types).all();
		await testDb!.applyMigration(5);
		expect((await db.prepare(types).all()).results).toEqual(before.results);
	});

	it('records schema version 5', async () => {
		await testDb!.applyMigration(5);
		expect(await schemaVersion()).toBe(5);
	});

	it('applies to an empty table', async () => {
		await testDb!.applyMigration(5);
		expect(await rowsWithoutId()).toEqual([]);
		expect(await schemaVersion()).toBe(5);
	});

	it('changes nothing when a row cannot be copied, because the file runs as one batch', async () => {
		// Migration 0004's CHECK allows a NULL uuid, which the new primary key refuses. No deployed
		// code writes one, but if a row had one, the whole migration MUST fail and leave the old table.
		await insertVersion4Rows();
		await db.prepare('UPDATE flights SET uuid = NULL WHERE uuid = ?').bind(ROW_A).run();
		const before = await db.prepare('SELECT * FROM flights ORDER BY id').all();
		await expect(testDb!.applyMigration(5)).rejects.toThrow(/NOT NULL/);
		expect((await db.prepare('SELECT * FROM flights ORDER BY id').all()).results).toEqual(
			before.results
		);
		expect(await schemaVersion()).toBe(4);
		expect(await objects('table')).toEqual(['flights']);
		expect(await objects('trigger')).toEqual(['flights_fill_uuid']);
	});
});

describe('the rebuilt table', () => {
	beforeEach(async () => {
		await testDb!.applyMigration(5);
	});

	type Column = { name: string; notnull: number; dflt_value: string | null; pk: number };

	async function columns(): Promise<Column[]> {
		const { results } = await db
			.prepare('SELECT name, "notnull", dflt_value, pk FROM pragma_table_info(\'flights\')')
			.all<Column>();
		return results;
	}

	it('has uuid as its primary key, NOT NULL, and no integer id', async () => {
		const all = await columns();
		expect(all.filter((column) => column.pk > 0)).toEqual([
			{ name: 'uuid', notnull: 1, dflt_value: null, pk: 1 }
		]);
		expect(all.map((column) => column.name)).not.toContain('id');
	});

	it('makes cabin, fare class, price, the carriers and the currency nullable, with the defaults', async () => {
		const byName = Object.fromEntries((await columns()).map((column) => [column.name, column]));
		for (const name of ['cabin', 'fare_class', 'price_cents', 'flight_number', 'flown_miles']) {
			expect(byName[name]).toMatchObject({ notnull: 0, dflt_value: null });
		}
		expect(byName.operating_carrier).toMatchObject({ notnull: 0, dflt_value: "'UA'" });
		expect(byName.marketing_carrier).toMatchObject({ notnull: 0, dflt_value: "'UA'" });
		expect(byName.currency).toMatchObject({ notnull: 0, dflt_value: "'USD'" });
		for (const name of ['departure_date', 'origin', 'destination', 'pqp', 'pqf']) {
			expect(byName[name]).toMatchObject({ notnull: 1 });
		}
	});

	it('has no trigger, no index of its own and no leftover table', async () => {
		expect(await objects('trigger')).toEqual([]);
		expect(await objects('table')).toEqual(['flights']);
		// The primary key's own index is SQLite's, named sqlite_autoindex_..., and has no SQL.
		const { results } = await db
			.prepare(
				"SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'flights' AND sql IS NOT NULL"
			)
			.all();
		expect(results).toEqual([]);
	});

	const insert =
		'INSERT INTO flights (uuid, departure_date, origin, destination, cabin, fare_class, price_cents, pqp, pqf) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)';

	function row(overrides: Partial<Record<string, unknown>> = {}) {
		const values = {
			uuid: ROW_A,
			departureDate: '2199-11-30',
			origin: 'ZZA',
			destination: 'ZZB',
			cabin: 'economy',
			fareClass: 'Y',
			priceCents: 100,
			pqp: 5,
			pqf: 0,
			...overrides
		};
		return db.prepare(insert).bind(...Object.values(values));
	}

	it('accepts a null cabin, fare class and price', async () => {
		await row({ cabin: null, fareClass: null, priceCents: null }).run();
		const stored = await db.prepare('SELECT cabin, fare_class, price_cents FROM flights').first();
		expect(stored).toEqual({ cabin: null, fare_class: null, price_cents: null });
	});

	const refused: [string, Partial<Record<string, unknown>>][] = [
		['an unknown cabin', { cabin: 'coach' }],
		['a lowercase fare class', { fareClass: 'q' }],
		['a two-letter fare class', { fareClass: 'QQ' }],
		['a negative price', { priceCents: -1 }],
		['a fractional price', { priceCents: 12.5 }],
		['a price stored as text', { priceCents: 'abc' }],
		['a destination equal to the origin', { destination: 'ZZA' }],
		['a null pqp', { pqp: null }]
	];

	it.each(refused)('still refuses %s', async (_name, overrides) => {
		await expect(row(overrides).run()).rejects.toThrow(/constraint/i);
	});

	it('refuses a null uuid', async () => {
		await expect(row({ uuid: null }).run()).rejects.toThrow(/NOT NULL/);
	});

	it('refuses a second flight with the same uuid', async () => {
		await row().run();
		await expect(row({ departureDate: '2199-12-01' }).run()).rejects.toThrow(/UNIQUE/);
	});

	const badUuids: [string, string | number][] = [
		['upper case', '3F2B8C1E-9D4A-4E7B-8A6C-0B1D2E3F4A5B'],
		['a v7 UUID', '3f2b8c1e-9d4a-7e7b-8a6c-0b1d2e3f4a5b'],
		['a variant nibble of c', '3f2b8c1e-9d4a-4e7b-ca6c-0b1d2e3f4a5b'],
		['no hyphens', '3f2b8c1e9d4a4e7b8a6c0b1d2e3f4a5b'],
		['a trailing space', '3f2b8c1e-9d4a-4e7b-8a6c-0b1d2e3f4a5b '],
		['a non-hex digit', '3f2b8c1e-9d4a-4e7b-8a6c-0b1d2e3f4a5g'],
		['an embedded NUL after a valid UUID', '3f2b8c1e-9d4a-4e7b-8a6c-0b1d2e3f4a5b\0junk'],
		['the empty string', ''],
		['an integer', 5]
	];

	it.each(badUuids)('refuses a uuid with %s', async (_name, uuid) => {
		await expect(row({ uuid }).run()).rejects.toThrow(/constraint/i);
	});
});

describe('the v0.02 code, run against the rebuilt table', () => {
	beforeEach(async () => {
		await insertVersion4Rows();
		await testDb!.applyMigration(5);
	});

	const NEW = '5151515a-bbbb-4ccc-8ddd-eeeeeeeeeeee';

	it('inserts, lists, reads, updates and deletes a flight by its uuid', async () => {
		const inserted = await db
			.prepare(v002.insert)
			.bind(NEW, ...v002Params('2201-05-06', 4242))
			.run();
		expect(inserted.meta.changes).toBe(1);

		const listed = await db.prepare(v002.list).bind().all<{ uuid: string }>();
		expect(listed.results.map((flight) => flight.uuid)).toEqual([
			NEW,
			ROW_C,
			// ROW_A and ROW_D share a date and a created_at, so they are in uuid order.
			ROW_D,
			ROW_A,
			expect.any(String),
			ROW_B
		]);

		const read = await db.prepare(v002.get).bind(NEW).first();
		expect(read).toEqual({
			uuid: NEW,
			departure_date: '2201-05-06',
			origin: 'ZZA',
			destination: 'ZZB',
			operating_carrier: 'UA',
			flight_number: 4242,
			cabin: 'business',
			fare_class: 'J',
			price_cents: 54321,
			currency: 'USD',
			pqp: 321,
			pqf: 1,
			flown_miles: 2100
		});

		const updated = await db
			.prepare(v002.update)
			.bind(...v002Params('2201-05-07', 4243), NEW)
			.run();
		expect(updated.meta.changes).toBe(1);
		expect(await db.prepare(v002.get).bind(NEW).first()).toMatchObject({
			departure_date: '2201-05-07',
			flight_number: 4243
		});

		const deleted = await db.prepare(v002.delete).bind(NEW).run();
		expect(deleted.meta.changes).toBe(1);
		expect(await db.prepare(v002.get).bind(NEW).first()).toBeNull();
	});

	it('reads, updates and deletes a flight saved before the migration, one with no flight number included', async () => {
		expect(await db.prepare(v002.get).bind(ROW_B).first()).toMatchObject({
			uuid: ROW_B,
			flight_number: null,
			cabin: 'first'
		});
		const updated = await db
			.prepare(v002.update)
			.bind(...v002Params('1901-03-04', 77), ROW_B)
			.run();
		expect(updated.meta.changes).toBe(1);
		expect(await db.prepare(v002.get).bind(ROW_B).first()).toMatchObject({ flight_number: 77 });
		expect((await db.prepare(v002.delete).bind(ROW_B).run()).meta.changes).toBe(1);
	});

	it('answers a missing uuid with no row and no change, as before', async () => {
		const missing = '99999999-9999-4999-8999-999999999999';
		expect(await db.prepare(v002.get).bind(missing).first()).toBeNull();
		const updated = await db
			.prepare(v002.update)
			.bind(...v002Params('2199-01-01', 1), missing)
			.run();
		expect(updated.meta.changes).toBe(0);
		expect((await db.prepare(v002.delete).bind(missing).run()).meta.changes).toBe(0);
	});

	it('writes rows that the new code reads', async () => {
		await db
			.prepare(v002.insert)
			.bind(NEW, ...v002Params('2201-05-06', 4242))
			.run();
		// Today's code needs the newest schema, so the later migrations come first.
		await testDb!.applyMigrationsAfter(5);
		expect(await getFlight(db, NEW)).toEqual({
			id: NEW,
			departureDate: '2201-05-06',
			origin: 'ZZA',
			destination: 'ZZB',
			airline: 'UA',
			flightNumber: 4242,
			cabin: 'business',
			fareClass: 'J',
			priceCents: 54321,
			currency: 'USD',
			pqp: 321,
			pqf: true,
			flownMiles: 2100,
			ticketId: null,
			price: { cents: 54321, source: 'typed' }
		});
	});
});

describe('the new code, on flights saved before the migration', () => {
	// Today's code needs the newest schema, so the migrations after this one are applied too.
	beforeEach(async () => {
		await insertVersion4Rows();
		await testDb!.applyMigration(5);
		await testDb!.applyMigrationsAfter(5);
	});

	it('lists every one of them, the one with no flight number included', async () => {
		const flights = await listFlights(db);
		expect(flights).toHaveLength(5);
		expect(flights.find((flight) => flight.id === ROW_B)).toMatchObject({
			flightNumber: null,
			cabin: 'first',
			fareClass: 'F',
			priceCents: 0
		});
		expect(flights.find((flight) => flight.id === ROW_C)?.currency).toBe('EUR');
		expect(flights.find((flight) => flight.id === ROW_D)?.airline).toBe('UA');
	});

	it('edits and deletes one', async () => {
		const input: FlightInput = {
			departureDate: '1901-03-04',
			origin: 'ZZA',
			destination: 'ZZB',
			flightNumber: 12,
			cabin: null,
			fareClass: null,
			priceCents: null,
			pqp: 0,
			pqf: false,
			flownMiles: null
		};
		expect(await updateFlight(db, ROW_B, input)).toBe('done');
		expect(await getFlight(db, ROW_B)).toEqual({
			id: ROW_B,
			airline: 'UA',
			currency: 'USD',
			...input,
			// The flown miles are never written from v1.07 (card #181), so the saved ones stay.
			flownMiles: 910,
			ticketId: null,
			price: null
		});
		expect(await deleteFlight(db, ROW_B)).toBe('done');
		expect(await getFlight(db, ROW_B)).toBeNull();
		expect(await listFlights(db)).toHaveLength(4);
	});
});
