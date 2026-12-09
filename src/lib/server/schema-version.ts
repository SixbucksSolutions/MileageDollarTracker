/** The result of reading the database's schema version. */
export type SchemaVersionResult = { ok: true; version: number } | { ok: false; message: string };

/**
 * Reads the newest row of the `schema_version` table.
 *
 * Returns a generic message instead of throwing when the binding or the table is unusable, so
 * the page does not answer with a 500. The underlying error is logged on the server.
 */
export async function readSchemaVersion(db: D1Database | undefined): Promise<SchemaVersionResult> {
	if (!db) {
		console.error('The D1 binding DB is missing.');
		return { ok: false, message: 'The database is not available.' };
	}
	try {
		const row = await db
			.prepare('SELECT version FROM schema_version ORDER BY version DESC LIMIT 1')
			.first<{ version: number }>();
		if (!row) {
			console.error('The schema_version table has no rows.');
			return { ok: false, message: 'The schema version is not recorded.' };
		}
		return { ok: true, version: row.version };
	} catch (error) {
		console.error('Reading schema_version failed:', error);
		return { ok: false, message: 'The schema version could not be read.' };
	}
}
