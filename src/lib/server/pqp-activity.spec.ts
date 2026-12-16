// Tests the `pqp_activity` table's only reader and writer against real D1, served by Miniflare's
// workerd, with the files in `migrations/` applied. Every value is fictional.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
	createPqpActivity,
	deletePqpActivity,
	findSavedActivityDuplicates,
	getPqpActivity,
	importPqpActivity,
	listPqpActivity,
	listPqpActivityOldestFirst,
	preparePqpActivityImport,
	readPqpActivityByIds,
	updatePqpActivity,
	type PqpActivityInput
} from './pqp-activity.ts';
import { startTestDb, type TestDb } from './test-support/miniflare-d1.ts';

const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const sample: PqpActivityInput = {
	activityDate: '2099-01-01',
	description: 'Fictional seat purchase',
	pqpTenths: 125,
	pqf: false,
	annualRecurring: false
};

const partner: PqpActivityInput = {
	activityDate: '2099-03-04',
	description: 'Fictional partner flight CDG-JNB',
	pqpTenths: 4000,
	pqf: true,
	annualRecurring: false
};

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

async function count(): Promise<number> {
	const row = await db.prepare('SELECT count(*) AS n FROM pqp_activity').first<{ n: number }>();
	return row?.n ?? -1;
}

describe('createPqpActivity and getPqpActivity', () => {
	it('round-trips every field under a lower-case UUIDv4', async () => {
		const id = await createPqpActivity(db, sample);
		expect(id).toMatch(uuidV4);
		expect(await getPqpActivity(db, id)).toEqual({ id, ...sample });
	});

	it('keeps a negative PQP and a PQF', async () => {
		const id = await createPqpActivity(db, { ...partner, pqpTenths: -4000 });
		expect(await getPqpActivity(db, id)).toMatchObject({
			pqpTenths: -4000,
			pqf: true,
			annualRecurring: false
		});
	});

	it('stores the PQP as an integer number of tenths', async () => {
		const id = await createPqpActivity(db, sample);
		const row = await db
			.prepare(
				'SELECT pqp_tenths, typeof(pqp_tenths) AS kind, pqf FROM pqp_activity WHERE uuid = ?'
			)
			.bind(id)
			.first();
		expect(row).toEqual({ pqp_tenths: 125, kind: 'integer', pqf: 0 });
	});

	it('answers null for an id that is not saved', async () => {
		expect(await getPqpActivity(db, '99999999-9999-4999-8999-999999999999')).toBeNull();
	});

	it('throws when the table refuses the row', async () => {
		await expect(createPqpActivity(db, { ...sample, pqpTenths: 0 })).rejects.toThrow(/constraint/i);
		await expect(createPqpActivity(db, { ...sample, pqpTenths: 12.5 })).rejects.toThrow(
			/constraint/i
		);
		expect(await count()).toBe(0);
	});
});

