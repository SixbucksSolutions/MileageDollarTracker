// Tests migration 0010, which adds the `tickets` table and the column `ticket_id` to `flights`, against
// real D1 and the real migration file, applied to schema version 9. Every value is fictional: made-up
// airports on dates far in the past or the future, and made-up prices and PQP.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { readBackupContent } from './backup.ts';
import { readExport } from './export.ts';
import { getFlight, listFlights } from './flights.ts';
import { V106_SQL } from './test-support/flights-v1-06.ts';
import { startTestDb, type TestDb } from './test-support/miniflare-d1.ts';

let testDb: TestDb | undefined;
let db: D1Database;

beforeAll(async () => {
	testDb = await startTestDb();
	db = testDb.db;
});

beforeEach(async () => {
	// Every test starts at version 9, and applies 0010 itself when it needs to.
	await testDb?.reset(9);
});

afterAll(async () => {
	await testDb?.dispose();
});

const ECONOMY = '10000000-0000-4000-8000-000000000001';
const ECONOMY_PLUS = '20000000-0000-4000-9000-000000000002';
const PREMIUM_PLUS = '30000000-0000-4000-a000-000000000003';
const NO_PRICE = '40000000-0000-4000-b000-000000000004';
const REMOVED = '50000000-0000-4000-8000-000000000005';
const SAME_SECOND = '60000000-0000-4000-8000-000000000006';
const TICKET = '70000000-0000-4000-9000-00000000000f';
const ACTIVITY = '80000000-0000-4000-a000-000000000008';
const KEY = '90000000-0000-4000-b000-000000000009';

type Values = Record<string, string | number | null>;

function insertInto(table: string, values: Values): D1PreparedStatement {
	const columns = Object.keys(values);
	return db
		.prepare(
			`INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`
		)
		.bind(...Object.values(values));
}

/** A flight with every column filled, all with values other than the defaults. */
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
 * Fills the version 9 tables with fictional rows: flights of several cabins, some with every column
 * filled and some with every nullable one null, with a gap in the rowids, so that a rebuild that numbers
 * the rows again shows, and two flights saved in one second; a PQP activity row; and an idempotency key.
 */
async function insertVersion9Rows(): Promise<void> {
	await db.batch([
		insertInto('flights', { uuid: ECONOMY, ...full, currency: 'USD' }),
		insertInto('flights', { uuid: REMOVED, ...full, departure_date: '2099-03-05' }),
		insertInto('flights', {
			uuid: ECONOMY_PLUS,
			...sparse,
			cabin: 'premium_economy',
			departure_date: '1901-05-06',
			pqp: 250
		}),
		insertInto('flights', { uuid: PREMIUM_PLUS, ...full, cabin: 'premium_plus' }),
		insertInto('flights', { uuid: NO_PRICE, ...sparse }),
		// The same date and second as rows before it, so only the rowid orders them.
		insertInto('flights', { uuid: SAME_SECOND, ...full, flight_number: 1, currency: 'USD' }),
		insertInto('pqp_activity', {
			uuid: ACTIVITY,
			activity_date: '2099-04-05',
			description: 'Fictional seat purchase',
			pqp_tenths: 125,
			pqf: 0,
			annual_recurring: 1,
			created_at: '2099-04-05 01:02:03',
			updated_at: '2099-04-05 01:02:03'
		}),
		insertInto('idempotency_keys', {
			idempotency_key: KEY,
			resource: 'flights',
			created_id: ECONOMY,
			body_sha256: '0f'.repeat(32),
			created_at: '2099-01-02 03:04:05'
		})
	]);
	await db.prepare('DELETE FROM flights WHERE uuid = ?').bind(REMOVED).run();
}

/** Every row of a table with its rowid and every column, with the type of each value, in rowid order. */
async function rowsWithRowid(table: string): Promise<Record<string, unknown>[]> {
	const { results } = await db
		.prepare(`SELECT rowid AS rid, * FROM ${table} ORDER BY rowid`)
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

/** Every row of every table that version 9 has. */
async function everyRow(): Promise<Record<string, Record<string, unknown>[]>> {
	const tables = ['flights', 'pqp_activity', 'idempotency_keys', 'schema_version'];
	const rows = await Promise.all(tables.map((table) => rowsWithRowid(table)));
	return Object.fromEntries(tables.map((table, index) => [table, rows[index]]));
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
			"SELECT type, name, tbl_name, sql FROM sqlite_master WHERE name NOT LIKE '_cf_%' AND name NOT LIKE 'sqlite_autoindex_%' ORDER BY type, name"
		)
		.all<Record<string, unknown>>();
	return results;
}

async function columns(table: string): Promise<Record<string, unknown>[]> {
	return (await db.prepare(`SELECT * FROM pragma_table_info('${table}')`).all()).results;
}

