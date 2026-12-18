// Tests migration 0009, which rebuilds the flights table so that its cabin CHECK accepts `premium_plus`,
// against real D1 and the real migration file, applied to schema version 8. Every value is fictional:
// made-up airports on dates far in the past or the future.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { readBackupContent } from './backup.ts';
import { readExport } from './export.ts';
import { getFlight, listFlights } from './flights.ts';
import { startTestDb, type TestDb } from './test-support/miniflare-d1.ts';

let testDb: TestDb | undefined;
let db: D1Database;

beforeAll(async () => {
	testDb = await startTestDb();
	db = testDb.db;
});

beforeEach(async () => {
	// Every test starts at version 8, and applies 0009 itself when it needs to.
	await testDb?.reset(8);
});

afterAll(async () => {
	await testDb?.dispose();
});

// The statements of the code deployed while the deploy workflow applies this migration, word for word
// as `src/lib/server/flights.ts` and `src/lib/server/years.ts` at commit 53d452d build them, captured by
// running that file's functions against a database that records each SQL text. `git show
// 53d452d:src/lib/server/flights.ts` shows the source to check them against. They MUST NOT be changed
// to follow today's code.
const V105_SQL = {
	list: 'SELECT uuid, departure_date, origin, destination, flight_number, cabin, fare_class, price_cents, currency, pqp, pqf, flown_miles FROM flights ORDER BY departure_date DESC, created_at DESC, rowid DESC',
	get: 'SELECT uuid, departure_date, origin, destination, flight_number, cabin, fare_class, price_cents, currency, pqp, pqf, flown_miles FROM flights WHERE uuid = ?',
	insert:
		'INSERT INTO flights (uuid, departure_date, origin, destination, flight_number, cabin, fare_class, price_cents, pqp, pqf, flown_miles) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
	update:
		"UPDATE flights SET departure_date = ?, origin = ?, destination = ?, flight_number = ?, cabin = ?, fare_class = ?, price_cents = ?, pqp = ?, pqf = ?, flown_miles = ?, updated_at = datetime('now') WHERE uuid = ?",
	delete: 'DELETE FROM flights WHERE uuid = ?',
	savedDuplicates:
		"SELECT CAST(j.key AS INTEGER) AS idx, f.uuid AS uuid FROM json_each(?1) AS j JOIN flights AS f ON f.departure_date = json_extract(j.value, '$.departure_date') AND f.flight_number = json_extract(j.value, '$.flight_number') AND f.origin = json_extract(j.value, '$.origin') AND f.destination = json_extract(j.value, '$.destination') ORDER BY idx, f.created_at, f.uuid",
	importInsert:
		"INSERT INTO flights (uuid, departure_date, origin, destination, flight_number, cabin, fare_class, price_cents, pqp, pqf, flown_miles) SELECT CASE WHEN EXISTS (SELECT 1 FROM flights AS f WHERE f.departure_date = json_extract(j.value, '$.departure_date') AND f.flight_number = json_extract(j.value, '$.flight_number') AND f.origin = json_extract(j.value, '$.origin') AND f.destination = json_extract(j.value, '$.destination')) THEN NULL ELSE json_extract(j.value, '$.uuid') END, json_extract(j.value, '$.departure_date'), json_extract(j.value, '$.origin'), json_extract(j.value, '$.destination'), json_extract(j.value, '$.flight_number'), json_extract(j.value, '$.cabin'), json_extract(j.value, '$.fare_class'), json_extract(j.value, '$.price_cents'), json_extract(j.value, '$.pqp'), json_extract(j.value, '$.pqf'), json_extract(j.value, '$.flown_miles') FROM json_each(?1) AS j ORDER BY j.key",
	updateConflicts:
		"SELECT CAST(j.key AS INTEGER) AS idx FROM json_each(?1) AS j WHERE NOT EXISTS (SELECT 1 FROM flights AS f WHERE f.uuid = json_extract(j.value, '$.id') AND f.pqp = json_extract(j.value, '$.previous_pqp') AND f.pqf = json_extract(j.value, '$.previous_pqf')) ORDER BY idx",
	updateGuard:
		"INSERT INTO flights (uuid) SELECT NULL FROM json_each(?1) AS j WHERE NOT EXISTS (SELECT 1 FROM flights AS f WHERE f.uuid = json_extract(j.value, '$.id') AND f.pqp = json_extract(j.value, '$.previous_pqp') AND f.pqf = json_extract(j.value, '$.previous_pqf'))",
	updatePqp:
		"UPDATE flights SET pqp = (SELECT json_extract(j.value, '$.pqp') FROM json_each(?1) AS j WHERE json_extract(j.value, '$.id') = flights.uuid), pqf = (SELECT json_extract(j.value, '$.pqf') FROM json_each(?1) AS j WHERE json_extract(j.value, '$.id') = flights.uuid), updated_at = datetime('now') WHERE uuid IN (SELECT json_extract(value, '$.id') FROM json_each(?1))",
	readByIds:
		'SELECT uuid, departure_date, origin, destination, flight_number, cabin, fare_class, price_cents, currency, pqp, pqf, flown_miles FROM flights WHERE uuid IN (SELECT value FROM json_each(?1))',
	years: 'SELECT departure_date, origin, destination, cabin, pqp, pqf FROM flights'
} as const;

