// Tests migration 0004, which adds the flight's uuid, against real D1 and the real migration file.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startTestDb, type TestDb } from './test-support/miniflare-d1.ts';

const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

let testDb: TestDb | undefined;
let db: D1Database;

beforeAll(async () => {
	testDb = await startTestDb();
	db = testDb.db;
});

beforeEach(async () => {
	// Every test starts at version 3, and applies 0004 itself when it needs to.
	await testDb?.reset(3);
});

afterAll(async () => {
	await testDb?.dispose();
});

// The insert the code deployed before this migration runs: it names its columns, and it knows
// nothing of `uuid`. Every value is fictional.
const oldInsert =
	'INSERT INTO flights (departure_date, origin, destination, operating_carrier, marketing_carrier, ' +
	'flight_number, cabin, fare_class, price_cents, currency, pqp, pqf, flown_miles) ' +
	"VALUES (?, 'ZZA', 'ZZB', 'UA', 'UA', 4321, 'economy', 'Y', 10000, 'USD', 100, 0, NULL)";

async function insertOldRows(count: number): Promise<void> {
	const dates = Array.from(
		{ length: count },
		(_, i) => `2199-${String((i % 12) + 1).padStart(2, '0')}-15`
	);
	await db.batch(dates.map((date) => db.prepare(oldInsert).bind(date)));
}

async function uuids(): Promise<(string | null)[]> {
	const { results } = await db
		.prepare('SELECT uuid FROM flights ORDER BY id')
		.all<{ uuid: string | null }>();
	return results.map((row) => row.uuid);
}

describe('migration 0004, on a table that already has flights', () => {
	it('gives every existing row its own valid lower-case UUIDv4', async () => {
		await insertOldRows(300);
		await testDb!.applyMigration(4);
		const all = await uuids();
		expect(all).toHaveLength(300);
		for (const value of all) expect(value).toMatch(uuidV4);
		expect(new Set(all).size).toBe(300);
	});

	it('draws all four variant nibbles, so the random part is not a constant', async () => {
		await insertOldRows(300);
		await testDb!.applyMigration(4);
		const variants = new Set((await uuids()).map((value) => value?.[19]));
		expect([...variants].sort()).toEqual(['8', '9', 'a', 'b']);
	});

	it('leaves the rows’ other columns and integer ids alone', async () => {
		await insertOldRows(3);
		const before = await db.prepare('SELECT * FROM flights ORDER BY id').all();
		await testDb!.applyMigration(4);
		const after = await db
			.prepare('SELECT * FROM flights ORDER BY id')
			.all<Record<string, unknown>>();
		const withoutUuid = after.results.map((row) => {
			const rest = { ...row };
			delete rest.uuid;
			return rest;
		});
		expect(withoutUuid).toEqual(before.results);
	});

	it('records schema version 4', async () => {
		await testDb!.applyMigration(4);
		const row = await db
			.prepare('SELECT version FROM schema_version ORDER BY version DESC LIMIT 1')
			.first<{ version: number }>();
		expect(row?.version).toBe(4);
	});

	it('applies to an empty table', async () => {
		await testDb!.applyMigration(4);
		expect(await uuids()).toEqual([]);
	});
});

describe('the trigger flights_fill_uuid', () => {
	beforeEach(async () => {
		await testDb!.applyMigration(4);
	});

	it('fills a row that is inserted without a uuid, as the code deployed before it does', async () => {
		await db.prepare(oldInsert).bind('2199-01-15').run();
		const [value] = await uuids();
		expect(value).toMatch(uuidV4);
	});

	it('fills a row that is inserted with an explicit NULL uuid', async () => {
		await db
			.prepare(
				"INSERT INTO flights (uuid, departure_date, origin, destination, operating_carrier, marketing_carrier, cabin, fare_class, price_cents, pqp, pqf) VALUES (NULL, '2199-01-15', 'ZZA', 'ZZB', 'UA', 'UA', 'economy', 'Y', 1, 1, 0)"
			)
			.run();
		expect((await uuids())[0]).toMatch(uuidV4);
	});

	it('gives rows inserted in one batch different uuids', async () => {
		await insertOldRows(200);
		const all = await uuids();
		for (const value of all) expect(value).toMatch(uuidV4);
		expect(new Set(all).size).toBe(200);
	});

	it('keeps a uuid the insert supplies', async () => {
		const supplied = '3f2b8c1e-9d4a-4e7b-8a6c-0b1d2e3f4a5b';
		await db
			.prepare(
				"INSERT INTO flights (uuid, departure_date, origin, destination, operating_carrier, marketing_carrier, cabin, fare_class, price_cents, pqp, pqf) VALUES (?, '2199-01-15', 'ZZA', 'ZZB', 'UA', 'UA', 'economy', 'Y', 1, 1, 0)"
			)
			.bind(supplied)
			.run();
		expect(await uuids()).toEqual([supplied]);
	});

	it('does not touch an existing flight when another is inserted', async () => {
		await db.prepare(oldInsert).bind('2199-01-15').run();
		const [first] = await uuids();
		await db.prepare(oldInsert).bind('2199-02-15').run();
		const all = await uuids();
		expect(all[0]).toBe(first);
		expect(all[1]).toMatch(uuidV4);
	});
});

