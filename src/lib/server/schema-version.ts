/** The result of reading the database's schema version. */
export type SchemaVersionResult =
	{ ok: true; version: number; appliedAt: string } | { ok: false; message: string };

/**
 * Reads the newest row of the `schema_version` table.
 *
 * Returns a message instead of throwing when the binding or the table is missing, so the page
 * can say what to do rather than answer with a 500.
 */
export async function readSchemaVersion(db: D1Database | undefined): Promise<SchemaVersionResult> {
	if (!db) {
		return { ok: false, message: 'The D1 binding DB is missing.' };
	}
	try {
		const row = await db
			.prepare('SELECT version, applied_at FROM schema_version ORDER BY version DESC LIMIT 1')
			.first<{ version: number; applied_at: string }>();
		if (!row) {
			return { ok: false, message: 'The schema_version table has no rows.' };
		}
		return { ok: true, version: row.version, appliedAt: row.applied_at };
	} catch {
		return {
			ok: false,
			message: 'The schema_version table could not be read. Run "npm run db:migrate:local".'
		};
	}
}
