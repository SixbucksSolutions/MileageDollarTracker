// Tests the daily backup against real D1 and R2, served by Miniflare's workerd, with the files in
// `migrations/` applied. Every value is fictional.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	BACKUPS_KEPT,
	backupKey,
	parseBackup,
	restoreStatements,
	serializeBackup,
	type BackupContent
} from './backup-format.ts';
import { readBackupContent, readLatestBackup, runBackup } from './backup.ts';
import { startTestDb, type TestDb } from './test-support/miniflare-d1.ts';
import { startTestBucket, type TestBucket } from './test-support/miniflare-r2.ts';

let testDb: TestDb | undefined;
let testBucket: TestBucket | undefined;
let db: D1Database;
let bucket: R2Bucket;

const time = new Date('2099-01-01T09:17:00Z');

beforeAll(async () => {
	[testDb, testBucket] = await Promise.all([startTestDb(), startTestBucket()]);
	db = testDb.db;
	bucket = testBucket.bucket;
});

afterAll(async () => {
	await Promise.all([testDb?.dispose(), testBucket?.dispose()]);
});

beforeEach(async () => {
	await testDb?.reset();
	await testBucket?.empty();
});

/**
 * Fictional rows: flights from SFO to ORD and NRT in 2099, two PQP activity rows, and the
 * idempotency key of the first activity row's add.
 */
async function addFictionalRows(): Promise<void> {
	await db.batch([
		db.prepare(
			`INSERT INTO idempotency_keys (idempotency_key, resource, created_id, body_sha256, created_at)
			VALUES ('00000000-0000-4000-b000-0000000000c1', 'pqp-activity',
				'00000000-0000-4000-9000-000000000001', '${'0f'.repeat(32)}', '2099-03-04 01:02:03')`
		),
		db.prepare(
			`INSERT INTO flights (uuid, departure_date, origin, destination, flight_number, cabin,
				fare_class, price_cents, pqp, pqf, created_at, updated_at)
			VALUES ('00000000-0000-4000-8000-00000000000b', '2099-01-01', 'SFO', 'ORD', 1234,
				'economy', 'K', 23456, 2345, 1, '2099-01-01 09:00:00', '2099-01-02 10:00:00')`
		),
		// Every optional column NULL, and the carrier and currency columns explicitly NULL too.
		db.prepare(
			`INSERT INTO flights (uuid, departure_date, origin, destination, operating_carrier,
				marketing_carrier, currency, pqp, pqf, created_at, updated_at)
			VALUES ('00000000-0000-4000-8000-00000000000a', '2099-02-03', 'SFO', 'NRT', NULL, NULL,
				NULL, 0, 0, '2099-02-03 00:00:00', '2099-02-03 00:00:00')`
		),
		db.prepare(
			`INSERT INTO pqp_activity (uuid, activity_date, description, pqp_tenths, pqf, created_at,
				updated_at)
			VALUES ('00000000-0000-4000-9000-000000000001', '2099-03-04',
				'Fictional seat purchase, "quoted" and it''s fine', 125, 0, '2099-03-04 01:02:03',
				'2099-03-04 01:02:03'),
				('00000000-0000-4000-a000-000000000002', '2099-03-05', 'Fictional refund', -125, 0,
				'2099-03-05 01:02:03', '2099-03-05 01:02:03')`
		)
	]);
}

/** A table that no migration makes, with a value of every storage class and no primary key. */
async function addExtraTable(): Promise<void> {
	await db.batch([
		db.prepare('CREATE TABLE zz_later (n INTEGER, r REAL, b BLOB, t TEXT)'),
		db.prepare(
			`INSERT INTO zz_later VALUES (9007199254740993, 0.1, X'00FF10', 'a' || char(0) || 'b'),
				(-9223372036854775808, 3.0, NULL, NULL), (NULL, NULL, X'', '')`
		)
	]);
}

function table(content: BackupContent, name: string) {
	const found = content.tables.find((t) => t.name === name);
	if (!found) throw new Error(`No table ${name}.`);
	return found;
}

