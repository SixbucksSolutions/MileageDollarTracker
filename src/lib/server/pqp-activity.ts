// The only code that reads or writes the `pqp_activity` table.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// Every query MUST use bound parameters, and a value MUST NOT be interpolated into SQL. PQP is a
// whole number of tenths, `pqpTenths`, as the table stores it, and nothing here converts it to a
// float; `pqp-activity-rules.ts` converts to and from PQP.
//
// A row's id is a UUIDv4, kept in the `uuid` column, which is the table's primary key, and written
// here from `crypto.randomUUID()`. A query keys on `uuid`, and an update never changes it.
//
// A caller MUST check its input with `checkPqpActivity` first. The table's CHECK constraints are a
// last line of defence, and a refusal from them is thrown as an unexpected failure.

import { activityDuplicateKey } from '#lib/flight-import.ts';
import type { PqpActivityFields } from '#lib/pqp-activity-rules.ts';
import { addWithKey, bodySha256, type KeyedAddResult } from './idempotency.ts';

/** The fields of a PQP activity row that a caller supplies, as `checkPqpActivity` returns them. */
export type PqpActivityInput = PqpActivityFields;

/** A stored PQP activity row: its input fields and its id, which is its UUIDv4 in lower case. */
export type PqpActivity = PqpActivityInput & { id: string };

type PqpActivityRow = {
	uuid: string;
	activity_date: string;
	description: string;
	pqp_tenths: number;
	pqf: number;
	annual_recurring: number;
};

const columns = 'uuid, activity_date, description, pqp_tenths, pqf, annual_recurring';

// The columns an update replaces. An insert adds `uuid` in front of them, and an update never
// touches it.
const writeColumns = ['activity_date', 'description', 'pqp_tenths', 'pqf', 'annual_recurring'];

function toActivity(row: PqpActivityRow): PqpActivity {
	return {
		id: row.uuid,
		activityDate: row.activity_date,
		description: row.description,
		pqpTenths: row.pqp_tenths,
		pqf: row.pqf === 1,
		annualRecurring: row.annual_recurring === 1
	};
}

/** The values of a row's input in the column order of `writeColumns`, ready to bind. */
function toParams(input: PqpActivityInput): (string | number)[] {
	return [
		input.activityDate,
		input.description,
		input.pqpTenths,
		input.pqf ? 1 : 0,
		input.annualRecurring ? 1 : 0
	];
}

/**
 * Lists every row, newest activity date first and, within a date, newest added first. Rows added in
 * the same second, such as the rows of one import, are ordered by rowid, newest first, so that a
 * row later in an import comes before an earlier one, the same on every call. The rowid follows the
 * order of the writes only until the rows are written again. A restore from a backup writes them
 * in uuid order, so after one the rows of one second are listed in the reverse order of their
 * uuids, and a migration that rebuilds the table sets the rowids in the order it copies the rows.
 * It is exactly the reverse of
 * {@link listPqpActivityOldestFirst}, and this order is part of the API's contract from version
 * `2026-12-14` (card #96).
 *
 * Throws when the database fails, so a caller sees the failure instead of an empty list.
 */
export async function listPqpActivity(db: D1Database): Promise<PqpActivity[]> {
	return pqpActivityOf(await prepareListPqpActivity(db).all());
}

/**
 * Prepares the read of {@link listPqpActivity}, without running it, so that a caller can put it in
 * one D1 batch with other reads, such as the export does, and read every table at one moment. Its
 * result is turned into rows by {@link pqpActivityOf}.
 */
export function prepareListPqpActivity(db: D1Database): D1PreparedStatement {
	return db
		.prepare(
			`SELECT ${columns} FROM pqp_activity ORDER BY activity_date DESC, created_at DESC, rowid DESC`
		)
		.bind();
}

/** The rows of the result of {@link prepareListPqpActivity}'s statement, in its order. */
export function pqpActivityOf(result: D1Result<unknown>): PqpActivity[] {
	return (result.results as PqpActivityRow[]).map(toActivity);
}

/**
 * Lists every row oldest first: by activity date, then by when it was added, then by rowid, all
 * ascending. Within one key, whose rows share a date, that is the order in which
 * `findSavedActivityDuplicates` numbers the key's saved rows, so the import page's preview, which
 * reads this order, names the same saved row for a copy as the server's 409 does.
 *
 * Throws when the database fails, so a caller sees the failure instead of an empty list.
 */
