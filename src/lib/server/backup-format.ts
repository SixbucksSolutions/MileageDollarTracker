// The backup's format: its object names, its canonical bytes, its checksum and the SQL that
// restores it. Shared by the Worker's daily backup (backup.ts) and the restore drill.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - This module MUST stay pure: no imports at all, so that the Worker bundles it and Node runs it
//   directly. It MUST use only erasable TypeScript (no enums, namespaces or parameter
//   properties), because Node strips the types of a `.ts` file instead of compiling it. It uses
//   only globals that both Workers and Node have: `crypto.subtle`, `TextEncoder` and `JSON`.
// - A backup MUST be exact: every row of every backed-up table, every column, with each value's
//   SQLite storage class kept, so that restoring it and reading it again gives the same bytes.
//
// A backup file is one JSON object, written in the canonical form below:
//
//   {"content":{...},"format":"mileage-dollar-tracker-backup","formatVersion":1,
//    "sha256":"<64 hex digits>","takenAt":"2099-01-01T09:17:00Z"}
//
// `content` holds the database: `schemaVersion`, the highest version in `schema_version`, and
// `tables`, sorted by name, each with its `name`, its `sql` from `sqlite_master`, its `columns` in
// table order, and its `rows`, sorted by primary key, each an array of cells in column order. A
// cell is `null` for NULL, a JSON string for TEXT, a JSON number for an INTEGER that is a safe
// JavaScript integer, `{"integer":"<decimal>"}` for any other INTEGER, `{"real":"<number>"}` for
// a REAL and `{"blob":"<upper-case hex>"}` for a BLOB. Reals are strings so that every JSON number
// in a backup is an integer and the canonical form needs no rule for fractions.
//
// The canonical form of a value is JSON with no whitespace and every object's keys sorted by
// UTF-16 code unit, as RFC 8785 (JCS) sorts them. Its only numbers are safe integers, which JCS
// and `JSON.stringify` write the same way, so for these values it is JCS. `sha256` is SHA-256 over
// the UTF-8 bytes of the canonical form of `content` alone, in lower-case hex, so two backups of an
// unchanged database have the same checksum. `takenAt` is outside it for that reason.

/** The value of a backup file's `format` field. */
export const BACKUP_FORMAT = 'mileage-dollar-tracker-backup';

/** The version of this format. A change that an older reader would misread MUST raise it. */
export const BACKUP_FORMAT_VERSION = 1;

/** Every backup object's name starts with this. */
export const BACKUP_PREFIX = 'backups/';

/** How many backups are kept; older ones are deleted after each successful write. */
export const BACKUPS_KEPT = 90;

/**
 * A backup older than this is stale: the restore drill fails on it and the footer warns of it,
 * because it means the daily cron has stopped. One constant, so that the two cannot disagree.
 */
export const MAX_AGE_MS = 2 * 24 * 60 * 60 * 1000;

/**
 * A backup whose name is a time more than this after the time it is checked at is in the future:
 * its name or a clock is wrong. The restore drill fails on it and the API's status read says so.
 * One constant, so that the two cannot disagree.
 */
export const MAX_FUTURE_MS = 5 * 60 * 1000;

/** A backup's name: the prefix, its UTC time to the second with `-` for `:`, then `.json`. */
const BACKUP_KEY_PATTERN = /^backups\/(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})Z\.json$/;

/** One cell: NULL, TEXT, a safe INTEGER, or a tagged INTEGER, REAL or BLOB. */
export type BackupCell =
	null | string | number | { integer: string } | { real: string } | { blob: string };

/** One backed-up table. */
export interface BackupTable {
	name: string;
	sql: string;
	columns: string[];
	rows: BackupCell[][];
}

/** The database as backed up, which the checksum covers. */
export interface BackupContent {
	schemaVersion: number;
	tables: BackupTable[];
}

/** A whole backup file. */
export interface BackupFile {
	content: BackupContent;
	format: typeof BACKUP_FORMAT;
	formatVersion: typeof BACKUP_FORMAT_VERSION;
	sha256: string;
	takenAt: string;
}

/**
 * Whether a table is backed up. SQLite's own tables (`sqlite_*`, such as `sqlite_sequence`), D1's
 * internal tables (`_cf_*`, which D1 does not let a query read) and `d1_migrations`, the record
 * that `cf d1 migrations apply` keeps of the files it ran, are not: none is made by a migration,
 * and a scratch database that is migrated for a restore makes its own. Every other table is, so a
 * table a later migration adds is backed up with no change here.
 */
export function isBackedUpTable(name: string): boolean {
	return !name.startsWith('sqlite_') && !name.startsWith('_cf_') && name !== 'd1_migrations';
}

/** Quotes an SQL identifier, such as a table or column name, for SQLite. */
export function quoteIdentifier(name: string): string {
	return `"${name.replaceAll('"', '""')}"`;
}

/** The backup's object name for a time, such as `backups/2099-01-01T09-17-00Z.json`. */
export function backupKey(time: Date): string {
	const iso = time.toISOString(); // 2099-01-01T09:17:00.000Z
	return `${BACKUP_PREFIX}${iso.slice(0, 10)}T${iso.slice(11, 19).replaceAll(':', '-')}Z.json`;
}

