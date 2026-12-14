// The daily backup: reads every row of every table from D1 and writes it to the private R2 bucket
// bound as BACKUPS, then keeps only the newest 90. The Worker's cron runs it (src/scheduled.ts).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - This module MUST import nothing but backup-format.ts, because the Worker's `scheduled` entry
//   is bundled from it alone, apart from SvelteKit (see vite.config.ts).
// - A backup MUST NOT reach GitHub, and no route serves one. Only counts, sizes, names and
//   checksums MAY be logged, never a value from inside a backup.
// - A failed read MUST write nothing and delete nothing, and `runBackup` MUST throw, so that the
//   cron run shows as failed in the Worker's logs. Old backups are deleted only after the new one
//   is written and listed.

import {
	BACKUP_PREFIX,
	BACKUPS_KEPT,
	MAX_AGE_MS,
	MAX_FUTURE_MS,
	backupDate,
	backupKey,
	backupTimeMs,
	cellFrom,
	contentChecksum,
	isBackedUpTable,
	keysToDelete,
	latestBackupKey,
	quoteIdentifier,
	serializeBackup,
	sha256Hex,
	takenAtFor,
	type BackupContent,
	type BackupTable
} from './backup-format.ts';

/** R2 deletes at most this many objects in one call. */
const DELETE_BATCH = 1000;

/**
 * The footer and the status read list at most this many pages of names, far more than 90 backups
 * need.
 */
const MAX_LIST_PAGES = 10;

interface ColumnInfo {
	name: string;
	pk: number;
}

/** The schema's tables, read once to plan the backup and again inside the batch that reads it. */
const TABLES_SQL = "SELECT name, sql FROM sqlite_master WHERE type = 'table' ORDER BY name";

/**
 * Reads every backed-up table, every column and every row. The tables and their columns are read
 * first, to build the SELECTs. The rows are then read in one D1 batch, which D1 runs as one
 * transaction, and that batch starts by reading the tables again: if a migration changed the schema
 * in between, such as by adding a table or a column, the two differ and it throws, rather than
 * return a backup that lacks the change under the new schema version. It also throws if anything
 * cannot be read, or if `schema_version` has no row, so that nothing is written.
 */
export async function readBackupContent(db: D1Database): Promise<BackupContent> {
	const { results: tables } = await db
		.prepare(TABLES_SQL)
		.all<{ name: string; sql: string | null }>();
	const backedUp = tables.filter(({ name }) => isBackedUpTable(name));
	if (backedUp.length === 0) throw new Error('The database has no tables to back up.');

	const infos = await db.batch<{ name: string; pk: number }>(
		backedUp.map(({ name }) => db.prepare(`PRAGMA table_info(${quoteIdentifier(name)})`))
	);
	const columnsOf = infos.map(({ results }): ColumnInfo[] => {
		if (results.length === 0) throw new Error('A table has no columns.');
		return results.map(({ name, pk }) => ({ name, pk }));
	});

	const [again, ...selects] = await db.batch<Record<string, unknown>>([
		db.prepare(TABLES_SQL),
		...backedUp.map(({ name }, index) => db.prepare(selectAll(name, columnsOf[index])))
	]);
	if (JSON.stringify(again.results) !== JSON.stringify(tables)) {
		throw new Error(
			'The schema changed while the backup was being planned, so nothing is written.'
		);
	}

	const result: BackupTable[] = backedUp.map(({ name, sql }, index) => {
		const columns = columnsOf[index];
		const rows = selects[index].results.map((row) =>
			columns.map((_, i) => cellFrom(String(row[`t${i}`]), row[`v${i}`]))
		);
		return { name, sql: sql ?? '', columns: columns.map((column) => column.name), rows };
	});

	return { schemaVersion: schemaVersionOf(result), tables: result };
}

/**
 * The SELECT that reads a table exactly: each column's storage class beside its value, with an
 * INTEGER as decimal text, so that a value beyond JavaScript's safe integers keeps every digit,
 * and a BLOB as hex. Rows are ordered by the primary key, then by every column, so that the same
 * database always gives the same order, even in a table without a primary key.
 */
