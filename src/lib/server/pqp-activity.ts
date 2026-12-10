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

import type { PqpActivityFields } from '#lib/pqp-activity-rules.ts';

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
};

const columns = 'uuid, activity_date, description, pqp_tenths, pqf';

// The columns an update replaces. An insert adds `uuid` in front of them, and an update never
// touches it.
const writeColumns = ['activity_date', 'description', 'pqp_tenths', 'pqf'];

function toActivity(row: PqpActivityRow): PqpActivity {
	return {
		id: row.uuid,
		activityDate: row.activity_date,
		description: row.description,
		pqpTenths: row.pqp_tenths,
		pqf: row.pqf === 1
	};
}

/** The values of a row's input in the column order of `writeColumns`, ready to bind. */
function toParams(input: PqpActivityInput): (string | number)[] {
	return [input.activityDate, input.description, input.pqpTenths, input.pqf ? 1 : 0];
}

/**
 * Lists every row, newest activity date first and, within a date, newest added first. Rows added in
 * the same second, such as the rows of one import, are ordered by rowid, newest first, so that a
 * row later in an import comes before an earlier one, the same on every call.
 *
 * Throws when the database fails, so a caller sees the failure instead of an empty list.
 */
export async function listPqpActivity(db: D1Database): Promise<PqpActivity[]> {
	const { results } = await db
		.prepare(
			`SELECT ${columns} FROM pqp_activity ORDER BY activity_date DESC, created_at DESC, rowid DESC`
		)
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
	const insertColumns = ['uuid', ...writeColumns];
	const placeholders = insertColumns.map(() => '?').join(', ');
	await db
		.prepare(`INSERT INTO pqp_activity (${insertColumns.join(', ')}) VALUES (${placeholders})`)
		.bind(id, ...toParams(input))
		.run();
	return id;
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
 * Prepares the insert of every row of an import, each under a fresh `crypto.randomUUID()`, without
 * running it, so that a caller can put it in one D1 batch with other statements, such as the
 * flights of the same import, and D1 saves all of them or none. D1 runs a batch as one
 * transaction, so a row the table refuses rolls back every statement of the batch.
 *
 * The rows travel as one JSON array, read with `json_each` as a single bound parameter, so that
 * the number of rows does not count against D1's limit of bound parameters per statement. It
 * prepares one statement, whatever the number of rows, and none for no rows.
 */
export function preparePqpActivityImport(
	db: D1Database,
	inputs: readonly PqpActivityInput[]
): PqpActivityImportStatements {
	if (inputs.length === 0) return { ids: [], statements: [] };
	const ids = inputs.map(() => crypto.randomUUID());
	const rows = JSON.stringify(
		inputs.map((input, index) => {
			const values = toParams(input);
			const row: Record<string, string | number> = { uuid: ids[index] };
			writeColumns.forEach((column, at) => (row[column] = values[at]));
			return row;
		})
	);
	const insertColumns = ['uuid', ...writeColumns];
	const selected = insertColumns.map((column) => `json_extract(j.value, '$.${column}')`);
	const insert = db
		.prepare(
			`INSERT INTO pqp_activity (${insertColumns.join(', ')}) ` +
				`SELECT ${selected.join(', ')} FROM json_each(?1) AS j ORDER BY j.key`
		)
		.bind(rows);
	return { ids, statements: [insert] };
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