const ECONOMY = '10000000-0000-4000-8000-000000000001';
const ECONOMY_PLUS = '20000000-0000-4000-9000-000000000002';
const POLARIS = '30000000-0000-4000-a000-000000000003';
const FIRST = '40000000-0000-4000-b000-000000000004';
const NO_CABIN = '50000000-0000-4000-8000-000000000005';
const REMOVED = '60000000-0000-4000-8000-000000000006';
const SAME_SECOND = '70000000-0000-4000-8000-000000000007';

type Values = Record<string, string | number | null>;

function insertRow(uuid: string, values: Values): D1PreparedStatement {
	const columns = ['uuid', ...Object.keys(values)];
	return db
		.prepare(
			`INSERT INTO flights (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`
		)
		.bind(uuid, ...Object.values(values));
}

/** A row with every column filled, all with values other than the defaults. */
const full: Values = {
	departure_date: '2099-03-04',
	origin: 'NRT',
	destination: 'CDG',
	operating_carrier: 'Z9',
	marketing_carrier: 'ZQ',
	flight_number: 4321,
	cabin: 'economy',
	fare_class: 'Y',
	price_cents: 12345,
	currency: 'EUR',
	pqp: 678,
	pqf: 1,
	flown_miles: 910,
	created_at: '2099-01-02 03:04:05',
	updated_at: '2099-02-03 04:05:06'
};

/** The same, with every column that can be null set to null. */
const sparse: Values = {
	...full,
	operating_carrier: null,
	marketing_carrier: null,
	flight_number: null,
	cabin: null,
	fare_class: null,
	price_cents: null,
	currency: null,
	pqp: 0,
	pqf: 0,
	flown_miles: null
};

/**
 * Fills the version 8 table with fictional rows of each of the four cabins it accepts and of none,
 * some with every column filled and some with every nullable one null, and leaves a gap in the
 * rowids, so that a rebuild that numbers the rows again shows. Two rows share a date and a time
 * saved, so that the list orders them by rowid.
 */
async function insertVersion8Rows(): Promise<void> {
	await db.batch([
		insertRow(ECONOMY, full),
		insertRow(REMOVED, { ...full, departure_date: '2099-03-05' }),
		insertRow(ECONOMY_PLUS, {
			...sparse,
			cabin: 'premium_economy',
			departure_date: '1901-05-06',
			created_at: '1901-05-07 00:00:01',
			updated_at: '1901-05-07 00:00:01'
		}),
		insertRow(POLARIS, { ...full, cabin: 'business', fare_class: 'J', flown_miles: 1 }),
		insertRow(FIRST, {
			...sparse,
			cabin: 'first',
			flight_number: 9999,
			fare_class: 'F',
			price_cents: 0
		}),
		insertRow(NO_CABIN, sparse),
		// The same date and second as four rows before it, so only the rowid orders them.
		insertRow(SAME_SECOND, { ...full, flight_number: 1 })
	]);
	await db.prepare('DELETE FROM flights WHERE uuid = ?').bind(REMOVED).run();
}

/** Every row with its rowid and every column, with the type of each value, in rowid order. */
async function rowsWithRowid(): Promise<Record<string, unknown>[]> {
	const { results } = await db
		.prepare('SELECT rowid AS rid, * FROM flights ORDER BY rowid')
		.all<Record<string, unknown>>();
	return results.map((row) =>
		Object.fromEntries(
			Object.entries(row).flatMap(([key, value]) => [
				[key, value],
				[`typeof ${key}`, value === null ? 'null' : typeof value]
			])
		)
	);
}