/** The `takenAt` value for a time, such as `2099-01-01T09:17:00Z`: UTC, to the second. */
export function takenAtFor(time: Date): string {
	return `${time.toISOString().slice(0, 19)}Z`;
}

/** Whether a name is a backup's, as `backupKey` makes them. */
export function isBackupKey(key: string): boolean {
	return BACKUP_KEY_PATTERN.test(key);
}

/** The UTC date, `YYYY-MM-DD`, in a backup's name, or null if it is not a backup's name. */
export function backupDate(key: string): string | null {
	return BACKUP_KEY_PATTERN.exec(key)?.[1] ?? null;
}

/**
 * The time in a backup's name, in milliseconds since the epoch, to the second, or null if the name
 * is not a backup's or its date or time is not a real one, such as `2099-02-31` or hour 25.
 */
export function backupTimeMs(key: string): number | null {
	const match = BACKUP_KEY_PATTERN.exec(key);
	if (!match) return null;
	const iso = `${match[1]}T${match[2]}:${match[3]}:${match[4]}.000Z`;
	const time = Date.parse(iso);
	return Number.isNaN(time) || new Date(time).toISOString() !== iso ? null : time;
}

/**
 * The names to delete so that only the newest `keep` backups remain. Names that are not backups'
 * are never returned. The names sort in time order, because each is its UTC time in fixed width.
 */
export function keysToDelete(keys: Iterable<string>, keep: number = BACKUPS_KEPT): string[] {
	const sorted = [...new Set(keys)].filter(isBackupKey).sort();
	return sorted.slice(0, Math.max(0, sorted.length - keep));
}

/** The newest backup's name among `keys`, or null if there is none. */
export function latestBackupKey(keys: Iterable<string>): string | null {
	let latest: string | null = null;
	for (const key of keys) {
		if (isBackupKey(key) && (latest === null || key > latest)) latest = key;
	}
	return latest;
}

/**
 * Makes one cell from a value read with `typeof(column)` beside it, as backup.ts reads them: an
 * INTEGER arrives as its decimal text, so no digit is lost, and a BLOB as `hex()` text.
 */
export function cellFrom(storageClass: string, value: unknown): BackupCell {
	switch (storageClass) {
		case 'null':
			return null;
		case 'text':
			if (typeof value !== 'string') throw new Error('A TEXT value was not read as a string.');
			return value;
		case 'integer': {
			if (typeof value !== 'string' || !/^-?\d+$/.test(value)) {
				throw new Error('An INTEGER value was not read as decimal text.');
			}
			const number = Number(value);
			return Number.isSafeInteger(number) && String(number) === value ? number : { integer: value };
		}
		case 'real':
			if (typeof value !== 'number') throw new Error('A REAL value was not read as a number.');
			return { real: String(value) };
		case 'blob':
			if (typeof value !== 'string' || !/^(?:[0-9A-F]{2})*$/.test(value)) {
				throw new Error('A BLOB value was not read as upper-case hex.');
			}
			return { blob: value };
		default:
			throw new Error(`A value has an unknown storage class: ${storageClass}.`);
	}
}

/** The SQL literal that stores a cell back with the same storage class and value. */
export function sqlLiteral(cell: BackupCell): string {
	if (cell === null) return 'NULL';
	if (typeof cell === 'number') {
		if (!Number.isSafeInteger(cell)) throw new Error('A number cell is not a safe integer.');
		return String(cell);
	}
	if (typeof cell === 'string') {
		// A NUL cannot sit inside a quoted literal, so such text goes as its UTF-8 bytes.
		if (cell.includes('\0')) return `CAST(X'${hexOfUtf8(cell)}' AS TEXT)`;
		return `'${cell.replaceAll("'", "''")}'`;
	}
	if ('integer' in cell) {
		if (!/^-?\d+$/.test(cell.integer)) throw new Error('An integer cell is not decimal text.');
		return cell.integer;
	}
	if ('real' in cell) {
		const value = Number(cell.real);
		if (Number.isNaN(value)) throw new Error('A real cell is not a number.');
		if (value === Infinity) return '9e999';
		if (value === -Infinity) return '-9e999';
		// Without a point or an exponent SQLite would read the literal as an INTEGER.
		const text = String(value);
		return /[.e]/.test(text) ? text : `${text}.0`;
	}
	if ('blob' in cell) {
		if (!/^(?:[0-9A-F]{2})*$/.test(cell.blob)) throw new Error('A blob cell is not hex.');
		return `X'${cell.blob}'`;
	}
	throw new Error('A cell has an unknown form.');
}

function hexOfUtf8(text: string): string {
	return [...new TextEncoder().encode(text)]
		.map((byte) => byte.toString(16).padStart(2, '0').toUpperCase())
		.join('');
}

/**
 * The canonical form of a value: JSON with no whitespace and object keys sorted by UTF-16 code
 * unit. It refuses a number that is not a safe integer, and anything JSON cannot hold.
 */