function selectAll(table: string, columns: ColumnInfo[]): string {
	const values = columns.map(({ name }, i) => {
		const column = quoteIdentifier(name);
		return (
			`typeof(${column}) AS t${i}, CASE typeof(${column}) ` +
			`WHEN 'integer' THEN CAST(${column} AS TEXT) WHEN 'blob' THEN hex(${column}) ` +
			`ELSE ${column} END AS v${i}`
		);
	});
	const keys = columns
		.filter(({ pk }) => pk > 0)
		.sort((a, b) => a.pk - b.pk)
		.map(({ name }) => quoteIdentifier(name));
	const order = [...keys, ...columns.map(({ name }) => quoteIdentifier(name))];
	return `SELECT ${values.join(', ')} FROM ${quoteIdentifier(table)} ORDER BY ${order.join(', ')}`;
}

/** The highest version in the backed-up `schema_version` table. */
function schemaVersionOf(tables: BackupTable[]): number {
	const table = tables.find(({ name }) => name === 'schema_version');
	const column = table?.columns.indexOf('version') ?? -1;
	const versions = (table?.rows ?? []).map((row) => row[column]);
	if (column < 0 || versions.length === 0) throw new Error('schema_version has no rows.');
	if (!versions.every((version) => typeof version === 'number')) {
		throw new Error('schema_version holds a version that is not an integer.');
	}
	return Math.max(...versions);
}

/** What one backup run did, for the log. It holds no value from inside the backup. */
export interface BackupSummary {
	key: string;
	bytes: number;
	tables: number;
	rows: number;
	schemaVersion: number;
	sha256: string;
	deleted: number;
}

export interface BackupOptions {
	db: D1Database;
	bucket: R2Bucket;
	/** The time the backup is named for. */
	time: Date;
}

/**
 * Takes one backup: reads the database, writes the object, then deletes every backup but the
 * newest 90. It throws on any failure, and a failure before the write leaves R2 unchanged.
 */
export async function runBackup({ db, bucket, time }: BackupOptions): Promise<BackupSummary> {
	if (!db) throw new Error('The D1 binding DB is missing.');
	if (!bucket) throw new Error('The R2 binding BACKUPS is missing.');

	const content = await readBackupContent(db);
	const text = await serializeBackup(content, time);
	const key = backupKey(time);
	const written = await bucket.put(key, text, {
		// R2 checks the upload against this checksum of the whole file, and keeps it.
		sha256: await sha256Hex(text),
		httpMetadata: { contentType: 'application/json' },
		customMetadata: {
			contentSha256: await contentChecksum(content),
			schemaVersion: String(content.schemaVersion)
		}
	});
	if (!written) throw new Error(`R2 did not write ${key}.`);

	const keys = await listBackupKeys(bucket, Number.POSITIVE_INFINITY);
	if (!keys.includes(key)) {
		throw new Error(`${key} was written but is not listed, so no old backup is deleted.`);
	}
	const doomed = keysToDelete(keys, BACKUPS_KEPT).filter((doomedKey) => doomedKey !== key);
	for (let start = 0; start < doomed.length; start += DELETE_BATCH) {
		await bucket.delete(doomed.slice(start, start + DELETE_BATCH));
	}

	return {
		key,
		bytes: written.size,
		tables: content.tables.length,
		rows: content.tables.reduce((sum, table) => sum + table.rows.length, 0),
		schemaVersion: content.schemaVersion,
		sha256: await contentChecksum(content),
		deleted: doomed.length
	};
}

/** Lists every object name under the backup prefix, following R2's pages up to `maxPages`. */
async function listBackupKeys(bucket: R2Bucket, maxPages: number): Promise<string[]> {
	const keys: string[] = [];
	let cursor: string | undefined;
	for (let page = 0; page < maxPages; page += 1) {
		const listed = await bucket.list({ prefix: BACKUP_PREFIX, limit: 1000, cursor });
		for (const object of listed.objects) keys.push(object.key);
		if (!listed.truncated) return keys;
		cursor = listed.cursor;
	}
	throw new Error('There are more backups than expected to list.');
}