async function schemaVersion(): Promise<number | undefined> {
	const row = await db
		.prepare('SELECT version FROM schema_version ORDER BY version DESC LIMIT 1')
		.first<{ version: number }>();
	return row?.version;
}

/** Every schema object but SQLite's own and D1's, each with its type, name, table and SQL. */
async function schemaObjects(): Promise<Record<string, unknown>[]> {
	const { results } = await db
		.prepare(
			"SELECT type, name, tbl_name, sql FROM sqlite_master WHERE name NOT LIKE '_cf_%' ORDER BY type, name"
		)
		.all<Record<string, unknown>>();
	return results;
}

async function columns(): Promise<Record<string, unknown>[]> {
	return (await db.prepare("SELECT * FROM pragma_table_info('flights')").all()).results;
}

const OLD_CHECK = "cabin IN ('economy', 'premium_economy', 'business', 'first'))";
const NEW_CHECK = "cabin IN ('economy', 'premium_economy', 'business', 'first', 'premium_plus'))";

describe('migration 0009, on schema version 8', () => {
	it('keeps every row of each cabin and of none, every value, its type and its rowid', async () => {
		await insertVersion8Rows();
		const before = await rowsWithRowid();
		expect(before.map((row) => row.uuid)).toEqual([
			ECONOMY,
			ECONOMY_PLUS,
			POLARIS,
			FIRST,
			NO_CABIN,
			SAME_SECOND
		]);
		expect(before.map((row) => row.rid)).toEqual([1, 3, 4, 5, 6, 7]);
		expect(await schemaVersion()).toBe(8);
		await testDb!.applyMigration(9);
		expect(await rowsWithRowid()).toEqual(before);
		expect(await schemaVersion()).toBe(9);
	});

	it('keeps the order of the flight list, rows saved in one second included', async () => {
		await insertVersion8Rows();
		const before = (await db.prepare(V105_SQL.list).all()).results;
		await testDb!.applyMigration(9);
		expect((await db.prepare(V105_SQL.list).all()).results).toEqual(before);
		// Five rows share a date and a second, so the rowid alone orders them, the newest first.
		expect(before.map((row) => (row as { uuid: string }).uuid)).toEqual([
			SAME_SECOND,
			NO_CABIN,
			FIRST,
			POLARIS,
			ECONOMY,
			ECONOMY_PLUS
		]);
	});

	it('changes the table only in its cabin CHECK, and keeps every other schema object', async () => {
		const before = await schemaObjects();
		const columnsBefore = await columns();
		const flights = before.find((object) => object.name === 'flights');
		expect(flights?.sql).toContain(OLD_CHECK);
		await testDb!.applyMigration(9);
		expect(await schemaObjects()).toEqual(
			before.map((object) =>
				object.name === 'flights'
					? { ...object, sql: String(object.sql).replace(OLD_CHECK, NEW_CHECK) }
					: object
			)
		);
		expect(await columns()).toEqual(columnsBefore);
	});

	it('applies to an empty table', async () => {
		await testDb!.applyMigration(9);
		expect(await rowsWithRowid()).toEqual([]);
		expect(await schemaVersion()).toBe(9);
	});

	it('changes nothing when it fails, because the file runs as one batch', async () => {
		// A version 9 row already present makes the last statement fail, after the copy and the rename.
		await insertVersion8Rows();
		await db.prepare('INSERT INTO schema_version (version) VALUES (9)').run();
		const rows = await rowsWithRowid();
		const objects = await schemaObjects();
		await expect(testDb!.applyMigration(9)).rejects.toThrow(/UNIQUE/);
		expect(await rowsWithRowid()).toEqual(rows);
		expect(await schemaObjects()).toEqual(objects);
	});
});