describe('listPqpActivity', () => {
	it('lists the newest activity date first, and the newest added first within a date', async () => {
		const older = await createPqpActivity(db, { ...sample, activityDate: '2098-12-31' });
		const first = await createPqpActivity(db, sample);
		const newer = await createPqpActivity(db, partner);
		await db
			.prepare("UPDATE pqp_activity SET created_at = '2000-01-01 00:00:00' WHERE uuid = ?")
			.bind(first)
			.run();
		const second = await createPqpActivity(db, { ...sample, description: 'Fictional upgrade' });
		expect((await listPqpActivity(db)).map((row) => row.id)).toEqual([newer, second, first, older]);
	});

	it('lists the rows of one import, saved in the same second, later in the import first', async () => {
		const earlier = await createPqpActivity(db, { ...sample, description: 'Fictional earlier' });
		await db
			.prepare("UPDATE pqp_activity SET created_at = '2000-01-01 00:00:00' WHERE uuid = ?")
			.bind(earlier)
			.run();
		const imported = await importPqpActivity(
			db,
			Array.from({ length: 5 }, (_, index) => ({ ...sample, pqpTenths: index + 1 }))
		);
		const listed = await listPqpActivity(db);
		expect(listed.map((row) => row.id)).toEqual([
			...imported.map((row) => row.id).reverse(),
			earlier
		]);
		expect(listed.map((row) => row.pqpTenths)).toEqual([5, 4, 3, 2, 1, 125]);
	});

	it('answers an empty list for an empty table', async () => {
		expect(await listPqpActivity(db)).toEqual([]);
	});

	it('is exactly the reverse of the oldest-first order the import page reads', async () => {
		// Dates, times saved and rowids that tie in every way the orders can: two dates, two rows
		// saved in one second on one of them, and an import saved in one second on the other.
		const a = await createPqpActivity(db, sample);
		const b = await createPqpActivity(db, { ...sample, description: 'Fictional upgrade' });
		const c = await createPqpActivity(db, { ...sample, activityDate: '2098-12-31' });
		for (const id of [a, b, c]) {
			await db
				.prepare("UPDATE pqp_activity SET created_at = '2000-01-01 00:00:00' WHERE uuid = ?")
				.bind(id)
				.run();
		}
		await importPqpActivity(
			db,
			Array.from({ length: 3 }, (_, index) => ({ ...partner, pqpTenths: index + 1 }))
		);
		const newestFirst = (await listPqpActivity(db)).map((row) => row.id);
		const oldestFirst = (await listPqpActivityOldestFirst(db)).map((row) => row.id);
		expect(newestFirst).toHaveLength(6);
		expect(newestFirst).toEqual([...oldestFirst].reverse());
		expect(newestFirst.slice(3)).toEqual([b, a, c]);
	});
});

describe('updatePqpActivity', () => {
	it('replaces every field and sets updated_at', async () => {
		const id = await createPqpActivity(db, sample);
		await db
			.prepare("UPDATE pqp_activity SET updated_at = '2000-01-01 00:00:00' WHERE uuid = ?")
			.bind(id)
			.run();
		expect(await updatePqpActivity(db, id, partner)).toBe(true);
		expect(await getPqpActivity(db, id)).toEqual({ id, ...partner });
		const row = await db
			.prepare('SELECT updated_at FROM pqp_activity WHERE uuid = ?')
			.bind(id)
			.first<{ updated_at: string }>();
		expect(row?.updated_at).not.toBe('2000-01-01 00:00:00');
	});

	it('answers false for an id that is not saved', async () => {
		expect(await updatePqpActivity(db, '99999999-9999-4999-8999-999999999999', sample)).toBe(false);
	});
});

describe('deletePqpActivity', () => {
	it('deletes the row and answers false the second time', async () => {
		const id = await createPqpActivity(db, sample);
		const kept = await createPqpActivity(db, partner);
		expect(await deletePqpActivity(db, id)).toBe(true);
		expect(await getPqpActivity(db, id)).toBeNull();
		expect(await deletePqpActivity(db, id)).toBe(false);
		expect(await getPqpActivity(db, kept)).not.toBeNull();
	});
});