describe('migration 0010, on schema version 9', () => {
	it('keeps every row of every table, every value, its type and its rowid', async () => {
		await insertVersion9Rows();
		const before = await everyRow();
		expect(before.flights.map((row) => row.rid)).toEqual([1, 3, 4, 5, 6]);
		expect(await schemaVersion()).toBe(9);
		await testDb!.applyMigration(10);
		const after = await everyRow();
		expect(after.flights).toEqual(
			before.flights.map((row) => ({ ...row, ticket_id: null, 'typeof ticket_id': 'null' }))
		);
		expect(after.pqp_activity).toEqual(before.pqp_activity);
		expect(after.idempotency_keys).toEqual(before.idempotency_keys);
		expect(after.schema_version.map((row) => row.version)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
		expect(await schemaVersion()).toBe(10);
		expect(await rowsWithRowid('tickets')).toEqual([]);
	});

	it('keeps the order of the flight list, rows saved in one second included', async () => {
		await insertVersion9Rows();
		const before = (await db.prepare(V106_SQL.list).all()).results;
		await testDb!.applyMigration(10);
		expect((await db.prepare(V106_SQL.list).all()).results).toEqual(before);
	});

	it('adds ticket_id as the last column of flights, nullable with no default, and keeps every other', async () => {
		const before = await columns('flights');
		await testDb!.applyMigration(10);
		expect(await columns('flights')).toEqual([
			...before,
			{ cid: before.length, name: 'ticket_id', type: 'TEXT', notnull: 0, dflt_value: null, pk: 0 }
		]);
	});

	it('adds the tickets table and the index of ticket_id, and changes no other schema object', async () => {
		const before = await schemaObjects();
		await testDb!.applyMigration(10);
		const after = await schemaObjects();
		const named = (objects: Record<string, unknown>[], name: string) =>
			objects.find((object) => object.name === name);
		expect(after.map((object) => object.name).sort()).toEqual(
			[...before.map((object) => object.name), 'tickets', 'flights_ticket_id'].sort()
		);
		for (const object of before) {
			if (object.name !== 'flights') expect(named(after, String(object.name))).toEqual(object);
		}
		// SQLite appends the new column to the table's CREATE statement, and changes nothing before it.
		const flightsSql = String(named(after, 'flights')?.sql);
		expect(flightsSql.startsWith(String(named(before, 'flights')?.sql).replace(/\)$/, ''))).toBe(
			true
		);
		expect(flightsSql).toMatch(/, ticket_id TEXT CHECK \(/);
		expect(named(after, 'flights_ticket_id')).toMatchObject({ type: 'index', tbl_name: 'flights' });
		expect(await columns('tickets')).toEqual([
			{ cid: 0, name: 'uuid', type: 'TEXT', notnull: 1, dflt_value: null, pk: 1 },
			{ cid: 1, name: 'airfare_cents', type: 'INTEGER', notnull: 1, dflt_value: null, pk: 0 },
			{
				cid: 2,
				name: 'created_at',
				type: 'TEXT',
				notnull: 1,
				dflt_value: "datetime('now')",
				pk: 0
			},
			{
				cid: 3,
				name: 'updated_at',
				type: 'TEXT',
				notnull: 1,
				dflt_value: "datetime('now')",
				pk: 0
			}
		]);
		// No foreign key, so that a restore can write the flights before their tickets.
		expect(
			(await db.prepare("SELECT * FROM pragma_foreign_key_list('flights')").all()).results
		).toEqual([]);
	});

	it('applies to empty tables', async () => {
		await testDb!.applyMigration(10);
		expect(await rowsWithRowid('flights')).toEqual([]);
		expect(await schemaVersion()).toBe(10);
	});

	it('changes nothing when it fails, because the file runs as one batch', async () => {
		// A version 10 row already present makes the last statement fail, after the table and the column.
		await insertVersion9Rows();
		await db.prepare('INSERT INTO schema_version (version) VALUES (10)').run();
		const rows = await everyRow();
		const objects = await schemaObjects();
		await expect(testDb!.applyMigration(10)).rejects.toThrow(/UNIQUE/);
		expect(await everyRow()).toEqual(rows);
		expect(await schemaObjects()).toEqual(objects);
	});
});

describe('the tickets table', () => {
	beforeEach(async () => {
		await testDb!.applyMigration(10);
	});

	const ticket = (values: Values) =>
		insertInto('tickets', { uuid: TICKET, airfare_cents: 30001, ...values }).run();

	it('saves a ticket, and fills its timestamps', async () => {
		await ticket({});
		const row = await db
			.prepare(
				'SELECT uuid, airfare_cents, created_at = updated_at AS same, created_at IS datetime(created_at) AS stamped FROM tickets'
			)
			.first();
		expect(row).toEqual({ uuid: TICKET, airfare_cents: 30001, same: 1, stamped: 1 });
	});

	it('accepts an airfare of one cent', async () => {
		await ticket({ airfare_cents: 1 });
		expect(await db.prepare('SELECT airfare_cents FROM tickets').first('airfare_cents')).toBe(1);
	});

	it.each([
		['an airfare of zero', { airfare_cents: 0 }],
		['a negative airfare', { airfare_cents: -1 }],
		['a fractional airfare', { airfare_cents: 1.5 }],
		['an airfare as text', { airfare_cents: 'one hundred' }],
		['no airfare', { airfare_cents: null }],
		['a null uuid', { uuid: null }],
		['an upper-case uuid', { uuid: TICKET.toUpperCase() }],
		['a uuid that is not version 4', { uuid: '70000000-0000-1000-9000-00000000000f' }],
		['a uuid with no hyphens', { uuid: TICKET.replaceAll('-', '') }]
	])('refuses %s', async (_, values: Values) => {
		await expect(ticket(values)).rejects.toThrow(/constraint/i);
	});

	it('refuses a second ticket with the same uuid', async () => {
		await ticket({});
		await expect(ticket({ airfare_cents: 2 })).rejects.toThrow(/UNIQUE/);
	});

	it('takes a ticket_id that is a uuid, or null, on a flight', async () => {
		await insertInto('flights', { uuid: ECONOMY, ...full, ticket_id: TICKET }).run();
		await insertInto('flights', { uuid: NO_PRICE, ...sparse, ticket_id: null }).run();
		const { results } = await db.prepare('SELECT uuid, ticket_id FROM flights ORDER BY uuid').all();
		expect(results).toEqual([
			{ uuid: ECONOMY, ticket_id: TICKET },
			{ uuid: NO_PRICE, ticket_id: null }
		]);
	});

	it.each([
		['an upper-case uuid', TICKET.toUpperCase()],
		['text that is not a uuid', 'ticket-one'],
		['a number', 7]
	])('refuses a ticket_id of %s', async (_, ticketId) => {
		await expect(
			insertInto('flights', { uuid: ECONOMY, ...full, ticket_id: ticketId }).run()
		).rejects.toThrow(/constraint/i);
	});
});

describe('the code already deployed, run against schema version 10', () => {
	// The deployed code is v1.06's, whose statements `flights-v1-06.ts` keeps word for word. It never
	// names `ticket_id`, so a flight it adds is on no ticket and an edit leaves a link as it was, which
	// is what a rollback of the Worker would do.
	beforeEach(async () => {
		await insertVersion9Rows();
		await testDb!.applyMigration(10);
		await db.batch([
			insertInto('tickets', { uuid: TICKET, airfare_cents: 30001 }),
			db
				.prepare('UPDATE flights SET ticket_id = ?, price_cents = NULL WHERE uuid IN (?, ?)')
				.bind(TICKET, ECONOMY, SAME_SECOND)
		]);
	});

	const NEW = 'a0000000-0000-4000-8000-00000000000a';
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
	const ticketOf = async (uuid: string) =>
		db.prepare('SELECT ticket_id FROM flights WHERE uuid = ?').bind(uuid).first('ticket_id');

	it('adds, lists, reads, edits and deletes a flight, which is on no ticket', async () => {
		await db
			.prepare(V106_SQL.insert)
			.bind(NEW, ...params('2101-01-01', 'premium_plus'))
			.run();
		expect(await ticketOf(NEW)).toBeNull();
		const listed = (await db.prepare(V106_SQL.list).all<{ uuid: string }>()).results;
		expect(listed.map((row) => row.uuid)).toEqual([
			NEW,
			SAME_SECOND,
			NO_PRICE,
			PREMIUM_PLUS,
			ECONOMY,
			ECONOMY_PLUS
		]);
		expect(await db.prepare(V106_SQL.get).bind(NEW).first()).toMatchObject({
			uuid: NEW,
			cabin: 'premium_plus',
			currency: 'USD'
		});
		const updated = await db
			.prepare(V106_SQL.update)
			.bind(...params('2101-01-02', 'business'), NEW)
			.run();
		expect(updated.meta.changes).toBe(1);
		expect((await db.prepare(V106_SQL.delete).bind(NEW).run()).meta.changes).toBe(1);
		expect(await db.prepare(V106_SQL.get).bind(NEW).first()).toBeNull();
	});

	it('edits a flight on a ticket and leaves it on the ticket', async () => {
		const updated = await db
			.prepare(V106_SQL.update)
			.bind(...params('2099-03-04', 'economy'), ECONOMY)
			.run();
		expect(updated.meta.changes).toBe(1);
		expect(await ticketOf(ECONOMY)).toBe(TICKET);
	});

	it('deletes a flight on a ticket and leaves the ticket and its other flight', async () => {
		expect((await db.prepare(V106_SQL.delete).bind(ECONOMY).run()).meta.changes).toBe(1);
		expect(await ticketOf(SAME_SECOND)).toBe(TICKET);
		expect(await db.prepare('SELECT count(*) AS n FROM tickets').first('n')).toBe(1);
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
				db.prepare(V106_SQL.importInsert).bind(rows(NEW)),
				db.prepare(V106_SQL.readByIds).bind(JSON.stringify([NEW]))
			]);
		expect((await db.prepare(V106_SQL.savedDuplicates).bind(rows(null)).all()).results).toEqual([]);
		const [, read] = await importBatch();
		expect(read.results).toMatchObject([{ uuid: NEW, cabin: 'premium_economy' }]);
		expect(await ticketOf(NEW)).toBeNull();
		await db.prepare(V106_SQL.delete).bind(NEW).run();
		await importBatch();
		await expect(importBatch()).rejects.toThrow(/NOT NULL|UNIQUE/);
	});

	it('corrects the PQP of a flight on a ticket, which stays on it', async () => {
		const update = (previousPqp: number) =>
			JSON.stringify([
				{ id: ECONOMY, pqp: 700, pqf: 1, previous_pqp: previousPqp, previous_pqf: 1 }
			]);
		expect((await db.prepare(V106_SQL.updateConflicts).bind(update(678)).all()).results).toEqual(
			[]
		);
		await db.batch([
			db.prepare(V106_SQL.updateGuard).bind(update(678)),
			db.prepare(V106_SQL.updatePqp).bind(update(678))
		]);
		expect(await db.prepare(V106_SQL.get).bind(ECONOMY).first()).toMatchObject({ pqp: 700 });
		expect(await ticketOf(ECONOMY)).toBe(TICKET);
		await expect(
			db.batch([
				db.prepare(V106_SQL.updateGuard).bind(update(678)),
				db.prepare(V106_SQL.updatePqp).bind(update(678))
			])
		).rejects.toThrow(/NOT NULL/);
	});

	it('reads every flight for the years', async () => {
		const { results } = await db.prepare(V106_SQL.years).all<{ cabin: string | null }>();
		expect(results.map((row) => row.cabin).sort()).toEqual(
			['economy', 'economy', 'premium_economy', 'premium_plus', null].sort()
		);
	});
});