describe('the rebuilt table', () => {
	beforeEach(async () => {
		await testDb!.applyMigration(9);
	});

	const cabinOf = (cabin: string | number | null) => insertRow(ECONOMY, { ...full, cabin }).run();

	it.each(['economy', 'premium_economy', 'premium_plus', 'business', 'first', null])(
		'accepts the cabin %s',
		async (cabin) => {
			await cabinOf(cabin);
			expect(await db.prepare('SELECT cabin FROM flights').first()).toEqual({ cabin });
		}
	);

	it.each(['coach', 'Premium_plus', 'premium plus', 'premium', '', 5])(
		'still refuses the cabin %s',
		async (cabin) => {
			await expect(cabinOf(cabin)).rejects.toThrow(/constraint/i);
		}
	);

	it.each([
		['a null uuid', { uuid: null }],
		['an upper-case uuid', { uuid: POLARIS.toUpperCase() }],
		['a destination equal to the origin', { destination: 'NRT' }],
		['a lowercase fare class', { fare_class: 'y' }],
		['a negative price', { price_cents: -1 }],
		['a fractional PQP', { pqp: 1.5 }],
		['a PQF of 2', { pqf: 2 }],
		['no flown miles but 0', { flown_miles: 0 }],
		['a flight number of 10000', { flight_number: 10000 }],
		['a lower-case currency', { currency: 'eur' }],
		['a three-letter carrier', { operating_carrier: 'UAL' }]
	])('still refuses %s', async (_, values: Values) => {
		const { uuid = ECONOMY, ...rest } = values;
		await expect(insertRow(uuid as string, { ...full, ...rest }).run()).rejects.toThrow(
			/constraint/i
		);
	});

	it('refuses a second flight with the same uuid', async () => {
		await cabinOf('first');
		await expect(cabinOf('first')).rejects.toThrow(/UNIQUE/);
	});

	it('fills the defaults of a row that names none of their columns', async () => {
		await db
			.prepare(
				'INSERT INTO flights (uuid, departure_date, origin, destination, pqp, pqf) VALUES (?, ?, ?, ?, ?, ?)'
			)
			.bind(ECONOMY, '2099-03-04', 'NRT', 'CDG', 1, 0)
			.run();
		const row = await db
			.prepare(
				'SELECT operating_carrier, marketing_carrier, currency, created_at = updated_at AS same, created_at IS datetime(created_at) AS stamped FROM flights'
			)
			.first();
		expect(row).toEqual({
			operating_carrier: 'UA',
			marketing_carrier: 'UA',
			currency: 'USD',
			same: 1,
			stamped: 1
		});
	});
});