describe('importPqpActivity', () => {
	it('saves every row and returns them in the order given', async () => {
		const inputs = [sample, partner, { ...sample, description: 'Fictional starter PQP' }];
		const saved = await importPqpActivity(db, inputs);
		expect(saved.map((row) => ({ ...row, id: undefined }))).toEqual(
			inputs.map((input) => ({ ...input, id: undefined }))
		);
		for (const row of saved) {
			expect(row.id).toMatch(uuidV4);
			expect(await getPqpActivity(db, row.id)).toEqual(row);
		}
		expect(new Set(saved.map((row) => row.id)).size).toBe(3);
	});

	it('saves nothing for no rows', async () => {
		expect(await importPqpActivity(db, [])).toEqual([]);
		expect(preparePqpActivityImport(db, [])).toEqual({ ids: [], statements: [] });
	});

	it('saves none of the rows when one is refused', async () => {
		await expect(
			importPqpActivity(db, [sample, { ...partner, pqpTenths: 0 }, sample])
		).rejects.toThrow(/constraint/i);
		expect(await count()).toBe(0);
	});

	it('keeps types: integer tenths, 0 or 1 for PQF and text that looks like a number', async () => {
		const [row] = await importPqpActivity(db, [{ ...sample, description: '12.5', pqf: true }]);
		const stored = await db
			.prepare(
				'SELECT typeof(pqp_tenths) AS tenths, typeof(pqf) AS pqf, typeof(description) AS description FROM pqp_activity WHERE uuid = ?'
			)
			.bind(row.id)
			.first();
		expect(stored).toEqual({ tenths: 'integer', pqf: 'integer', description: 'text' });
		expect(row.description).toBe('12.5');
	});

	it('sends one statement with one bound parameter for many rows', async () => {
		const inputs = Array.from({ length: 500 }, (_, index) => ({
			...sample,
			pqpTenths: index + 1
		}));
		const { ids, statements } = preparePqpActivityImport(db, inputs);
		expect(statements).toHaveLength(1);
		await db.batch(statements);
		const saved = await readPqpActivityByIds(db, ids);
		expect(saved.map((row) => row.pqpTenths)).toEqual(inputs.map((input) => input.pqpTenths));
	});
});

describe('preparePqpActivityImport, in a batch with other statements', () => {
	const flightInsert =
		'INSERT INTO flights (uuid, departure_date, origin, destination, flight_number, pqp, pqf) VALUES (?, ?, ?, ?, ?, ?, ?)';
	const FLIGHT = '5151515a-bbbb-4ccc-8ddd-eeeeeeeeeeee';

	it('saves the rows with the other statements', async () => {
		const { ids, statements } = preparePqpActivityImport(db, [sample, partner]);
		await db.batch([
			db.prepare(flightInsert).bind(FLIGHT, '2099-01-01', 'SFO', 'ORD', 1234, 500, 0),
			...statements
		]);
		expect(await readPqpActivityByIds(db, ids)).toHaveLength(2);
		expect(await db.prepare('SELECT count(*) AS n FROM flights').first('n')).toBe(1);
	});

	it('saves none of the rows when another statement of the batch fails', async () => {
		const { statements } = preparePqpActivityImport(db, [sample, partner]);
		await expect(
			db.batch([
				...statements,
				// The origin and destination are the same, which the flights table refuses.
				db.prepare(flightInsert).bind(FLIGHT, '2099-01-01', 'SFO', 'SFO', 1234, 500, 0)
			])
		).rejects.toThrow(/constraint/i);
		expect(await count()).toBe(0);
	});
});

describe('findSavedActivityDuplicates', () => {
	it('names the saved rows of a key in order, one for each copy, in the import’s order', async () => {
		const first = await createPqpActivity(db, { ...sample, pqf: true });
		const second = await createPqpActivity(db, sample);
		const found = await findSavedActivityDuplicates(db, [
			partner,
			sample,
			{ ...sample, description: 'fictional seat purchase' },
			{ ...sample, pqpTenths: 126 },
			{ ...sample, activityDate: '2099-01-02' },
			sample,
			sample
		]);
		// The import's three copies of the key are its copies 1 to 3, and two are saved.
		expect(found).toEqual([
			{ index: 1, savedId: first },
			{ index: 5, savedId: second }
		]);
	});

	it('takes copy j for a duplicate when savedCopies + j is at most the saved count', async () => {
		const ids: string[] = [];
		for (let i = 0; i < 3; i++) ids.push(await createPqpActivity(db, sample));
		const copies = (k: number, savedCopies: number) =>
			Array.from({ length: k }, () => ({ ...sample, savedCopies }));
		// Three are saved. The caller saw 3 and sends 1 more, which is not a duplicate.
		expect(await findSavedActivityDuplicates(db, copies(1, 3))).toEqual([]);
		// The caller saw 1 and sends 2, the key's copies 2 and 3, which are saved rows 2 and 3.
		expect(await findSavedActivityDuplicates(db, copies(2, 1))).toEqual([
			{ index: 0, savedId: ids[1] },
			{ index: 1, savedId: ids[2] }
		]);
		// The caller saw 2 and sends 2: copy 3 is saved, and copy 4 is not.
		expect(await findSavedActivityDuplicates(db, copies(2, 2))).toEqual([
			{ index: 0, savedId: ids[2] }
		]);
		// The caller saw more than are saved, so none is a duplicate.
		expect(await findSavedActivityDuplicates(db, copies(1, 5))).toEqual([]);
	});

	it('finds none for no rows', async () => {
		expect(await findSavedActivityDuplicates(db, [])).toEqual([]);
	});
});

