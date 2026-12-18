// Tests migration 0011, which rebuilds the `idempotency_keys` table so that its resource accepts
// `tickets` (card #181), against real D1 and the real migration file, applied to schema version 10.
// Every value is fictional.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startTestDb, type TestDb } from './test-support/miniflare-d1.ts';

let testDb: TestDb | undefined;
let db: D1Database;

beforeAll(async () => {
	testDb = await startTestDb();
	db = testDb.db;
});

beforeEach(async () => {
	// Every test starts at version 10, and applies 0011 itself when it needs to.
	await testDb?.reset(10);
});

afterAll(async () => {
	await testDb?.dispose();
});

const KEYS = [
	['00000000-0000-4000-8000-0000000000c1', 'flights', '10000000-0000-4000-8000-000000000001'],
	['00000000-0000-4000-8000-0000000000c2', 'pqp-activity', '20000000-0000-4000-8000-000000000002']
] as const;
const SHA = 'ab'.repeat(32);

// The statements of the code deployed before this migration, which reads and writes keys by name.
const DEPLOYED_INSERT =
	'INSERT INTO idempotency_keys (idempotency_key, resource, created_id, body_sha256, created_at) ' +
	'VALUES (?, ?, ?, ?, ?)';
const DEPLOYED_READ =
	'SELECT resource, created_id, body_sha256 FROM idempotency_keys ' +
	'WHERE idempotency_key = ? AND created_at > ?';
const DEPLOYED_EXPIRE = 'DELETE FROM idempotency_keys WHERE created_at <= ?';

async function schemaVersion(): Promise<number | undefined> {
	const row = await db
		.prepare('SELECT version FROM schema_version ORDER BY version DESC LIMIT 1')
		.first<{ version: number }>();
	return row?.version;
}

async function saveKeys() {
	for (const [key, resource, id] of KEYS) {
		await db.prepare(DEPLOYED_INSERT).bind(key, resource, id, SHA, '2099-01-01 10:00:00').run();
	}
}

async function allKeys() {
	return (await db.prepare('SELECT * FROM idempotency_keys ORDER BY idempotency_key').all())
		.results;
}

async function tableSql(): Promise<string | undefined> {
	const row = await db
		.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'idempotency_keys'")
		.first<{ sql: string }>();
	return row?.sql;
}

describe('migration 0011, on schema version 10', () => {
	it('records schema version 11, and keeps one idempotency_keys table', async () => {
		expect(await schemaVersion()).toBe(10);
		await testDb!.applyMigration(11);
		expect(await schemaVersion()).toBe(11);
		const tables = await db
			.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'idempotency%'")
			.all();
		expect(tables.results).toEqual([{ name: 'idempotency_keys' }]);
	});

	it('keeps every key with every value as it was', async () => {
		await saveKeys();
		const before = await allKeys();
		await testDb!.applyMigration(11);
		expect(await allKeys()).toEqual(before);
	});

	it('accepts the resource tickets, which it refused before', async () => {
		const insert = () =>
			db
				.prepare(DEPLOYED_INSERT)
				.bind(KEYS[0][0], 'tickets', KEYS[0][2], SHA, '2099-01-01 10:00:00')
				.run();
		await expect(insert()).rejects.toThrow(/CHECK/);
		await testDb!.applyMigration(11);
		await insert();
		expect(await allKeys()).toHaveLength(1);
	});

	it('keeps every other column, NOT NULL and CHECK as migration 0007 made them', async () => {
		const before = (await tableSql())?.replace(", 'tickets'", '');
		await testDb!.applyMigration(11);
		const after = await tableSql();
		expect(after).toContain("resource IN ('flights', 'pqp-activity', 'tickets')");
		// A rename quotes the table's name in its saved SQL, so the name is compared without quotes.
		const normal = (sql: string | undefined) =>
			sql?.replace('"idempotency_keys"', 'idempotency_keys').replace(/\s+/g, ' ');
		expect(normal(after?.replace(", 'tickets'", ''))).toBe(normal(before));
		for (const [column, value] of [
			['resource', 'trips'],
			['idempotency_key', 'not-a-key'],
			['created_id', 'NOT-AN-ID'],
			['body_sha256', 'xyz'],
			['created_at', 'tomorrow']
		]) {
			const row: Record<string, string> = {
				idempotency_key: KEYS[0][0],
				resource: 'tickets',
				created_id: KEYS[0][2],
				body_sha256: SHA,
				created_at: '2099-01-01 10:00:00'
			};
			row[column] = value;
			await expect(
				db
					.prepare(DEPLOYED_INSERT)
					.bind(row.idempotency_key, row.resource, row.created_id, row.body_sha256, row.created_at)
					.run(),
				column
			).rejects.toThrow(/CHECK/);
		}
	});

	it('changes nothing when it fails, because the file runs as one batch', async () => {
		await saveKeys();
		const before = await allKeys();
		// A version 11 row already present makes the last statement fail.
		await db.prepare('INSERT INTO schema_version (version) VALUES (11)').run();
		await expect(testDb!.applyMigration(11)).rejects.toThrow(/UNIQUE/);
		expect(await allKeys()).toEqual(before);
		expect(await tableSql()).not.toContain("'tickets'");
	});
});

describe('the code already deployed, run against schema version 11', () => {
	it('reads a key saved before the migration, saves a new one and deletes an expired one', async () => {
		await saveKeys();
		await testDb!.applyMigration(11);
		expect(await db.prepare(DEPLOYED_READ).bind(KEYS[0][0], '2099-01-01 00:00:00').first()).toEqual(
			{ resource: 'flights', created_id: KEYS[0][2], body_sha256: SHA }
		);
		await db
			.prepare(DEPLOYED_INSERT)
			.bind(
				'00000000-0000-4000-8000-0000000000c3',
				'flights',
				KEYS[0][2],
				SHA,
				'2099-01-03 10:00:00'
			)
			.run();
		await db.prepare(DEPLOYED_EXPIRE).bind('2099-01-02 10:00:00').run();
		expect((await allKeys()).map((row) => row.idempotency_key)).toEqual([
			'00000000-0000-4000-8000-0000000000c3'
		]);
	});

	it('reads a key of a ticket by its resource, which it answers as a mismatch, and expires it by age', async () => {
		await testDb!.applyMigration(11);
		const key = '00000000-0000-4000-8000-0000000000c4';
		const ticket = '30000000-0000-4000-8000-000000000003';
		await db
			.prepare(DEPLOYED_INSERT)
			.bind(key, 'tickets', ticket, SHA, '2099-01-01 10:00:00')
			.run();
		// The deployed code answers 422 for a key whose resource is not the one of its add, and
		// `tickets` is never one of its resources, so the row is read and nothing is saved.
		expect(await db.prepare(DEPLOYED_READ).bind(key, '2099-01-01 00:00:00').first()).toEqual({
			resource: 'tickets',
			created_id: ticket,
			body_sha256: SHA
		});
		await db.prepare(DEPLOYED_EXPIRE).bind('2099-01-02 10:00:00').run();
		expect(await allKeys()).toEqual([]);
	});
});