describe('the code already deployed, run against schema version 9', () => {
	beforeEach(async () => {
		await insertVersion8Rows();
		await testDb!.applyMigration(9);
	});

	const NEW = '80000000-0000-4000-8000-000000000008';
	const params = (date: string, cabin: string | null) => [
		date,
		'SYD',
		'GRU',
		77,
		cabin,
		'Z',
		500,
		12,
		1,
		null
	];

	it('adds, lists, reads, edits and deletes a flight', async () => {
		await db
			.prepare(V105_SQL.insert)
			.bind(NEW, ...params('2101-01-01', 'first'))
			.run();
		const listed = (await db.prepare(V105_SQL.list).all<{ uuid: string }>()).results;
		expect(listed.map((row) => row.uuid)).toEqual([
			NEW,
			SAME_SECOND,
			NO_CABIN,
			FIRST,
			POLARIS,
			ECONOMY,
			ECONOMY_PLUS
		]);
		expect(await db.prepare(V105_SQL.get).bind(NEW).first()).toMatchObject({
			uuid: NEW,
			cabin: 'first',
			currency: 'USD'
		});
		const updated = await db
			.prepare(V105_SQL.update)
			.bind(...params('2101-01-02', 'business'), NEW)
			.run();
		expect(updated.meta.changes).toBe(1);
		expect(await db.prepare(V105_SQL.get).bind(NEW).first()).toMatchObject({
			departure_date: '2101-01-02',
			cabin: 'business'
		});
		expect((await db.prepare(V105_SQL.delete).bind(NEW).run()).meta.changes).toBe(1);
		expect(await db.prepare(V105_SQL.get).bind(NEW).first()).toBeNull();
	});

	it('reads, edits and deletes a flight saved before the migration', async () => {
		expect(await db.prepare(V105_SQL.get).bind(ECONOMY_PLUS).first()).toMatchObject({
			cabin: 'premium_economy',
			flight_number: null,
			currency: null
		});
		const updated = await db
			.prepare(V105_SQL.update)
			.bind(...params('1901-05-06', 'premium_economy'), ECONOMY_PLUS)
			.run();
		expect(updated.meta.changes).toBe(1);
		expect((await db.prepare(V105_SQL.delete).bind(ECONOMY_PLUS).run()).meta.changes).toBe(1);
	});

	it('imports flights, and its guard still refuses one already saved', async () => {
		const rows = (uuid: string | null) =>
			JSON.stringify([
				{
					uuid,
					departure_date: '2101-02-03',
					origin: 'JNB',
					destination: 'MEL',
					flight_number: 88,
					cabin: 'premium_economy',
					fare_class: 'W',
					price_cents: 100,
					pqp: 5,
					pqf: 0,
					flown_miles: null
				}
			]);
		const importBatch = () =>
			db.batch([
				db.prepare(V105_SQL.importInsert).bind(rows(NEW)),
				db.prepare(V105_SQL.readByIds).bind(JSON.stringify([NEW]))
			]);
		expect((await db.prepare(V105_SQL.savedDuplicates).bind(rows(null)).all()).results).toEqual([]);
		const [, read] = await importBatch();
		expect(read.results).toMatchObject([{ uuid: NEW, cabin: 'premium_economy' }]);
		expect((await db.prepare(V105_SQL.savedDuplicates).bind(rows(null)).all()).results).toEqual([
			{ idx: 0, uuid: NEW }
		]);
		await db.prepare(V105_SQL.delete).bind(NEW).run();
		await importBatch();
		await expect(importBatch()).rejects.toThrow(/NOT NULL|UNIQUE/);
	});

	it('corrects the PQP of a saved flight, and its guard refuses a stale correction', async () => {
		const update = (previousPqp: number) =>
			JSON.stringify([
				{ id: POLARIS, pqp: 700, pqf: 1, previous_pqp: previousPqp, previous_pqf: 1 }
			]);
		expect((await db.prepare(V105_SQL.updateConflicts).bind(update(678)).all()).results).toEqual(
			[]
		);
		await db.batch([
			db.prepare(V105_SQL.updateGuard).bind(update(678)),
			db.prepare(V105_SQL.updatePqp).bind(update(678))
		]);
		expect(await db.prepare(V105_SQL.get).bind(POLARIS).first()).toMatchObject({ pqp: 700 });
		await expect(
			db.batch([
				db.prepare(V105_SQL.updateGuard).bind(update(678)),
				db.prepare(V105_SQL.updatePqp).bind(update(678))
			])
		).rejects.toThrow(/NOT NULL/);
	});

	it('reads every flight for the years', async () => {
		const { results } = await db.prepare(V105_SQL.years).all<{ cabin: string | null }>();
		expect(results.map((row) => row.cabin).sort()).toEqual(
			['business', 'economy', 'economy', 'first', 'premium_economy', null].sort()
		);
	});
});

describe("today's code, on rows saved before migration 0009", () => {
	// Today's code needs the newest schema, so the migrations after this one are applied too.
	beforeEach(async () => {
		await insertVersion8Rows();
		await testDb!.applyMigration(9);
		await testDb!.applyMigrationsAfter(9);
	});

	it('reads the flights saved before the migration with their cabins', async () => {
		const cabins = Object.fromEntries(
			(await listFlights(db)).map((flight) => [flight.id, flight.cabin])
		);
		expect(cabins).toEqual({
			[ECONOMY]: 'economy',
			[ECONOMY_PLUS]: 'premium_economy',
			[POLARIS]: 'business',
			[FIRST]: 'first',
			[NO_CABIN]: null,
			[SAME_SECOND]: 'economy'
		});
	});

	it('reads a Premium Plus flight, and the export and the backup carry it', async () => {
		await db
			.prepare('UPDATE flights SET cabin = ? WHERE uuid = ?')
			.bind('premium_plus', FIRST)
			.run();
		expect(await getFlight(db, FIRST)).toMatchObject({ cabin: 'premium_plus' });
		const exported = await readExport(db, new Date(0));
		expect(exported.schemaVersion).toBe(10);
		expect(exported.flights.find((flight) => flight.id === FIRST)?.cabin).toBe('premium_plus');
		const content = await readBackupContent(db);
		expect(content.schemaVersion).toBe(10);
		const table = content.tables.find(({ name }) => name === 'flights');
		const cabin = table!.columns.indexOf('cabin');
		expect(table!.rows.map((row) => row[cabin])).toContain('premium_plus');
	});
});