describe('reading the database', () => {
	it('reads every table the migrations make, with every column, and the schema version', async () => {
		await addFictionalRows();
		const content = await readBackupContent(db);
		expect(content.schemaVersion).toBe(7);
		expect(content.tables.map((t) => t.name)).toEqual([
			'flights',
			'idempotency_keys',
			'pqp_activity',
			'schema_version'
		]);

		const flights = table(content, 'flights');
		expect(flights.columns).toEqual([
			'uuid',
			'departure_date',
			'origin',
			'destination',
			'operating_carrier',
			'marketing_carrier',
			'flight_number',
			'cabin',
			'fare_class',
			'price_cents',
			'currency',
			'pqp',
			'pqf',
			'flown_miles',
			'created_at',
			'updated_at'
		]);
		expect(flights.sql).toMatch(/^CREATE TABLE "flights"|^CREATE TABLE flights/);
		// Ordered by the primary key, so ...0a comes before ...0b whatever order they went in.
		expect(flights.rows).toEqual([
			[
				'00000000-0000-4000-8000-00000000000a',
				'2099-02-03',
				'SFO',
				'NRT',
				null,
				null,
				null,
				null,
				null,
				null,
				null,
				0,
				0,
				null,
				'2099-02-03 00:00:00',
				'2099-02-03 00:00:00'
			],
			[
				'00000000-0000-4000-8000-00000000000b',
				'2099-01-01',
				'SFO',
				'ORD',
				'UA',
				'UA',
				1234,
				'economy',
				'K',
				23456,
				'USD',
				2345,
				1,
				null,
				'2099-01-01 09:00:00',
				'2099-01-02 10:00:00'
			]
		]);

		const activity = table(content, 'pqp_activity');
		expect(activity.rows.map((row) => row[3])).toEqual([125, -125]);
		expect(activity.rows[0][2]).toBe('Fictional seat purchase, "quoted" and it\'s fine');
		const keys = table(content, 'idempotency_keys');
		expect(keys.columns).toEqual([
			'idempotency_key',
			'resource',
			'created_id',
			'body_sha256',
			'created_at'
		]);
		expect(keys.rows).toEqual([
			[
				'00000000-0000-4000-b000-0000000000c1',
				'pqp-activity',
				'00000000-0000-4000-9000-000000000001',
				'0f'.repeat(32),
				'2099-03-04 01:02:03'
			]
		]);
		expect(table(content, 'schema_version').rows.map((row) => row[0])).toEqual([
			1, 2, 3, 4, 5, 6, 7
		]);
	});

	it('reads a table a later migration adds, keeping every storage class exactly', async () => {
		await addExtraTable();
		const extra = table(await readBackupContent(db), 'zz_later');
		expect(extra.columns).toEqual(['n', 'r', 'b', 't']);
		// No primary key, so the rows are ordered by every column, NULL first.
		expect(extra.rows).toEqual([
			[null, null, { blob: '' }, ''],
			[{ integer: '-9223372036854775808' }, { real: '3' }, null, null],
			[{ integer: '9007199254740993' }, { real: '0.1' }, { blob: '00FF10' }, 'a\0b']
		]);
	});

	it('gives the same content for the same database', async () => {
		await addFictionalRows();
		expect(await readBackupContent(db)).toEqual(await readBackupContent(db));
	});

	it('restores into an empty database at the same schema version and reads back the same', async () => {
		await addFictionalRows();
		await addExtraTable();
		const before = await readBackupContent(db);
		const text = await serializeBackup(before, time);

		await testDb?.reset();
		await db.prepare('CREATE TABLE zz_later (n INTEGER, r REAL, b BLOB, t TEXT)').run();
		const { content } = await parseBackup(text);
		await db.batch(restoreStatements(content).map((statement) => db.prepare(statement)));

		expect(await readBackupContent(db)).toEqual(before);
	});

	it('throws, rather than miss it, when a migration changes the schema during the read', async () => {
		const changes = [
			'ALTER TABLE pqp_activity ADD COLUMN zz_note TEXT',
			'CREATE TABLE zz_added (k INTEGER PRIMARY KEY)'
		];
		for (const change of changes) {
			await testDb?.reset();
			await addFictionalRows();
			let batches = 0;
			// The second batch is the one that reads the rows; the change commits just before it.
			const racing = {
				prepare: (sql: string) => db.prepare(sql),
				batch: async (statements: D1PreparedStatement[]) => {
					batches += 1;
					if (batches === 2) await db.prepare(change).run();
					return db.batch(statements);
				}
			} as unknown as D1Database;
			await expect(readBackupContent(racing)).rejects.toThrow(/schema changed/);
		}
	});

	it('throws when schema_version has no row', async () => {
		await db.prepare('DELETE FROM schema_version').run();
		await expect(readBackupContent(db)).rejects.toThrow(/schema_version/);
	});
});

