// Tests migration 0007, which adds the `idempotency_keys` table, against real D1 and the real
// migration file, applied to schema version 6. Every value is fictional.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createFlight, type FlightInput } from './flights.ts';
import {
	v106Create,
	v106Delete,
	v106Get,
	v106Import,
	v106List,
	v106Update
} from './test-support/flights-v1-06.ts';
import { startTestDb, type TestDb } from './test-support/miniflare-d1.ts';
import {
	V103_SQL,
	v103Create,
	v103Delete,
	v103Update,
	type V103Activity
} from './test-support/pqp-activity-v1-03.ts';

let testDb: TestDb | undefined;
let db: D1Database;

beforeAll(async () => {
	testDb = await startTestDb();
	db = testDb.db;
});

beforeEach(async () => {
	// Every test starts at version 6, and applies 0007 itself when it needs to.
	await testDb?.reset(6);
});

afterAll(async () => {
	await testDb?.dispose();
});

const flight: FlightInput = {
	departureDate: '2099-01-01',
	origin: 'SFO',
	destination: 'ORD',
	flightNumber: 1234,
	cabin: 'economy',
	fareClass: 'Y',
	priceCents: 12345,
	pqp: 500,
	pqf: true,
	flownMiles: 1846
};

const activity: V103Activity = {
	activityDate: '2099-03-04',
	description: 'Fictional seat purchase',
	pqpTenths: 125,
	pqf: false
};

async function schemaVersion(): Promise<number | undefined> {
	const row = await db
		.prepare('SELECT version FROM schema_version ORDER BY version DESC LIMIT 1')
		.first<{ version: number }>();
	return row?.version;
}

async function tables(): Promise<string[]> {
	const { results } = await db
		.prepare(
			"SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY name"
		)
		.all<{ name: string }>();
	return results.map((row) => row.name);
}

describe('migration 0007, on schema version 6', () => {
	it('adds the idempotency_keys table and records schema version 7', async () => {
		expect(await tables()).toEqual(['flights', 'pqp_activity', 'schema_version']);
		expect(await schemaVersion()).toBe(6);
		await testDb!.applyMigration(7);
		expect(await tables()).toEqual([
			'flights',
			'idempotency_keys',
			'pqp_activity',
			'schema_version'
		]);
		expect(await schemaVersion()).toBe(7);
	});

	it('leaves every flight and PQP activity row as it was', async () => {
		await createFlight(db, flight);
		await v103Create(db, activity);
		const before = await Promise.all([
			db.prepare('SELECT * FROM flights ORDER BY uuid').all(),
			db.prepare('SELECT * FROM pqp_activity ORDER BY uuid').all()
		]);
		await testDb!.applyMigration(7);
		const after = await Promise.all([
			db.prepare('SELECT * FROM flights ORDER BY uuid').all(),
			db.prepare('SELECT * FROM pqp_activity ORDER BY uuid').all()
		]);
		expect(after.map((result) => result.results)).toEqual(before.map((result) => result.results));
	});

	it('changes nothing when it fails, because the file runs as one batch', async () => {
		// A version 7 row already present makes the last statement fail.
		await db.prepare('INSERT INTO schema_version (version) VALUES (7)').run();
		await expect(testDb!.applyMigration(7)).rejects.toThrow(/UNIQUE/);
		expect(await tables()).toEqual(['flights', 'pqp_activity', 'schema_version']);
	});
});

describe('the code already deployed, run against schema version 7', () => {
	// The deployed code is the add without a key, which this migration does not change and which
	// never reads the new table. The flights' is the v1.06 code's statements, because today's reads
	// need the table of migration 0010, and the PQP activity's is the v1.03 code's statements, because
	// today's code needs the column of migration 0008.
	beforeEach(async () => {
		await testDb!.applyMigration(7);
	});

	it('adds, lists, reads, edits, imports and deletes flights, and saves no key', async () => {
		const id = await v106Create(db, flight);
		expect(await v106Get(db, id)).toMatchObject({
			uuid: id,
			departure_date: flight.departureDate,
			pqp: flight.pqp
		});
		expect(await v106Update(db, id, { ...flight, pqp: 600 })).toBe(true);
		const imported = await v106Import(db, [{ ...flight, departureDate: '2099-02-02' }]);
		expect(imported).toHaveLength(1);
		expect(await v106List(db)).toHaveLength(2);
		expect(await v106Delete(db, id)).toBe(true);
		expect(await v106List(db)).toHaveLength(1);
		expect(await db.prepare('SELECT count(*) AS n FROM idempotency_keys').first('n')).toBe(0);
	});

	it('adds, edits and deletes PQP activity', async () => {
		const id = await v103Create(db, activity);
		expect(await v103Update(db, id, { ...activity, pqpTenths: 126 })).toBe(true);
		const { results } = await db.prepare(V103_SQL.list).all<{ pqp_tenths: number }>();
		expect(results.map((row) => row.pqp_tenths)).toEqual([126]);
		expect(await v103Delete(db, id)).toBe(true);
	});
});

