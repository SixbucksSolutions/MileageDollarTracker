// Tests migration 0006, which adds the `pqp_activity` table, against real D1 and the real migration
// file, applied to schema version 5. Every value is fictional.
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

let testDb: TestDb | undefined;
let db: D1Database;

beforeAll(async () => {
	testDb = await startTestDb();
	db = testDb.db;
});

beforeEach(async () => {
	// Every test starts at version 5, and applies 0006 itself when it needs to.
	await testDb?.reset(5);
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

describe('migration 0006, on schema version 5', () => {
	it('adds the pqp_activity table and records schema version 6', async () => {
		expect(await tables()).toEqual(['flights', 'schema_version']);
		expect(await schemaVersion()).toBe(5);
		await testDb!.applyMigration(6);
		expect(await tables()).toEqual(['flights', 'pqp_activity', 'schema_version']);
		expect(await schemaVersion()).toBe(6);
	});

	it('leaves every flight as it was', async () => {
		await createFlight(db, flight);
		await createFlight(db, { ...flight, departureDate: '2099-01-02', cabin: null, pqf: false });
		const before = await db.prepare('SELECT * FROM flights ORDER BY uuid').all();
		await testDb!.applyMigration(6);
		expect((await db.prepare('SELECT * FROM flights ORDER BY uuid').all()).results).toEqual(
			before.results
		);
	});

	it('changes nothing when it fails, because the file runs as one batch', async () => {
		// A version 6 row already present makes the last statement fail.
		await db.prepare('INSERT INTO schema_version (version) VALUES (6)').run();
		await expect(testDb!.applyMigration(6)).rejects.toThrow(/UNIQUE/);
		expect(await tables()).toEqual(['flights', 'schema_version']);
	});
});

describe('the flight code already deployed, run against schema version 6', () => {
	// The deployed code is the v1.06 code's statements, which this migration does not change and which
	// never read the new table. Today's reads need the table of migration 0010.
	beforeEach(async () => {
		await testDb!.applyMigration(6);
	});

	it('adds, lists, reads, edits, imports and deletes flights', async () => {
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
	});
});

describe('the pqp_activity table', () => {
	beforeEach(async () => {
		await testDb!.applyMigration(6);
	});

	type Column = {
		name: string;
		type: string;
		notnull: number;
		dflt_value: string | null;
		pk: number;
	};

	it('has the columns of the card, with uuid as its NOT NULL primary key', async () => {
		const { results } = await db
			.prepare(
				'SELECT name, type, "notnull", dflt_value, pk FROM pragma_table_info(\'pqp_activity\')'
			)
			.all<Column>();
		expect(results).toEqual([
			{ name: 'uuid', type: 'TEXT', notnull: 1, dflt_value: null, pk: 1 },
			{ name: 'activity_date', type: 'TEXT', notnull: 1, dflt_value: null, pk: 0 },
			{ name: 'description', type: 'TEXT', notnull: 1, dflt_value: null, pk: 0 },
			{ name: 'pqp_tenths', type: 'INTEGER', notnull: 1, dflt_value: null, pk: 0 },
			{ name: 'pqf', type: 'INTEGER', notnull: 1, dflt_value: '0', pk: 0 },
			{ name: 'created_at', type: 'TEXT', notnull: 1, dflt_value: "datetime('now')", pk: 0 },
			{ name: 'updated_at', type: 'TEXT', notnull: 1, dflt_value: "datetime('now')", pk: 0 }
		]);
	});

	const ROW = '3f2b8c1e-9d4a-4e7b-8a6c-0b1d2e3f4a5b';

	function insert(overrides: Partial<Record<string, unknown>> = {}) {
		const values: Record<string, unknown> = {
			uuid: ROW,
			activity_date: '2099-01-01',
			description: 'Fictional seat purchase',
			pqp_tenths: 125,
			...overrides
		};
		const names = Object.keys(values);
		return db
			.prepare(
				`INSERT INTO pqp_activity (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`
			)
			.bind(...Object.values(values));
	}

	it('fills the PQF and the timestamps by default', async () => {
		await insert().run();
		const row = await db
			.prepare('SELECT pqf, created_at, updated_at FROM pqp_activity')
			.first<{ pqf: number; created_at: string; updated_at: string }>();
		expect(row?.pqf).toBe(0);
		expect(row?.created_at).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
		expect(row?.updated_at).toBe(row?.created_at);
	});

	it('accepts a negative PQP, a PQF of 1 and 200 characters of description', async () => {
		await insert({ pqp_tenths: -125, pqf: 1, description: 'é'.repeat(200) }).run();
		expect(
			await db.prepare('SELECT pqp_tenths, pqf, length(description) AS n FROM pqp_activity').first()
		).toEqual({ pqp_tenths: -125, pqf: 1, n: 200 });
	});

	it('accepts a PQP of 1,000,000 and of -1,000,000, in tenths', async () => {
		await insert({ pqp_tenths: 10000000 }).run();
		await insert({ uuid: '0a1b2c3d-4e5f-4a7b-9c8d-e0f1a2b3c4d5', pqp_tenths: -10000000 }).run();
		const { results } = await db
			.prepare('SELECT pqp_tenths FROM pqp_activity ORDER BY pqp_tenths')
			.all<{ pqp_tenths: number }>();
		expect(results.map((row) => row.pqp_tenths)).toEqual([-10000000, 10000000]);
	});

	const refused: [string, Partial<Record<string, unknown>>][] = [
		['a PQP of 0', { pqp_tenths: 0 }],
		['a PQP over 1,000,000', { pqp_tenths: 10000001 }],
		['a PQP under -1,000,000', { pqp_tenths: -10000001 }],
		['a fractional PQP', { pqp_tenths: 12.5 }],
		['a PQP stored as text', { pqp_tenths: 'abc' }],
		['a null PQP', { pqp_tenths: null }],
		['a PQF of 2', { pqf: 2 }],
		['a PQF of -1', { pqf: -1 }],
		['an empty description', { description: '' }],
		['a description of 201 characters', { description: 'x'.repeat(201) }],
		['a null description', { description: null }],
		['a date that is not YYYY-MM-DD', { activity_date: '01/01/2099' }],
		['a null date', { activity_date: null }],
		['a null uuid', { uuid: null }],
		['an upper-case uuid', { uuid: ROW.toUpperCase() }],
		['a v7 uuid', { uuid: '3f2b8c1e-9d4a-7e7b-8a6c-0b1d2e3f4a5b' }],
		['a uuid with an embedded NUL', { uuid: `${ROW}\0junk` }]
	];

	it.each(refused)('refuses %s', async (_name, overrides) => {
		await expect(insert(overrides).run()).rejects.toThrow(/constraint/i);
	});

	it('refuses a second row with the same uuid', async () => {
		await insert().run();
		await expect(insert({ activity_date: '2099-01-02' }).run()).rejects.toThrow(/UNIQUE/);
	});
});