describe('the uuid column', () => {
	beforeEach(async () => {
		await testDb!.applyMigration(4);
		await db.prepare(oldInsert).bind('2199-01-15').run();
	});

	const refused: [string, string][] = [
		['upper case', '3F2B8C1E-9D4A-4E7B-8A6C-0B1D2E3F4A5B'],
		['one upper-case letter', '3f2b8c1e-9d4a-4e7b-8a6c-0b1d2e3f4a5B'],
		['a v1 UUID', '3f2b8c1e-9d4a-1e7b-8a6c-0b1d2e3f4a5b'],
		['a v7 UUID', '3f2b8c1e-9d4a-7e7b-8a6c-0b1d2e3f4a5b'],
		['a variant nibble of 0', '3f2b8c1e-9d4a-4e7b-0a6c-0b1d2e3f4a5b'],
		['a variant nibble of c', '3f2b8c1e-9d4a-4e7b-ca6c-0b1d2e3f4a5b'],
		['no hyphens', '3f2b8c1e9d4a4e7b8a6c0b1d2e3f4a5b'],
		['braces', '{3f2b8c1e-9d4a-4e7b-8a6c-0b1d2e3f4a5b}'],
		['a trailing newline', '3f2b8c1e-9d4a-4e7b-8a6c-0b1d2e3f4a5b\n'],
		['a trailing space', '3f2b8c1e-9d4a-4e7b-8a6c-0b1d2e3f4a5b '],
		['one digit too few', '3f2b8c1e-9d4a-4e7b-8a6c-0b1d2e3f4a5'],
		['one digit too many', '3f2b8c1e-9d4a-4e7b-8a6c-0b1d2e3f4a5b0'],
		['a non-hex digit', '3f2b8c1e-9d4a-4e7b-8a6c-0b1d2e3f4a5g'],
		['an embedded NUL after a valid UUID', '3f2b8c1e-9d4a-4e7b-8a6c-0b1d2e3f4a5b\0junk'],
		['a trailing NUL', '3f2b8c1e-9d4a-4e7b-8a6c-0b1d2e3f4a5b\0'],
		['the empty string', '']
	];

	it.each(refused)('refuses %s', async (_name, value) => {
		await expect(db.prepare('UPDATE flights SET uuid = ?').bind(value).run()).rejects.toThrow();
		expect((await uuids())[0]).toMatch(uuidV4);
	});

	it('refuses an integer', async () => {
		await expect(db.prepare('UPDATE flights SET uuid = 5').run()).rejects.toThrow();
	});

	it('accepts a lower-case canonical UUIDv4', async () => {
		const value = '3f2b8c1e-9d4a-4e7b-ba6c-0b1d2e3f4a5b';
		await db.prepare('UPDATE flights SET uuid = ?').bind(value).run();
		expect(await uuids()).toEqual([value]);
	});

	it('allows NULL, because the column is added before the backfill', async () => {
		await db.prepare('UPDATE flights SET uuid = NULL').run();
		expect(await uuids()).toEqual([null]);
	});

	it('refuses a second flight with the same uuid', async () => {
		await db.prepare(oldInsert).bind('2199-02-15').run();
		const [first, second] = await uuids();
		await expect(
			db.prepare('UPDATE flights SET uuid = ? WHERE uuid = ?').bind(first, second).run()
		).rejects.toThrow(/UNIQUE/);
	});
});

describe('the code deployed before migration 0004, run against the new schema', () => {
	// The deploy workflow migrates the database before it deploys, so for a short time the old code
	// reads and writes the new schema. It names its columns and keys on the integer id.
	const oldColumns =
		'id, departure_date, origin, destination, operating_carrier, flight_number, cabin, ' +
		'fare_class, price_cents, currency, pqp, pqf, flown_miles';

	beforeEach(async () => {
		await testDb!.applyMigration(4);
	});

	it('inserts, lists, reads, updates and deletes by the integer id', async () => {
		const inserted = await db.prepare(oldInsert).bind('2199-01-15').run();
		const id = inserted.meta.last_row_id;
		const listed = await db
			.prepare(`SELECT ${oldColumns} FROM flights ORDER BY departure_date DESC, id DESC`)
			.all<{ id: number }>();
		expect(listed.results.map((row) => row.id)).toEqual([id]);
		const read = await db
			.prepare(`SELECT ${oldColumns} FROM flights WHERE id = ?`)
			.bind(id)
			.first();
		expect(read).toMatchObject({ id, origin: 'ZZA', pqp: 100 });
		const updated = await db
			.prepare("UPDATE flights SET pqp = 5, updated_at = datetime('now') WHERE id = ?")
			.bind(id)
			.run();
		expect(updated.meta.changes).toBe(1);
		const deleted = await db.prepare('DELETE FROM flights WHERE id = ?').bind(id).run();
		expect(deleted.meta.changes).toBe(1);
	});

	it('leaves the flight’s uuid alone when it updates the flight', async () => {
		const inserted = await db.prepare(oldInsert).bind('2199-01-15').run();
		const [before] = await uuids();
		await db
			.prepare('UPDATE flights SET pqp = 5 WHERE id = ?')
			.bind(inserted.meta.last_row_id)
			.run();
		expect(await uuids()).toEqual([before]);
	});
});
