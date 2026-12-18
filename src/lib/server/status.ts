// The API's status read: the schema version, the Worker's time and the state of the latest backup,
// which the page footer shows (card #96).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - The JSON is `{ "schemaVersion", "asOf", "latestBackup" }`, and `latestBackup` is
//   `{ "state", "takenAt" }`, as `BackupStatus` in `backup.ts` states them. This is the contract of
//   API version `2026-12-14`, which every later date to `2026-12-20` keeps: a field MUST NOT be
//   renamed, removed or given another type under the served date, and a `state` MUST NOT be
//   added under it, because a caller that reads every state would not know a new one.
// - `schemaVersion` is the newest row of `schema_version`, or null when it cannot be read. That
//   failure MUST NOT change `latestBackup`, and a failure to list the backups MUST NOT change
//   `schemaVersion`: each reader catches its own failures and logs them on the server.
// - `asOf` is the Worker's time in UTC, ISO 8601 with milliseconds, as the export's `exportedAt`
//   is, and `latestBackup.state` is worked out against that same time.
// - It reads only the bucket's list of object names, and MUST NOT read a backup's content.
import { readBackupStatus, type BackupStatus } from './backup.ts';
import { readSchemaVersion } from './schema-version.ts';

/** The status read's JSON. */
export interface StatusJson {
	schemaVersion: number | null;
	asOf: string;
	latestBackup: BackupStatus;
}

/**
 * Reads the schema version and the latest backup's state side by side, at `now`. It never throws:
 * each part that cannot be read is null or `unknown`, and the cause is logged on the server.
 */
export async function readStatus(
	db: D1Database | undefined,
	bucket: R2Bucket | undefined,
	now: Date
): Promise<StatusJson> {
	const [schema, latestBackup] = await Promise.all([
		readSchemaVersion(db),
		readBackupStatus(bucket, now)
	]);
	return {
		schemaVersion: schema.ok ? schema.version : null,
		asOf: now.toISOString(),
		latestBackup: { state: latestBackup.state, takenAt: latestBackup.takenAt }
	};
}