describe("today's code, on schema version 10", () => {
	beforeEach(async () => {
		await insertVersion9Rows();
		await testDb!.applyMigration(10);
	});

	it('reads the flights saved before the migration on no ticket, each with its price', async () => {
		const prices = Object.fromEntries(
			(await listFlights(db)).map((flight) => [flight.id, [flight.ticketId, flight.price]])
		);
		expect(prices).toEqual({
			[ECONOMY]: [null, { cents: 12345, source: 'typed' }],
			// A typed price in euros, which counts as no price.
			[PREMIUM_PLUS]: [null, { cents: 67800, source: 'estimate' }],
			[ECONOMY_PLUS]: [null, { cents: 25000, source: 'estimate' }],
			[NO_PRICE]: [null, null],
			[SAME_SECOND]: [null, { cents: 12345, source: 'typed' }]
		});
	});

	it('gives the flights of a ticket their shares, and the export and the backup carry the ticket', async () => {
		await db.batch([
			insertInto('tickets', { uuid: TICKET, airfare_cents: 30001 }),
			db
				.prepare('UPDATE flights SET ticket_id = ?, price_cents = NULL WHERE uuid IN (?, ?)')
				.bind(TICKET, ECONOMY, SAME_SECOND)
		]);
		// Both have 678 PQP on one date, so the flight number orders them and SAME_SECOND, number 1,
		// comes first.
		expect(await getFlight(db, ECONOMY)).toMatchObject({
			ticketId: TICKET,
			priceCents: null,
			price: { cents: 15001, source: 'ticket' }
		});
		expect(await getFlight(db, SAME_SECOND)).toMatchObject({
			ticketId: TICKET,
			price: { cents: 15000, source: 'ticket' }
		});
		const exported = await readExport(db, new Date(0));
		expect(exported.schemaVersion).toBe(10);
		expect(exported.flights.find((flight) => flight.id === ECONOMY)).not.toHaveProperty('price');
		const content = await readBackupContent(db);
		expect(content.schemaVersion).toBe(10);
		expect(content.tables.find(({ name }) => name === 'tickets')?.rows).toHaveLength(1);
		const table = content.tables.find(({ name }) => name === 'flights');
		const ticketId = table!.columns.indexOf('ticket_id');
		expect(table!.rows.filter((row) => row[ticketId] === TICKET)).toHaveLength(2);
	});
});