export async function listPqpActivityOldestFirst(db: D1Database): Promise<PqpActivity[]> {
	const { results } = await db
		.prepare(`SELECT ${columns} FROM pqp_activity ORDER BY activity_date, created_at, rowid`)
		.bind()
		.all<PqpActivityRow>();
	return results.map(toActivity);
}

/** Reads one row. Returns null when no row has that id, and throws when the database fails. */
export async function getPqpActivity(db: D1Database, id: string): Promise<PqpActivity | null> {
	const row = await db
		.prepare(`SELECT ${columns} FROM pqp_activity WHERE uuid = ?`)
		.bind(id)
		.first<PqpActivityRow>();
	return row ? toActivity(row) : null;
}

/**
 * Stores a new row under a fresh `crypto.randomUUID()` and returns that id. Throws when the
 * database refuses the row or fails.
 */
export async function createPqpActivity(db: D1Database, input: PqpActivityInput): Promise<string> {
	const id = crypto.randomUUID();
	await prepareInsertPqpActivity(db, id, input).run();
	return id;
}

/** Prepares the INSERT of a new row under `id`, without running it. */
function prepareInsertPqpActivity(
	db: D1Database,
	id: string,
	input: PqpActivityInput
): D1PreparedStatement {
	const insertColumns = ['uuid', ...writeColumns];
	const placeholders = insertColumns.map(() => '?').join(', ');
	return db
		.prepare(`INSERT INTO pqp_activity (${insertColumns.join(', ')}) VALUES (${placeholders})`)
		.bind(id, ...toParams(input));
}

/**
 * The SHA-256 of a row's body as an `Idempotency-Key` compares it: its input fields by name,
 * PQP as whole tenths, in the canonical form that `idempotency.ts` describes. `annualRecurring` is in
 * it only when it is true, so that a body without the mark hashes as it did before the field existed.
 */
export function pqpActivityBodySha256(input: PqpActivityInput): Promise<string> {
	return bodySha256({
		activityDate: input.activityDate,
		description: input.description,
		pqpTenths: input.pqpTenths,
		pqf: input.pqf,
		...(input.annualRecurring ? { annualRecurring: true } : {})
	});
}

/**
 * Stores a new row for an add that carries an `Idempotency-Key`, by the rules of
 * `idempotency.ts`: the key and the row are saved in one batch, and a key that an earlier add saved
 * answers the add without saving anything. Throws when the database refuses the row or fails.
 */
export async function createPqpActivityWithKey(
	db: D1Database,
	input: PqpActivityInput,
	key: string,
	now: Date = new Date()
): Promise<KeyedAddResult> {
	return addWithKey(db, {
		key,
		resource: 'pqp-activity',
		bodySha256: await pqpActivityBodySha256(input),
		now,
		insert: (id) => prepareInsertPqpActivity(db, id, input)
	});
}

/**
 * Replaces every input field of a row and sets `updated_at` to the current time.
 *
 * Returns false when no row has that id. Throws when the database refuses the row or fails.
 */
export async function updatePqpActivity(
	db: D1Database,
	id: string,
	input: PqpActivityInput
): Promise<boolean> {
	const assignments = writeColumns.map((column) => `${column} = ?`).join(', ');
	const result = await db
		.prepare(`UPDATE pqp_activity SET ${assignments}, updated_at = datetime('now') WHERE uuid = ?`)
		.bind(...toParams(input), id)
		.run();
	return result.meta.changes > 0;
}

/** Deletes a row. Returns false when no row has that id, and throws when the database fails. */
export async function deletePqpActivity(db: D1Database, id: string): Promise<boolean> {
	const result = await db.prepare('DELETE FROM pqp_activity WHERE uuid = ?').bind(id).run();
	return result.meta.changes > 0;
}

/** The statements of an import of rows, for a caller to run in a D1 batch of its own. */
export type PqpActivityImportStatements = {
	/** The id each row is saved under, in the order given. */
	ids: string[];
	/** The statements that insert the rows, empty when there are none. */
	statements: D1PreparedStatement[];
};

