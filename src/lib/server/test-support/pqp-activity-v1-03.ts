// Test support: the `pqp_activity` code of v1.03, the last that knows no `annual_recurring` column.
// It is the code still deployed while the deploy workflow applies migration 0008, and the code that
// a test of migration 0007 runs, because today's code needs the column.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - The statements are word for word those that `src/lib/server/pqp-activity.ts` at commit 936a768
//   builds, captured by running that file's functions against a database that records each SQL text.
//   `git show 936a768:src/lib/server/pqp-activity.ts` shows the source to check them against. They
//   MUST NOT be changed to follow today's code.
// - This file MUST NOT be imported by code that ships in the Worker.

/** A row as the v1.03 code takes it. */
export interface V103Activity {
	activityDate: string;
	description: string;
	pqpTenths: number;
	pqf: boolean;
}

/** Each statement of the v1.03 code, word for word. */
export const V103_SQL = {
	list: 'SELECT uuid, activity_date, description, pqp_tenths, pqf FROM pqp_activity ORDER BY activity_date DESC, created_at DESC, rowid DESC',
	listOldestFirst:
		'SELECT uuid, activity_date, description, pqp_tenths, pqf FROM pqp_activity ORDER BY activity_date, created_at, rowid',
	get: 'SELECT uuid, activity_date, description, pqp_tenths, pqf FROM pqp_activity WHERE uuid = ?',
	insert:
		'INSERT INTO pqp_activity (uuid, activity_date, description, pqp_tenths, pqf) VALUES (?, ?, ?, ?, ?)',
	update:
		"UPDATE pqp_activity SET activity_date = ?, description = ?, pqp_tenths = ?, pqf = ?, updated_at = datetime('now') WHERE uuid = ?",
	delete: 'DELETE FROM pqp_activity WHERE uuid = ?',
	savedDuplicates:
		"SELECT CAST(j.key AS INTEGER) AS idx, a.uuid AS uuid FROM json_each(?1) AS j JOIN pqp_activity AS a ON a.activity_date = json_extract(j.value, '$.activity_date') AND a.description = json_extract(j.value, '$.description') AND a.pqp_tenths = json_extract(j.value, '$.pqp_tenths') ORDER BY idx, a.created_at, a.rowid",
	importGuard:
		"INSERT INTO pqp_activity (uuid, activity_date, description, pqp_tenths, pqf) SELECT NULL, json_extract(j.value, '$.activity_date'), json_extract(j.value, '$.description'), json_extract(j.value, '$.pqp_tenths'), json_extract(j.value, '$.pqf') FROM json_each(?1) AS j WHERE (SELECT count(*) FROM pqp_activity AS a WHERE a.activity_date = json_extract(j.value, '$.activity_date') AND a.description = json_extract(j.value, '$.description') AND a.pqp_tenths = json_extract(j.value, '$.pqp_tenths')) > json_extract(j.value, '$.saved_copies')",
	importInsert:
		"INSERT INTO pqp_activity (uuid, activity_date, description, pqp_tenths, pqf) SELECT json_extract(j.value, '$.uuid'), json_extract(j.value, '$.activity_date'), json_extract(j.value, '$.description'), json_extract(j.value, '$.pqp_tenths'), json_extract(j.value, '$.pqf') FROM json_each(?1) AS j ORDER BY j.key",
	readByIds:
		'SELECT uuid, activity_date, description, pqp_tenths, pqf FROM pqp_activity WHERE uuid IN (SELECT value FROM json_each(?1))'
} as const;

/** The values the v1.03 code binds for a row, in the column order of its insert and update. */
export function v103Params(row: V103Activity): (string | number)[] {
	return [row.activityDate, row.description, row.pqpTenths, row.pqf ? 1 : 0];
}

/** Prepares the v1.03 insert of a row under `id`. */
export function v103Insert(db: D1Database, id: string, row: V103Activity): D1PreparedStatement {
	return db.prepare(V103_SQL.insert).bind(id, ...v103Params(row));
}

/** Saves a row as the v1.03 code does, and returns its id. */
export async function v103Create(db: D1Database, row: V103Activity): Promise<string> {
	const id = crypto.randomUUID();
	await v103Insert(db, id, row).run();
	return id;
}

/** Replaces a row as the v1.03 code does, and says whether there was one. */
export async function v103Update(db: D1Database, id: string, row: V103Activity): Promise<boolean> {
	const result = await db
		.prepare(V103_SQL.update)
		.bind(...v103Params(row), id)
		.run();
	return result.meta.changes > 0;
}

/** Deletes a row as the v1.03 code does, and says whether there was one. */
export async function v103Delete(db: D1Database, id: string): Promise<boolean> {
	return (await db.prepare(V103_SQL.delete).bind(id).run()).meta.changes > 0;
}

/** The JSON the v1.03 code binds to the statements of an import. */
export function v103ImportRows(
	rows: readonly (V103Activity & { id: string | null; savedCopies: number })[]
): string {
	return JSON.stringify(
		rows.map((row) => ({
			uuid: row.id,
			activity_date: row.activityDate,
			description: row.description,
			pqp_tenths: row.pqpTenths,
			pqf: row.pqf ? 1 : 0,
			saved_copies: row.savedCopies
		}))
	);
}
