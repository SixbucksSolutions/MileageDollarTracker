// Tests migration 0008, which adds the column `annual_recurring` to `pqp_activity`, against real D1
// and the real migration file, applied to schema version 7. Every value is fictional.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { readBackupContent } from './backup.ts';
import { readExport } from './export.ts';
import { addWithKey, bodySha256 } from './idempotency.ts';
import {
	createPqpActivity,
	getPqpActivity,
	listPqpActivity,
	pqpActivityBodySha256
} from './pqp-activity.ts';
import { startTestDb, type TestDb } from './test-support/miniflare-d1.ts';
import {
	V103_SQL,
	v103Create,
	v103Delete,
	v103ImportRows,
	v103Insert,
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
	// Every test starts at version 7, and applies 0008 itself when it needs to.
	await testDb?.reset(7);
});

afterAll(async () => {
	await testDb?.dispose();
});

const activity: V103Activity = {
	activityDate: '2099-03-04',
	description: 'Fictional seat purchase',
	pqpTenths: 125,
	pqf: false
};

type Column = {
	name: string;
	type: string;
	notnull: number;
	dflt_value: string | null;
	pk: number;
};

async function columns(): Promise<Column[]> {
	const { results } = await db
		.prepare(
			'SELECT name, type, "notnull", dflt_value, pk FROM pragma_table_info(\'pqp_activity\')'
		)
		.all<Column>();
	return results;
}

async function schemaVersion(): Promise<number | undefined> {
	const row = await db
		.prepare('SELECT version FROM schema_version ORDER BY version DESC LIMIT 1')
		.first<{ version: number }>();
	return row?.version;
}

/** Every row with its rowid, in rowid order. */
async function rowsWithRowid(): Promise<Record<string, unknown>[]> {
	return (await db.prepare('SELECT rowid AS rid, * FROM pqp_activity ORDER BY rowid').all())
		.results;
}

/** The marks of every row, in rowid order. */
async function marks(): Promise<unknown[]> {
	return (await rowsWithRowid()).map((row) => row.annual_recurring);
}

describe('migration 0008, on schema version 7', () => {
	it('adds annual_recurring as the last column, NOT NULL and 0, and records version 8', async () => {
		const before = await columns();
		expect(before).toHaveLength(7);
		expect(await schemaVersion()).toBe(7);
		await testDb!.applyMigration(8);
		expect(await columns()).toEqual([
			...before,
			{ name: 'annual_recurring', type: 'INTEGER', notnull: 1, dflt_value: '0', pk: 0 }
		]);
		expect(await schemaVersion()).toBe(8);
	});

	it('marks no saved row, and leaves the rest of each row and its rowid as they were', async () => {
		const removed = await v103Create(db, activity);
		await v103Create(db, { ...activity, activityDate: '2099-05-06', pqf: true });
		await v103Create(db, { ...activity, pqpTenths: -125 });
		// A gap in the rowids shows that the rows keep theirs, and are not numbered again.
		await v103Delete(db, removed);
		const before = await rowsWithRowid();
		expect(before.map((row) => row.rid)).toEqual([2, 3]);
		await testDb!.applyMigration(8);
		expect(await rowsWithRowid()).toEqual(before.map((row) => ({ ...row, annual_recurring: 0 })));
	});

	it('changes nothing when it fails, because the file runs as one batch', async () => {
		// A version 8 row already present makes the last statement fail.
		await db.prepare('INSERT INTO schema_version (version) VALUES (8)').run();
		const before = await columns();
		await expect(testDb!.applyMigration(8)).rejects.toThrow(/UNIQUE/);
		expect(await columns()).toEqual(before);
	});
});