describe('a backup run', () => {
	it('writes one object, named by its time, that parses with a valid checksum', async () => {
		await addFictionalRows();
		const summary = await runBackup({ db, bucket, time });
		expect(summary).toMatchObject({
			key: 'backups/2099-01-01T09-17-00Z.json',
			tables: 4,
			rows: 5 + 7,
			schemaVersion: 7,
			deleted: 0
		});

		const object = await bucket.get(summary.key);
		if (!object) throw new Error('The backup was not written.');
		const text = await object.text();
		expect(object.size).toBe(summary.bytes);
		expect(object.httpMetadata?.contentType).toBe('application/json');
		const file = await parseBackup(text);
		expect(file.takenAt).toBe('2099-01-01T09:17:00Z');
		expect(file.sha256).toBe(summary.sha256);
		expect(object.customMetadata).toEqual({ contentSha256: file.sha256, schemaVersion: '7' });
		expect(file.content).toEqual(await readBackupContent(db));
	});

	it('keeps only the newest 90 backups, and leaves other objects alone', async () => {
		const start = Date.parse('2098-01-01T09:17:00Z');
		const old = Array.from({ length: 95 }, (_, day) =>
			backupKey(new Date(start + day * 86_400_000))
		);
		for (const key of old) await bucket.put(key, '{}');
		await bucket.put('backups/notes.txt', 'Fictional note');
		await bucket.put('elsewhere/2098-01-01T09-17-00Z.json', '{}');

		const summary = await runBackup({ db, bucket, time });
		expect(summary.deleted).toBe(6);

		const listed = await bucket.list({ limit: 1000 });
		const keys = listed.objects.map(({ key }) => key).sort();
		expect(keys).toEqual(
			[
				...old.slice(6),
				summary.key,
				'backups/notes.txt',
				'elsewhere/2098-01-01T09-17-00Z.json'
			].sort()
		);
		expect(keys.filter((key) => key.endsWith('Z.json') && key.startsWith('backups/'))).toHaveLength(
			BACKUPS_KEPT
		);
	});

	it('writes nothing, deletes nothing and throws when the read fails', async () => {
		const start = Date.parse('2098-01-01T09:17:00Z');
		const old = Array.from({ length: 95 }, (_, day) =>
			backupKey(new Date(start + day * 86_400_000))
		);
		for (const key of old) await bucket.put(key, '{}');
		const failing = {
			prepare: () => {
				throw new Error('Fictional D1 failure');
			}
		} as unknown as D1Database;

		await expect(runBackup({ db: failing, bucket, time })).rejects.toThrow('Fictional D1 failure');
		const listed = await bucket.list({ limit: 1000 });
		expect(listed.objects.map(({ key }) => key)).toEqual(old);
	});

	it('throws, and deletes nothing, when R2 refuses the write', async () => {
		const refusing = {
			put: () => Promise.reject(new Error('Fictional R2 failure')),
			list: vi.fn(),
			delete: vi.fn()
		} as unknown as R2Bucket;
		await expect(runBackup({ db, bucket: refusing, time })).rejects.toThrow('Fictional R2 failure');
		expect((refusing.delete as unknown as ReturnType<typeof vi.fn>).mock.calls).toEqual([]);
	});

	it('throws when a binding is missing', async () => {
		await expect(
			runBackup({ db: undefined as unknown as D1Database, bucket, time })
		).rejects.toThrow(/DB/);
		await expect(runBackup({ db, bucket: undefined as unknown as R2Bucket, time })).rejects.toThrow(
			/BACKUPS/
		);
	});
});

describe('the latest backup, for the footer', () => {
	it('is none when there is no backup', async () => {
		await bucket.put('backups/notes.txt', 'Fictional note');
		expect(await readLatestBackup(bucket)).toEqual({ status: 'none' });
	});

	it("is the newest backup's UTC date", async () => {
		await runBackup({ db, bucket, time: new Date('2099-01-01T23:59:59Z') });
		await runBackup({ db, bucket, time: new Date('2098-12-31T09:17:00Z') });
		expect(await readLatestBackup(bucket, new Date('2099-01-01T23:59:59Z'))).toEqual({
			status: 'found',
			date: '2099-01-01',
			stale: false
		});
	});

	describe('is stale only when its name is strictly more than 2 days before the request', () => {
		const name = 'backups/2099-01-01T09-17-00Z.json';
		const taken = Date.parse('2099-01-01T09:17:00Z');
		const twoDays = 2 * 24 * 60 * 60 * 1000;

		async function staleAt(offsetMs: number): Promise<unknown> {
			await bucket.put(name, 'Fictional');
			return readLatestBackup(bucket, new Date(taken + offsetMs));
		}

		it('is not stale just under 2 days', async () => {
			expect(await staleAt(twoDays - 1000)).toMatchObject({ status: 'found', stale: false });
		});

		it('is not stale at exactly 2 days', async () => {
			expect(await staleAt(twoDays)).toMatchObject({ status: 'found', stale: false });
		});

		it('is stale just over 2 days, from the time in the name and not its date', async () => {
			expect(await staleAt(twoDays + 1000)).toEqual({
				status: 'found',
				date: '2099-01-01',
				stale: true
			});
		});
	});

	it('is unknown, never stale or a date, when the newest name is not a real time', async () => {
		await bucket.put('backups/2099-02-31T09-17-00Z.json', 'Fictional');
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		try {
			expect(await readLatestBackup(bucket, new Date('2100-01-01T00:00:00Z'))).toEqual({
				status: 'unknown'
			});
		} finally {
			log.mockRestore();
		}
	});

	it('is unknown, without throwing, when the binding is missing or the list fails', async () => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		try {
			expect(await readLatestBackup(undefined)).toEqual({ status: 'unknown' });
			const failing = {
				list: () => Promise.reject(new Error('Fictional R2 failure'))
			} as unknown as R2Bucket;
			expect(await readLatestBackup(failing)).toEqual({ status: 'unknown' });
		} finally {
			log.mockRestore();
		}
	});
});