describe('preparePqpActivityImport with its guard', () => {
	it('saves rows that are not saved', async () => {
		const { ids, statements } = preparePqpActivityImport(db, [sample, partner], { guard: true });
		await db.batch(statements);
		expect(await readPqpActivityByIds(db, ids)).toHaveLength(2);
	});

	it('saves every copy of a key in one import, m = 0 and n = 2', async () => {
		await db.batch(preparePqpActivityImport(db, [sample, sample], { guard: true }).statements);
		expect(await count()).toBe(2);
	});

	it('saves more copies of a saved key when savedCopies counts the saved one, m = 1 and n = 3', async () => {
		await createPqpActivity(db, sample);
		const copy = { ...sample, savedCopies: 1 };
		await db.batch(preparePqpActivityImport(db, [copy, partner, copy], { guard: true }).statements);
		expect(await count()).toBe(4);
	});

	it('saves when fewer rows are saved than savedCopies, which leaves no more than the file holds', async () => {
		await db.batch(
			preparePqpActivityImport(db, [{ ...sample, savedCopies: 1 }], { guard: true }).statements
		);
		expect(await count()).toBe(1);
	});

	it('fails, and saves nothing, when a row was saved after the statement was prepared', async () => {
		const { statements } = preparePqpActivityImport(db, [partner, sample], { guard: true });
		const savedId = await createPqpActivity(db, { ...sample, pqf: true });
		await expect(db.batch(statements)).rejects.toThrow(/NOT NULL/i);
		expect((await listPqpActivity(db)).map((row) => row.id)).toEqual([savedId]);
	});

	it('fails, and saves nothing, when more rows of a key are saved than savedCopies', async () => {
		await createPqpActivity(db, sample);
		await createPqpActivity(db, sample);
		const copy = { ...sample, savedCopies: 1 };
		await expect(
			db.batch(preparePqpActivityImport(db, [partner, copy], { guard: true }).statements)
		).rejects.toThrow(/NOT NULL/i);
		expect(await count()).toBe(2);
	});

	it('lets only the first of two imports prepared from one count save, so n copies are saved', async () => {
		// Both are prepared when one copy of the key is saved, from a file with n = 3.
		await createPqpActivity(db, sample);
		const copies = [
			{ ...sample, savedCopies: 1 },
			{ ...sample, savedCopies: 1 }
		];
		const one = preparePqpActivityImport(db, copies, { guard: true });
		const two = preparePqpActivityImport(db, copies, { guard: true });
		await db.batch(one.statements);
		await expect(db.batch(two.statements)).rejects.toThrow(/NOT NULL/i);
		expect(await count()).toBe(3);
	});

	it('does not refuse a saved row without the guard', async () => {
		await createPqpActivity(db, sample);
		await db.batch(preparePqpActivityImport(db, [sample]).statements);
		expect(await count()).toBe(2);
	});
});

describe('readPqpActivityByIds', () => {
	it('throws when an id is not saved', async () => {
		const id = await createPqpActivity(db, sample);
		await expect(
			readPqpActivityByIds(db, [id, '99999999-9999-4999-8999-999999999999'])
		).rejects.toThrow(/cannot be read/);
	});
});