describe('the code already deployed, run against schema version 8', () => {
	// The deployed code is v1.03's, whose statements `pqp-activity-v1-03.ts` keeps word for word.
	beforeEach(async () => {
		await testDb!.applyMigration(8);
	});

	it('adds, lists, reads, edits and deletes rows, and each it adds is not marked', async () => {
		const id = await v103Create(db, activity);
		const saved = {
			uuid: id,
			activity_date: '2099-03-04',
			description: 'Fictional seat purchase',
			pqp_tenths: 125,
			pqf: 0
		};
		expect((await db.prepare(V103_SQL.list).all()).results).toEqual([saved]);
		expect((await db.prepare(V103_SQL.listOldestFirst).all()).results).toEqual([saved]);
		expect(await db.prepare(V103_SQL.get).bind(id).first()).toEqual(saved);
		expect(await marks()).toEqual([0]);
		expect(await v103Update(db, id, { ...activity, pqpTenths: 126 })).toBe(true);
		expect(await db.prepare(V103_SQL.get).bind(id).first()).toEqual({ ...saved, pqp_tenths: 126 });
		expect(await v103Delete(db, id)).toBe(true);
		expect(await marks()).toEqual([]);
	});

	it('leaves a mark alone when it edits the row', async () => {
		const id = await createPqpActivity(db, { ...activity, annualRecurring: true });
		expect(await v103Update(db, id, { ...activity, pqpTenths: 126 })).toBe(true);
		expect(await getPqpActivity(db, id)).toMatchObject({ pqpTenths: 126, annualRecurring: true });
	});

	it('imports rows unmarked, and its guard still refuses a saved one', async () => {
		const id = crypto.randomUUID();
		const rows = [{ ...activity, id, savedCopies: 0 }];
		const importBatch = () =>
			db.batch([
				db.prepare(V103_SQL.importGuard).bind(v103ImportRows([{ ...rows[0], id: null }])),
				db.prepare(V103_SQL.importInsert).bind(v103ImportRows(rows))
			]);
		const duplicates = async () =>
			(await db.prepare(V103_SQL.savedDuplicates).bind(v103ImportRows(rows)).all()).results;
		expect(await duplicates()).toEqual([]);
		await importBatch();
		const read = await db
			.prepare(V103_SQL.readByIds)
			.bind(JSON.stringify([id]))
			.all();
		expect(read.results).toMatchObject([{ uuid: id, pqp_tenths: 125, pqf: 0 }]);
		expect(await duplicates()).toEqual([{ idx: 0, uuid: id }]);
		await expect(importBatch()).rejects.toThrow(/NOT NULL/);
		expect(await marks()).toEqual([0]);
	});

	it("saves a keyed add, whose retry today's code answers as a repeat", async () => {
		const key = '00000000-0000-4000-8000-0000000000aa';
		const now = new Date('2099-03-04T05:06:07Z');
		// The v1.03 code hashed the four fields it knew.
		const added = await addWithKey(db, {
			key,
			resource: 'pqp-activity',
			bodySha256: await bodySha256({ ...activity }),
			now,
			insert: (id) => v103Insert(db, id, activity)
		});
		expect(added.kind).toBe('created');
		const retried = await addWithKey(db, {
			key,
			resource: 'pqp-activity',
			bodySha256: await pqpActivityBodySha256({ ...activity, annualRecurring: false }),
			now,
			insert: () => {
				throw new Error('A repeat MUST NOT insert a row.');
			}
		});
		expect(retried).toEqual({ ...added, kind: 'repeat' });
	});

	it('backs up the new column, because the backup reads the columns when it runs', async () => {
		// The backup's code is today's, which this migration's change leaves as it was in v1.03.
		await createPqpActivity(db, { ...activity, annualRecurring: true });
		const content = await readBackupContent(db);
		expect(content.schemaVersion).toBe(8);
		const table = content.tables.find(({ name }) => name === 'pqp_activity');
		expect(table?.columns.at(-1)).toBe('annual_recurring');
		expect(table?.rows.map((row) => row.at(-1))).toEqual([1]);
	});
});

describe("today's code, on rows the deployed code saved", () => {
	it('reads each as not annual recurring, in the list and in the export', async () => {
		const id = await v103Create(db, activity);
		await testDb!.applyMigration(8);
		expect(await listPqpActivity(db)).toEqual([{ ...activity, id, annualRecurring: false }]);
		// The export reads the flights too, which today's code reads with the table of migration 0010.
		await testDb!.applyMigrationsAfter(8);
		const { schemaVersion: version, activity: rows } = await readExport(db, new Date(0));
		expect(version).toBe(10);
		expect(rows).toMatchObject([{ id, annualRecurring: false }]);
	});
});

describe('the annual_recurring column', () => {
	beforeEach(async () => {
		await testDb!.applyMigration(8);
	});

	const update = (value: unknown) =>
		db.prepare('UPDATE pqp_activity SET annual_recurring = ?').bind(value).run();

	it('accepts 0 and 1', async () => {
		await v103Create(db, activity);
		await update(1);
		expect(await marks()).toEqual([1]);
		await update(0);
		expect(await marks()).toEqual([0]);
	});

	it.each([
		['2', 2],
		['-1', -1],
		['a fraction', 0.5],
		['text', 'true'],
		['null', null]
	])('refuses %s', async (_, value) => {
		await v103Create(db, activity);
		await expect(update(value)).rejects.toThrow(/constraint/i);
		expect(await marks()).toEqual([0]);
	});
});