export function canonicalJson(value: unknown): string {
	if (value === null || typeof value === 'boolean' || typeof value === 'string') {
		return JSON.stringify(value);
	}
	if (typeof value === 'number') {
		if (!Number.isSafeInteger(value)) {
			throw new Error('The canonical form holds only safe integers as numbers.');
		}
		return JSON.stringify(value);
	}
	if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
	if (typeof value === 'object') {
		const entries = Object.entries(value as Record<string, unknown>)
			.filter(([, item]) => item !== undefined)
			// Plain `<` compares UTF-16 code units, which is the order RFC 8785 asks for.
			.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
		return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(',')}}`;
	}
	throw new Error(`The canonical form cannot hold a ${typeof value}.`);
}

/** SHA-256 of a string's UTF-8 bytes, as 64 lower-case hex digits. */
export async function sha256Hex(text: string): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
	return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** The checksum of a backup's content: SHA-256 of its canonical form. */
export function contentChecksum(content: BackupContent): Promise<string> {
	return sha256Hex(canonicalJson(content));
}

/** Makes the whole backup file, checksum included, and returns its canonical text. */
export async function serializeBackup(content: BackupContent, time: Date): Promise<string> {
	const file: BackupFile = {
		content,
		format: BACKUP_FORMAT,
		formatVersion: BACKUP_FORMAT_VERSION,
		sha256: await contentChecksum(content),
		takenAt: takenAtFor(time)
	};
	return canonicalJson(file);
}

/**
 * Parses a backup file and checks it: its format and version, its shape, that its checksum matches
 * its content, and that its text is the canonical form, so that no byte of it was changed.
 * It throws on the first thing that is wrong.
 */
export async function parseBackup(text: string): Promise<BackupFile> {
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch {
		throw new Error('The backup is not JSON.');
	}
	if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
		throw new Error('The backup is not a JSON object.');
	}
	const file = parsed as Record<string, unknown>;
	if (file.format !== BACKUP_FORMAT) throw new Error('The backup has the wrong format name.');
	if (file.formatVersion !== BACKUP_FORMAT_VERSION) {
		throw new Error(`The backup's format version is not ${BACKUP_FORMAT_VERSION}.`);
	}
	if (typeof file.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(file.sha256)) {
		throw new Error('The backup has no valid sha256.');
	}
	if (
		typeof file.takenAt !== 'string' ||
		!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(file.takenAt)
	) {
		throw new Error('The backup has no valid takenAt.');
	}
	checkContent(file.content);
	if (canonicalJson(file) !== text) throw new Error('The backup is not in canonical form.');
	if ((await contentChecksum(file.content)) !== file.sha256) {
		throw new Error("The backup's checksum does not match its content.");
	}
	return file as unknown as BackupFile;
}

function checkContent(value: unknown): asserts value is BackupContent {
	if (typeof value !== 'object' || value === null) throw new Error('The backup has no content.');
	const content = value as Record<string, unknown>;
	if (!Number.isSafeInteger(content.schemaVersion)) {
		throw new Error('The backup has no schema version.');
	}
	if (!Array.isArray(content.tables)) throw new Error('The backup has no tables.');
	for (const table of content.tables as unknown[]) {
		const t = table as Record<string, unknown>;
		if (typeof t?.name !== 'string' || typeof t.sql !== 'string') {
			throw new Error('A table in the backup has no name or SQL.');
		}
		const columns = t.columns;
		if (!Array.isArray(columns) || columns.some((column) => typeof column !== 'string')) {
			throw new Error(`Table ${t.name} in the backup has no column list.`);
		}
		if (!Array.isArray(t.rows)) throw new Error(`Table ${t.name} in the backup has no rows.`);
		for (const row of t.rows as unknown[]) {
			if (!Array.isArray(row) || row.length !== columns.length) {
				throw new Error(`A row of table ${t.name} does not have one cell per column.`);
			}
			// sqlLiteral throws on a cell of any other form.
			for (const cell of row) sqlLiteral(cell as BackupCell);
		}
	}
}

/**
 * The SQL statements that put a backup's rows into a database at the same schema version, which
 * MUST have every table of the backup with the same columns: for each table, a DELETE of its rows,
 * then one INSERT per row with the values as literals. Rows go in the backup's order, so a table
 * without a primary key gets its rowids in the same order. The caller checks the schema version
 * and the columns first, and runs the statements as one batch so that a failure changes nothing.
 * A foreign key between tables, which none has yet, would need `PRAGMA defer_foreign_keys = ON`.
 */
export function restoreStatements(content: BackupContent): string[] {
	const statements: string[] = [];
	for (const table of content.tables) {
		const name = quoteIdentifier(table.name);
		const columns = table.columns.map(quoteIdentifier).join(', ');
		statements.push(`DELETE FROM ${name}`);
		for (const row of table.rows) {
			statements.push(
				`INSERT INTO ${name} (${columns}) VALUES (${row.map(sqlLiteral).join(', ')})`
			);
		}
	}
	return statements;
}