describe('the idempotency_keys table', () => {
	beforeEach(async () => {
		await testDb!.applyMigration(7);
	});

	type Column = {
		name: string;
		type: string;
		notnull: number;
		dflt_value: string | null;
		pk: number;
	};

	it('has the columns of the card, with the key as its NOT NULL primary key', async () => {
		const { results } = await db
			.prepare(
				'SELECT name, type, "notnull", dflt_value, pk FROM pragma_table_info(\'idempotency_keys\')'
			)
			.all<Column>();
		expect(results).toEqual([
			{ name: 'idempotency_key', type: 'TEXT', notnull: 1, dflt_value: null, pk: 1 },
			{ name: 'resource', type: 'TEXT', notnull: 1, dflt_value: null, pk: 0 },
			{ name: 'created_id', type: 'TEXT', notnull: 1, dflt_value: null, pk: 0 },
			{ name: 'body_sha256', type: 'TEXT', notnull: 1, dflt_value: null, pk: 0 },
			{ name: 'created_at', type: 'TEXT', notnull: 1, dflt_value: "datetime('now')", pk: 0 }
		]);
	});

	const KEY = '3f2b8c1e-9d4a-4e7b-8a6c-0b1d2e3f4a5b';
	const ROW = '0a1b2c3d-4e5f-4a7b-9c8d-e0f1a2b3c4d5';

	function insert(overrides: Partial<Record<string, unknown>> = {}) {
		const values: Record<string, unknown> = {
			idempotency_key: KEY,
			resource: 'flights',
			created_id: ROW,
			body_sha256: 'a'.repeat(64),
			...overrides
		};
		const names = Object.keys(values);
		return db
			.prepare(
				`INSERT INTO idempotency_keys (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`
			)
			.bind(...Object.values(values));
	}

	it('fills created_at by default, and accepts both resources and a time of its form', async () => {
		await insert().run();
		await insert({
			idempotency_key: ROW,
			resource: 'pqp-activity',
			created_at: '2099-12-31 23:59:59'
		}).run();
		const { results } = await db
			.prepare('SELECT resource, created_at FROM idempotency_keys ORDER BY resource')
			.all<{ resource: string; created_at: string }>();
		expect(results[0].created_at).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
		expect(results[1]).toEqual({ resource: 'pqp-activity', created_at: '2099-12-31 23:59:59' });
	});

	it('refuses a second row with the same key', async () => {
		await insert().run();
		await expect(insert({ created_id: KEY }).run()).rejects.toThrow(/UNIQUE|PRIMARY KEY/);
	});

	const refused: [string, Partial<Record<string, unknown>>][] = [
		['a null key', { idempotency_key: null }],
		['an upper-case key', { idempotency_key: KEY.toUpperCase() }],
		['a v7 key', { idempotency_key: '3f2b8c1e-9d4a-7e7b-8a6c-0b1d2e3f4a5b' }],
		['a key with an embedded NUL', { idempotency_key: `${KEY}\0junk` }],
		['another resource', { resource: 'years' }],
		['a null resource', { resource: null }],
		['an upper-case created id', { created_id: ROW.toUpperCase() }],
		['a null created id', { created_id: null }],
		['a hash of 63 digits', { body_sha256: 'a'.repeat(63) }],
		['an upper-case hash', { body_sha256: 'A'.repeat(64) }],
		['a hash that is not hex', { body_sha256: 'g'.repeat(64) }],
		['a time in ISO 8601', { created_at: '2099-12-31T23:59:59Z' }],
		['a time with milliseconds', { created_at: '2099-12-31 23:59:59.000' }],
		['a date with no time', { created_at: '2099-12-31' }],
		['a time that is not real', { created_at: '2099-02-31 00:00:00' }],
		['a time as a number', { created_at: 4102444800 }],
		['a null time', { created_at: null }]
	];

	for (const [what, overrides] of refused) {
		it(`refuses ${what}`, async () => {
			await expect(insert(overrides).run()).rejects.toThrow();
			expect(await db.prepare('SELECT count(*) AS n FROM idempotency_keys').first('n')).toBe(0);
		});
	}
});