/**
 * The rows of an import as one JSON array, each with its uuid, or null for none, its columns, and
 * `saved_copies`, its `savedCopies` or 0.
 */
function rowsJson(inputs: readonly PqpActivityImportInput[], ids: readonly string[] = []): string {
	return JSON.stringify(
		inputs.map((input, index) => {
			const values = toParams(input);
			const row: Record<string, string | number | null> = { uuid: ids[index] ?? null };
			writeColumns.forEach((column, at) => (row[column] = values[at]));
			row.saved_copies = input.savedCopies ?? 0;
			return row;
		})
	);
}

/**
 * True when the row in the JSON element `j` has the same date, description and PQP as the saved
 * row `a`: the key of `activityDuplicateKey` in `flight-import.ts`. Text is compared byte for
 * byte, as that key compares it.
 */
const sameActivity = ['activity_date', 'description', 'pqp_tenths']
	.map((column) => `a.${column} = json_extract(j.value, '$.${column}')`)
	.join(' AND ');

// The rule for copies, which the import endpoint and the import page's preview both apply (card
// #64, Terry, 2026-12-10: "Save every copy"). RFC 2119 keywords; the capitals are load-bearing.
//
// - Rows with the same date, description and PQP are copies of one key. Copies in one import MUST
//   NOT be treated as duplicates of each other: each is saved.
// - Each row of an import carries `savedCopies`, e: the number of saved rows of its key that the
//   caller counted when it chose what to send. The import page sends max(n - e, 0) copies of a key
//   that its file holds n times, each with e, so that the file's n copies are saved once in all.
// - The k copies of a key in an import stand for that key's copies e + 1 to e + k. If the database
//   holds m rows of the key, copy j (1-based, in the import's order) is a duplicate when
//   e + j <= m, and it names the key's (e + j)-th saved row, oldest first. So the import MUST be
//   refused when m > e, for any key, and otherwise saves every copy, leaving m + k <= e + k rows.
// - The check MUST run inside the D1 batch that inserts the rows, as `preparePqpActivityImport`'s
//   guard does, so that no import can land between the check and the insert. Each import that
//   succeeds then leaves at most e + k rows of each key, which is the file's n, so two imports of
//   one file racing cannot save more than n copies: the second's guard sees the first's rows and
//   fails, and its whole batch, flights included, is rolled back.
// - A caller that sends no `savedCopies` sends e = 0, so a single row is refused when any row of
//   its key is saved, as before the rule.

/** A row of an import as the import saves it: its fields and its `savedCopies`, 0 when absent. */
export type PqpActivityImportInput = PqpActivityInput & { savedCopies?: number };

/** A row of an import that is already saved: its index in the import, and the saved row's id. */
export interface SavedActivityDuplicate {
	index: number;
	savedId: string;
}

/**
 * Finds the rows of an import that are already saved, by the rule for copies above: copy j of a key
 * is a duplicate when its `savedCopies` plus j is at most the number of saved rows of the key, and
 * it names the saved row at that position, oldest first. It returns one entry for each such row,
 * in the import's order, and none exactly when the import's guard would pass. It reads the table
 * once, whatever the number of rows. Throws when the database fails.
 */
export async function findSavedActivityDuplicates(
	db: D1Database,
	inputs: readonly PqpActivityImportInput[]
): Promise<SavedActivityDuplicate[]> {
	if (inputs.length === 0) return [];
	const { results } = await db
		.prepare(
			`SELECT CAST(j.key AS INTEGER) AS idx, a.uuid AS uuid FROM json_each(?1) AS j ` +
				`JOIN pqp_activity AS a ON ${sameActivity} ORDER BY idx, a.created_at, a.rowid`
		)
		.bind(rowsJson(inputs))
		.all<{ idx: number; uuid: string }>();
	/** The saved rows of each row's key, oldest first, by the row's index. */
	const savedByIndex = new Map<number, string[]>();
	for (const { idx, uuid } of results) {
		const saved = savedByIndex.get(idx);
		if (saved === undefined) savedByIndex.set(idx, [uuid]);
		else saved.push(uuid);
	}
	const copiesByKey = new Map<string, number>();
	const found: SavedActivityDuplicate[] = [];
	inputs.forEach((input, index) => {
		const key = activityDuplicateKey(input);
		const copy = (copiesByKey.get(key) ?? 0) + 1;
		copiesByKey.set(key, copy);
		const savedId = savedByIndex.get(index)?.[(input.savedCopies ?? 0) + copy - 1];
		if (savedId !== undefined) found.push({ index, savedId });
	});
	return found;
}