/** The newest backup's UTC date and time, read from its name, or none, or unknown. */
type NewestBackup =
	{ status: 'found'; date: string; timeMs: number } | { status: 'none' } | { status: 'unknown' };

/**
 * Finds the newest backup by its name, reading only the bucket's list of names, never a backup. It
 * never throws: a missing binding, a failed list or a name that is not a real time is `unknown`,
 * and the error is logged on the server.
 */
async function findNewestBackup(bucket: R2Bucket | undefined): Promise<NewestBackup> {
	if (!bucket) {
		console.error('The R2 binding BACKUPS is missing.');
		return { status: 'unknown' };
	}
	try {
		const latest = latestBackupKey(await listBackupKeys(bucket, MAX_LIST_PAGES));
		if (latest === null) return { status: 'none' };
		const date = backupDate(latest);
		const timeMs = backupTimeMs(latest);
		if (date === null || timeMs === null) {
			console.error('The newest backup has a name that is not a time.');
			return { status: 'unknown' };
		}
		return { status: 'found', date, timeMs };
	} catch (error) {
		console.error('Listing the backups failed:', error);
		return { status: 'unknown' };
	}
}

/**
 * The footer's view of the backups: the newest one's UTC date, and whether it is stale, that is,
 * strictly more than MAX_AGE_MS older than the request's time; or none; or unknown.
 */
export type LatestBackup =
	{ status: 'found'; date: string; stale: boolean } | { status: 'none' } | { status: 'unknown' };

/**
 * Reads the newest backup's time from its name, for the footer, and compares it with `now`. It
 * never throws: a missing binding, a failed list or a name that is not a real time is `unknown`,
 * and the error is logged on the server.
 */
export async function readLatestBackup(
	bucket: R2Bucket | undefined,
	now: Date = new Date()
): Promise<LatestBackup> {
	const newest = await findNewestBackup(bucket);
	if (newest.status !== 'found') return newest;
	return {
		status: 'found',
		date: newest.date,
		stale: now.getTime() - newest.timeMs > MAX_AGE_MS
	};
}

/**
 * The state of the newest backup, as the API's status read gives it: `none` when there is none,
 * `unknown` when the list or the newest name cannot be read, `future` when its name is strictly
 * more than MAX_FUTURE_MS after the time it is checked at, `stale` when it is strictly more than
 * MAX_AGE_MS before it, and `current` otherwise.
 */
export type BackupState = 'none' | 'unknown' | 'current' | 'stale' | 'future';

/**
 * The newest backup as the API's status read gives it: its state, and the time in its name in ISO
 * 8601 UTC to the second, such as `2099-01-01T09:17:00Z`, or null when the state is `none` or
 * `unknown`.
 */
export interface BackupStatus {
	state: BackupState;
	takenAt: string | null;
}

/** Whether a backup taken at `takenMs` is current, stale or in the future at `nowMs`. */
export function backupStateAt(takenMs: number, nowMs: number): 'current' | 'stale' | 'future' {
	if (takenMs - nowMs > MAX_FUTURE_MS) return 'future';
	if (nowMs - takenMs > MAX_AGE_MS) return 'stale';
	return 'current';
}

/**
 * Reads the newest backup's time from its name, for the API's status read, and compares it with
 * `now`. It reads only the bucket's list of names, never a backup, and never throws.
 */
export async function readBackupStatus(
	bucket: R2Bucket | undefined,
	now: Date
): Promise<BackupStatus> {
	const newest = await findNewestBackup(bucket);
	if (newest.status !== 'found') return { state: newest.status, takenAt: null };
	return {
		state: backupStateAt(newest.timeMs, now.getTime()),
		takenAt: takenAtFor(new Date(newest.timeMs))
	};
}
