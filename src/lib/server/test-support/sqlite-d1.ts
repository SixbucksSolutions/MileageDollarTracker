import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const migrationsDir = fileURLToPath(new URL('../../../../migrations/', import.meta.url));

/**
 * Wraps a Node `node:sqlite` connection in the part of the D1 API that the server code uses:
 * `prepare(sql).bind(...)` followed by `run()`, `first()` or `all()`.
 *
 * This is test support only. It MUST NOT be imported by code that ships in the Worker.
 */
function wrap(sqlite: DatabaseSync): D1Database {
	const statement = (sql: string, params: SQLInputValue[]) => ({
		bind: (...values: SQLInputValue[]) => statement(sql, values),
		run: () => {
			const result = sqlite.prepare(sql).run(...params);
			return Promise.resolve({
				success: true,
				meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid) }
			});
		},
		first: () => Promise.resolve(sqlite.prepare(sql).get(...params) ?? null),
		all: () => Promise.resolve({ success: true, results: sqlite.prepare(sql).all(...params) })
	});
	return { prepare: (sql: string) => statement(sql, []) } as unknown as D1Database;
}

/**
 * Opens an in-memory SQLite database with every file in `migrations/` applied in name order, the
 * same files `npm run db:migrate:local` applies, and returns it with a D1-shaped wrapper.
 *
 * The raw `sqlite` connection is returned too, so a test can run statements that the code under
 * test never issues, such as inserting a row that breaks a CHECK constraint.
 */
export function createMigratedDb(): { db: D1Database; sqlite: DatabaseSync } {
	const sqlite = new DatabaseSync(':memory:');
	const files = readdirSync(migrationsDir)
		.filter((name) => name.endsWith('.sql'))
		.sort();
	for (const file of files) {
		sqlite.exec(readFileSync(migrationsDir + file, 'utf8'));
	}
	return { db: wrap(sqlite), sqlite };
}