export interface PqpActivityImportOptions {
	/**
	 * When true, the statements begin with a guard that makes the batch fail when any key of the
	 * import has more saved rows than its rows' `savedCopies`, by the rule for copies above. The
	 * guard runs in the batch's transaction, so a row saved after the caller's own check is still
	 * seen.
	 */
	guard?: boolean;
}

/**
 * Prepares the insert of every row of an import, each under a fresh `crypto.randomUUID()`, without
 * running it, so that a caller can put it in one D1 batch with other statements, such as the
 * flights of the same import, and D1 saves all of them or none. D1 runs a batch as one
 * transaction, so a row the table refuses rolls back every statement of the batch.
 *
 * The rows travel as one JSON array, read with `json_each` as a single bound parameter, so that
 * the number of rows does not count against D1's limit of bound parameters per statement. It
 * prepares one statement for the insert, whatever the number of rows, one more for the guard, and
 * none for no rows.
 *
 * The guard is a statement of its own, before the insert: it inserts a row with a null uuid, which
 * the table's NOT NULL refuses, for each row of the import whose key has more saved rows than its
 * `savedCopies`, and inserts nothing otherwise. Because it runs before the import's own insert, it
 * counts only rows saved before this batch, however SQLite orders the reads and writes of one
 * statement.
 */
export function preparePqpActivityImport(
	db: D1Database,
	inputs: readonly PqpActivityImportInput[],
	options: PqpActivityImportOptions = {}
): PqpActivityImportStatements {
	if (inputs.length === 0) return { ids: [], statements: [] };
	const ids = inputs.map(() => crypto.randomUUID());
	const insertColumns = ['uuid', ...writeColumns];
	const values = writeColumns.map((column) => `json_extract(j.value, '$.${column}')`);
	const statements: D1PreparedStatement[] = [];
	if (options.guard) {
		statements.push(
			db
				.prepare(
					`INSERT INTO pqp_activity (${insertColumns.join(', ')}) ` +
						`SELECT NULL, ${values.join(', ')} FROM json_each(?1) AS j ` +
						`WHERE (SELECT count(*) FROM pqp_activity AS a WHERE ${sameActivity}) > ` +
						`json_extract(j.value, '$.saved_copies')`
				)
				.bind(rowsJson(inputs))
		);
	}
	statements.push(
		db
			.prepare(
				`INSERT INTO pqp_activity (${insertColumns.join(', ')}) ` +
					`SELECT json_extract(j.value, '$.uuid'), ${values.join(', ')} ` +
					`FROM json_each(?1) AS j ORDER BY j.key`
			)
			.bind(rowsJson(inputs, ids))
	);
	return { ids, statements };
}

/**
 * Reads the rows with the given ids, in the order of `ids`. Throws when one of them is missing,
 * which after an import that succeeded means the database failed.
 */
export async function readPqpActivityByIds(
	db: D1Database,
	ids: readonly string[]
): Promise<PqpActivity[]> {
	if (ids.length === 0) return [];
	const { results } = await db
		.prepare(`SELECT ${columns} FROM pqp_activity WHERE uuid IN (SELECT value FROM json_each(?1))`)
		.bind(JSON.stringify(ids))
		.all<PqpActivityRow>();
	const byId = new Map(results.map((row) => [row.uuid, toActivity(row)]));
	return ids.map((id) => {
		const activity = byId.get(id);
		if (activity === undefined)
			throw new Error('A PQP activity row that was saved cannot be read.');
		return activity;
	});
}

/**
 * Saves every row of an import, or none of them, and returns the saved rows in the order given.
 * Throws when the database refuses a row or fails, and then nothing is saved.
 */
export async function importPqpActivity(
	db: D1Database,
	inputs: readonly PqpActivityInput[]
): Promise<PqpActivity[]> {
	const { ids, statements } = preparePqpActivityImport(db, inputs);
	if (statements.length === 0) return [];
	await db.batch(statements);
	return readPqpActivityByIds(db, ids);
}
