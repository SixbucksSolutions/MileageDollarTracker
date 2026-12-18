// The restore drill: proves that the newest backup in the private R2 bucket restores to a scratch D1
// database and dumps back to the same checksum. .github/workflows/restore-drill.yml runs it, one
// step per command, with CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID set.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// Usage:
//   node scripts/restore-drill.js fetch DIR        Picks the newest backup, checks its age, downloads
//                                                  it to DIR/backup.json and checks it.
//   node scripts/restore-drill.js create           Deletes a scratch database left by an earlier run,
//                                                  creates a new one and writes `id=<its id>` to
//                                                  $GITHUB_OUTPUT.
//   node scripts/restore-drill.js restore DIR ID   Migrates the scratch database ID to the backup's
//                                                  schema version, loads the backup, dumps it again
//                                                  and requires the checksums to match.
//   node scripts/restore-drill.js delete ID        Deletes the scratch database ID, and checks it is
//                                                  gone.
//
// The rules it keeps, from AGENTS.md's Privacy section:
//   - Nothing from inside a backup MUST reach its output, on any path, errors included. It prints
//     only fixed messages, the backup's name and age, its schema version, each table's name and row
//     count (table names are the schema's, which is in this public repository, not data), whether
//     the checksums match, and the scratch database's id, which is not secret. Every cf call's
//     stdout and stderr go to a pipe and are never printed: a failed cf call can echo the API's
//     error, which can quote the SQL it ran. A failure prints a fixed message, plus the HTTP status
//     when cf's error names a standard one. An error it did not expect prints only its class and
//     code, because a message such as JSON.parse's can quote the text it read.
//   - A backup at schema version 10 or later MUST hold the `tickets` table (migration 0010, card
//     #182), and the restored table MUST hold exactly the backup's rows, which `restore` checks by
//     itself before the checksums, so that a failure names the tickets and not only a checksum. It
//     prints only the count of tickets and of the flights on a ticket.
//   - The backup's rows MUST NOT be passed on any command line, where a process list, a
//     wrapper's log (npm writes every npx command line to ~/.npm/_logs) or an error that echoes its
//     arguments could keep them, and MUST NOT be written to any file but the downloaded backup.
//     They go to D1 only in the bodies of POSTs to its query API, built in memory, with the token
//     only in the Authorization header (loadBatches). Every cf call carries only ids, names,
//     flags, paths and SELECTs of the schema's table and column names. The workflow deletes DIR
//     whatever happens.
//   - A load request's body, its answer's body and the API's error messages MUST NOT be printed.
//     A failed request prints a fixed message with the batch's number and the HTTP status, and its
//     answer's body is cancelled unread.
//   - It runs cf from this repository's node_modules with node directly, as scripts/db-migrate.js
//     does, never through npx or npm, so no wrapper logs its arguments and nothing is fetched.
//     cf 1.0.0 writes no file of its own, under $HOME, the XDG directories, $TMPDIR or the
//     working directory, on success or error (checked against a local fake API, 2026-12-11).
//
// Two calls go to the Cloudflare API with fetch() instead of cf, both with the token only in the
// Authorization header and `redirect: 'error'`:
//   - The download. cf 1.0.0 percent-encodes the `/` in an object's name for `cf r2 objects get`,
//     which its own help says the API refuses, so `fetch` makes one GET to the R2 objects API, with
//     the slash kept, and writes the body straight to DIR/backup.json.
//   - The load. cf 1.0.0 takes SQL for `d1 query` only on its command line, so `restore` POSTs
//     each batch to D1's query API (loadBatches).
import { spawnSync } from 'node:child_process';
import {
	appendFileSync,
	copyFileSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	writeFileSync
} from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import config from '../cloudflare.config.ts';
import {
	BACKUP_PREFIX,
	MAX_AGE_MS,
	MAX_FUTURE_MS,
	backupKey,
	canonicalJson,
	contentChecksum,
	isBackupKey,
	latestBackupKey,
	parseBackup,
	restoreStatements
} from '../src/lib/server/backup-format.ts';
import { readBackupContent } from '../src/lib/server/backup.ts';

/** The scratch database's name. It MUST differ from the production database's. */
export const SCRATCH_NAME = 'mileage-dollar-tracker-restore-drill';

/** The backup bucket, which MUST be the BACKUPS bucket in cloudflare.config.ts. */
export const BUCKET = 'mileage-dollar-tracker-backups';

/**
 * A backup older than MAX_AGE_MS fails the drill, because it means the daily cron has stopped. The
 * constant is in backup-format.ts, which the footer's warning uses too, and Node runs that `.ts`
 * file directly, as this script already does for it.
 */
export { MAX_AGE_MS };

/**
 * A backup whose name is more than MAX_FUTURE_MS in the future fails the drill: its name or the
 * clock is wrong. The constant is in backup-format.ts, which the API's status read uses too.
 */
export { MAX_FUTURE_MS };

/**
 * At most this many statements go in one POST to D1's query API, which runs them as one batch. D1
 * documents no limit on a batch's statements over its API; a few hundred rows need only a few.
 */
export const MAX_BATCH_STATEMENTS = 100;

/**
 * At most this many bytes of SQL go in one POST. D1 refuses a statement over 100,000 bytes
 * (https://developers.cloudflare.com/d1/platform/limits/), and documents no limit on a request's
 * body, so a whole batch stays under 100,000 bytes even if D1 counted it as one statement.
 */
export const MAX_BATCH_BYTES = 64 * 1024;

/**
 * How long one POST of a batch MAY take. A request to the Cloudflare API must resolve in 30
 * seconds, which for D1 covers a whole batch (https://developers.cloudflare.com/d1/platform/limits/,
 * footnote 3), so the drill gives up a little sooner and fails.
 */
export const BATCH_TIMEOUT_MS = 25_000;

/** cf's list commands are asked for this many items, and fail closed if a page is full. */
const LIST_PAGE = 100;
const OBJECT_LIST_PAGE = 1000;
const MAX_OBJECT_PAGES = 10;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * The file in DIR where `create` records the id of the database it created, so that `restore` can
 * check the id it is given against a record of its own, not only against itself.
 */
export const CREATED_ID_FILE = 'created-id';

/**
 * The id `create` recorded in DIR/created-id. It throws, with a fixed message, if the file is
 * missing, unreadable, or not exactly one D1 id and a newline.
 * @param {string} dir
 * @returns {string}
 */
function recordedId(dir) {
	let text;
	try {
		text = readFileSync(join(dir, CREATED_ID_FILE), 'utf8');
	} catch {
		text = null;
	}
	const id = text?.endsWith('\n') ? text.slice(0, -1) : null;
	if (id === null || !UUID.test(id)) {
		throw new DrillError(
			`The create step's record of the scratch database's id, ${CREATED_ID_FILE}, is missing, unreadable or not an id. The drill writes nothing.`
		);
	}
	return id;
}

/** This repository's migrations. */
export const MIGRATIONS_DIR = fileURLToPath(new URL('../migrations/', import.meta.url));

/** The migrations the drill uses: MIGRATIONS_DIR, unless a caller of `run`, such as the spec, gives another. */
let migrationsDir = MIGRATIONS_DIR;

/** How the drill runs cf: node, and the cf in this repository's node_modules. */
export const CF_COMMAND = Object.freeze([
	process.execPath,
	fileURLToPath(new URL('../node_modules/cf/bin/cf', import.meta.url))
]);

/** The command `cf` runs: CF_COMMAND, unless a caller of `run`, such as the spec, gives another. */
let cfCommand = [...CF_COMMAND];

/** An error whose message holds nothing from inside a backup, so it MAY be printed. */
export class DrillError extends Error {}

/** HTTP statuses whose standard text MAY be printed from cf's stderr, because it holds no data. */
const STATUS_TEXTS = new Map([
	['400', 'Bad Request'],
	['401', 'Unauthorized'],
	['403', 'Forbidden'],
	['404', 'Not Found'],
	['405', 'Method Not Allowed'],
	['409', 'Conflict'],
	['413', 'Payload Too Large'],
	['422', 'Unprocessable Entity'],
	['429', 'Too Many Requests'],
	['500', 'Internal Server Error'],
	['502', 'Bad Gateway'],
	['503', 'Service Unavailable'],
	['504', 'Gateway Timeout']
]);

/**
 * The HTTP status a cf error names, such as ` (HTTP 403 Forbidden)`, or nothing. Only a line that
 * is exactly a standard status and its standard text is recognised, so no other text of stderr
 * can reach the output.
 * @param {string} stderr
 */
export function statusOf(stderr) {
	for (const line of stderr.split('\n')) {
		const match = /^[\s│|]*(\d{3}) ([A-Za-z ]+?)\s*$/.exec(line);
		if (match && STATUS_TEXTS.get(match[1]) === match[2]) return ` (HTTP ${match[1]} ${match[2]})`;
	}
	return '';
}

/**
 * Runs cf (cfCommand) with its output captured, never printed, and returns it. On failure it throws
 * a DrillError that says only `what` failed, and the HTTP status if cf names one. `args` MUST NOT
 * hold anything from inside a backup.
 * @param {string[]} args
 * @param {string} what What the call does, for the failure message, such as "Listing the backups".
 */
function cf(args, what) {
	const [command, ...prefix] = cfCommand;
	const result = spawnSync(command, [...prefix, ...args], {
		encoding: 'utf8',
		stdio: ['ignore', 'pipe', 'pipe'],
		maxBuffer: 512 * 1024 * 1024,
		// npm is not run, but should anything under cf start it, it keeps no debug log.
		env: { ...process.env, CF_SEND_TELEMETRY: '0', npm_config_logs_max: '0' }
	});
	if (result.error !== undefined || result.status !== 0) {
		throw new DrillError(`${what} failed${statusOf(result.stderr ?? '')}.`);
	}
	return { stdout: result.stdout, stderr: result.stderr };
}

/**
 * Parses cf's JSON answer, or throws a DrillError that does not quote it.
 * @param {string} text
 * @param {string} what
 * @returns {unknown}
 */
function json(text, what) {
	try {
		return JSON.parse(text);
	} catch {
		throw new DrillError(`${what} gave an answer that is not JSON.`);
	}
}

/**
 * Whether a value is a JSON object.
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isRecord(value) {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * A JSON array's items, or null if the value is not an array.
 * @param {unknown} value
 * @returns {unknown[] | null}
 */
function arrayOf(value) {
	return Array.isArray(value) ? /** @type {unknown[]} */ (value) : null;
}

/**
 * The `result_info` that cf prints on stderr for a paged list, or null.
 * @param {string} stderr
 * @returns {Record<string, unknown> | null}
 */
function resultInfo(stderr) {
	const line = stderr.split('\n').find((text) => text.startsWith('result_info: '));
	if (line === undefined) return null;
	try {
		const info = /** @type {unknown} */ (JSON.parse(line.slice('result_info: '.length)));
		return isRecord(info) ? info : null;
	} catch {
		return null;
	}
}

/** The production database's name and id, from cloudflare.config.ts, or a DrillError. */
export function productionDatabase() {
	const db = /** @type {{ name?: unknown, id?: unknown }} */ (config.worker.env.DB);
	if (typeof db.name !== 'string' || db.name === '' || typeof db.id !== 'string' || db.id === '') {
		throw new DrillError(
			'cloudflare.config.ts does not give the production database a name and id.'
		);
	}
	return { name: db.name, id: db.id };
}

/**
 * Throws unless a database, as cf describes it, is the scratch database and not the production one:
 * a valid id that is not the production id, and the scratch name, which is not the production name.
 * @param {{ id: unknown, name?: unknown }} target
 * @param {{ name: string, id: string }} production
 * @param {boolean} [checkName] Whether `target.name` is known and MUST be the scratch name.
 * @returns {string} The target's id.
 */
export function checkScratchTarget(target, production, checkName = true) {
	if (SCRATCH_NAME === production.name) {
		throw new DrillError(
			'The scratch database name is the production database name. Nothing is changed.'
		);
	}
	if (typeof target.id !== 'string' || !UUID.test(target.id)) {
		throw new DrillError('The scratch database id is missing or malformed. Nothing is changed.');
	}
	if (target.id === production.id) {
		throw new DrillError(
			`The database ${target.id} is the production database. The drill MUST NOT change it, and changes nothing.`
		);
	}
	if (checkName && target.name !== SCRATCH_NAME) {
		throw new DrillError(
			`The database ${target.id} is not named ${SCRATCH_NAME}. The drill changes nothing.`
		);
	}
	return target.id;
}

/**
 * Reads a database by id and throws unless it is the scratch database (checkScratchTarget).
 * @param {string} id
 * @param {{ name: string, id: string }} production
 */
function guardScratch(id, production) {
	checkScratchTarget({ id }, production, false);
	const found = /** @type {{ uuid?: unknown, name?: unknown }} */ (
		json(cf(['d1', 'get', id], `Reading the database ${id}`).stdout, `Reading the database ${id}`)
	);
	if (found?.uuid !== id) {
		throw new DrillError(
			`Reading the database ${id} gave another database. The drill changes nothing.`
		);
	}
	return checkScratchTarget({ id, name: found.name }, production);
}

/**
 * The databases named exactly SCRATCH_NAME, as `{ uuid, name }`.
 * @returns {{ uuid: unknown, name: unknown }[]}
 */
function scratchDatabases() {
	const what = 'Listing the D1 databases by the scratch name';
	const listed = json(
		cf(['d1', 'list', '--name', SCRATCH_NAME, '--per-page', String(LIST_PAGE)], what).stdout,
		what
	);
	if (!Array.isArray(listed)) throw new DrillError(`${what} gave an answer of the wrong form.`);
	if (listed.length >= LIST_PAGE) {
		throw new DrillError(`${what} filled a page, so the drill cannot be sure it saw them all.`);
	}
	return /** @type {{ uuid: unknown, name: unknown }[]} */ (listed).filter(
		(db) => db?.name === SCRATCH_NAME
	);
}

/** How many times, and how far apart, a delete is checked before it counts as failed. */
const DELETE_CHECKS = 3;
const DELETE_CHECK_INTERVAL_MS = 2000;

/**
 * Deletes a database by id with `--force`, then checks it is no longer listed under the scratch
 * name, a few times in case the list lags. The caller MUST have checked the id with guardScratch or
 * checkScratchTarget.
 * @param {string} id
 */
async function deleteDatabase(id) {
	cf(['d1', 'delete', id, '--force'], `Deleting the scratch database ${id}`);
	for (let check = 1; check <= DELETE_CHECKS; check += 1) {
		if (!scratchDatabases().some((db) => db.uuid === id)) return;
		if (check < DELETE_CHECKS) await sleep(DELETE_CHECK_INTERVAL_MS);
	}
	throw new DrillError(`The scratch database ${id} is still listed after its delete.`);
}

/**
 * The time in a backup's name, `backups/<UTC time>.json`.
 * @param {string} key
 */
export function backupTime(key) {
	const match = /^backups\/(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})Z\.json$/.exec(key);
	if (!match || !isBackupKey(key))
		throw new DrillError('A backup name is not in the expected form.');
	const time = new Date(`${match[1]}T${match[2]}:${match[3]}:${match[4]}Z`);
	if (Number.isNaN(time.getTime()) || backupKey(time) !== key) {
		throw new DrillError('A backup name holds no valid time.');
	}
	return time;
}

/**
 * An age in words, such as `1 day, 3 hours and 5 minutes`.
 * @param {number} ms
 */
export function formatAge(ms) {
	const minutes = Math.max(0, Math.floor(ms / 60_000));
	/** @param {number} n @param {string} unit */
	const part = (n, unit) => `${n} ${unit}${n === 1 ? '' : 's'}`;
	const days = Math.floor(minutes / 1440);
	const hours = Math.floor((minutes % 1440) / 60);
	const parts = [
		...(days > 0 ? [part(days, 'day')] : []),
		...(days > 0 || hours > 0 ? [part(hours, 'hour')] : []),
		part(minutes % 60, 'minute')
	];
	return parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
}

/**
 * Splits statements into batches of at most MAX_BATCH_STATEMENTS statements and MAX_BATCH_BYTES
 * bytes each, in order, each statement ending in `;` and a newline. It throws if one statement alone
 * is too large, without quoting it.
 * @param {string[]} statements
 * @returns {string[]} Each batch's SQL.
 */
export function chunkStatements(statements) {
	/** @type {string[]} */
	const files = [];
	/** @type {string[]} */
	let lines = [];
	let bytes = 0;
	for (const sql of statements) {
		const line = `${sql};\n`;
		const size = Buffer.byteLength(line);
		if (size > MAX_BATCH_BYTES) {
			throw new DrillError(
				`A statement of the restore is over ${MAX_BATCH_BYTES} bytes, too large to load in one call.`
			);
		}
		if (lines.length >= MAX_BATCH_STATEMENTS || bytes + size > MAX_BATCH_BYTES) {
			files.push(lines.join(''));
			lines = [];
			bytes = 0;
		}
		lines.push(line);
		bytes += size;
	}
	if (lines.length > 0) files.push(lines.join(''));
	return files;
}

/**
 * The migration files to apply for a schema version: 0001 to that version, one per number.
 * @param {number} version
 * @param {string} [dir]
 */
export function migrationsThrough(version, dir = migrationsDir) {
	const files = readdirSync(dir)
		.filter((file) => file.endsWith('.sql'))
		.sort();
	const numbers = files.map((file) => Number.parseInt(file, 10));
	const newest = Math.max(...numbers);
	if (!Number.isSafeInteger(version) || version < 1 || version > newest) {
		throw new DrillError(
			`The backup is at schema version ${version}, and the migrations here run from 1 to ${newest}, so the drill cannot restore it.`
		);
	}
	const wanted = files.filter((_, i) => numbers[i] <= version);
	const expected = Array.from({ length: version }, (_, i) => i + 1);
	if (canonicalJson(wanted.map((file) => Number.parseInt(file, 10))) !== canonicalJson(expected)) {
		throw new DrillError(`The migrations are not numbered 1 to ${version} with one file each.`);
	}
	return wanted;
}

/**
 * A D1Database over `cf d1 query`, with just what readBackupContent uses: `prepare(sql).all()` and
 * `batch(statements)`. cf prints the API's result, one `{ results, success }` per statement.
 * @param {string} id
 * @returns {D1Database}
 */
function d1Over(id) {
	/** @param {string[]} sqls */
	const run = (sqls) => {
		const what = 'Reading the scratch database';
		const answer = json(
			cf(['d1', 'query', id, '--batch', JSON.stringify(sqls.map((sql) => ({ sql })))], what).stdout,
			what
		);
		const items = arrayOf(answer);
		if (
			items === null ||
			items.length !== sqls.length ||
			!items.every((item) => isRecord(item) && item.success === true && arrayOf(item.results))
		) {
			throw new DrillError(`${what} gave an answer of the wrong form.`);
		}
		return /** @type {{ results: Record<string, unknown>[] }[]} */ (items).map(({ results }) => ({
			results
		}));
	};
	/** @param {string} sql */
	const prepare = (sql) => ({ sql, all: () => Promise.resolve(run([sql])[0]) });
	const db = {
		prepare,
		/** @param {{ sql: string }[]} statements */
		batch: (statements) => Promise.resolve(run(statements.map(({ sql }) => sql)))
	};
	return /** @type {D1Database} */ (/** @type {unknown} */ (db));
}

/**
 * The bucket name from cloudflare.config.ts, which MUST be BUCKET.
 * @returns {string}
 */
function backupBucket() {
	const bucket = /** @type {{ name?: unknown }} */ (config.worker.env.BACKUPS).name;
	if (bucket !== BUCKET)
		throw new DrillError(`The BACKUPS bucket in cloudflare.config.ts is not ${BUCKET}.`);
	return bucket;
}

/**
 * Every object name under the backup prefix, following cf's pages.
 * @param {string} bucket
 * @returns {string[]}
 */
function listBackupNames(bucket) {
	const what = 'Listing the backups';
	/** @type {string[]} */
	const keys = [];
	/** @type {string | undefined} */
	let cursor;
	for (let page = 0; page < MAX_OBJECT_PAGES; page += 1) {
		const args = ['r2', 'objects', 'list', '--bucket-name', bucket, '--prefix', BACKUP_PREFIX];
		args.push('--per-page', String(OBJECT_LIST_PAGE), ...(cursor ? ['--cursor', cursor] : []));
		const { stdout, stderr } = cf(args, what);
		const listed = json(stdout, what);
		const objects = arrayOf(listed) ?? (isRecord(listed) ? arrayOf(listed.objects) : null);
		if (
			objects === null ||
			!objects.every((object) => isRecord(object) && typeof object.key === 'string')
		) {
			throw new DrillError(`${what} gave an answer of the wrong form.`);
		}
		keys.push(.../** @type {{ key: string }[]} */ (objects).map(({ key }) => key));
		const info = resultInfo(stderr);
		if (info?.is_truncated === true && typeof info.cursor === 'string' && info.cursor !== '') {
			cursor = info.cursor;
		} else if (
			info?.is_truncated === true ||
			(info === null && objects.length >= OBJECT_LIST_PAGE)
		) {
			throw new DrillError(`${what} gave a full page with no way to read the next.`);
		} else {
			return keys;
		}
	}
	throw new DrillError(`${what} gave more pages than expected.`);
}

/** The Cloudflare API's base URL. */
const API = 'https://api.cloudflare.com/client/v4';

/**
 * The account id and token from the environment, checked. The token MUST go only in an
 * Authorization header, never in a URL, an argument or the output.
 */
function apiCredentials() {
	const account = process.env.CLOUDFLARE_ACCOUNT_ID ?? '';
	const token = process.env.CLOUDFLARE_API_TOKEN ?? '';
	if (!/^[0-9a-f]{32}$/.test(account)) {
		throw new DrillError('CLOUDFLARE_ACCOUNT_ID is not a 32-character hex account id.');
	}
	if (token === '') throw new DrillError('The CLOUDFLARE_API_TOKEN secret is not set.');
	return { account, token };
}

/**
 * An HTTP status for a message: the code, and its standard text if STATUS_TEXTS has it.
 * @param {number} status
 */
function httpStatus(status) {
	const text = STATUS_TEXTS.get(String(status));
	return `HTTP ${status}${text ? ` ${text}` : ''}`;
}

/**
 * Loads batches of SQL into the scratch database, one POST each to D1's query API, in order. D1
 * runs a request's statements as one batch, in one transaction, so a failed batch changes nothing,
 * and any failed batch fails the drill. Right before the first POST it checks the target again:
 * that `id`, the id the workflow gave `restore` from the create step's output, equals `createdId`,
 * the id the create step recorded in DIR/created-id (recordedId); that it is not the production
 * id; and that cf reads it as the scratch database. If any check fails it sends nothing. A
 * request's body, its answer's body and the API's error messages are never printed; an answer
 * counts as success only when it is HTTP 2xx and its JSON says `success: true` for the request and
 * for every statement.
 * @param {string} id
 * @param {string} createdId
 * @param {string[]} batches
 * @param {{ name: string, id: string }} production
 */
export async function loadBatches(id, createdId, batches, production) {
	if (id !== createdId) {
		throw new DrillError(
			'The load target is not the database the create step returned. Nothing is sent.'
		);
	}
	checkScratchTarget({ id }, production, false);
	const { account, token } = apiCredentials();
	guardScratch(id, production);
	const url = `${API}/accounts/${account}/d1/database/${id}/query`;
	for (const [index, sql] of batches.entries()) {
		const what = `Loading batch ${index + 1} of ${batches.length} into the scratch database`;
		let response;
		try {
			response = await fetch(url, {
				method: 'POST',
				headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
				body: JSON.stringify({ sql }),
				redirect: 'error',
				signal: AbortSignal.timeout(BATCH_TIMEOUT_MS)
			});
		} catch (error) {
			throw new DrillError(
				error instanceof Error && error.name === 'TimeoutError'
					? `${what} timed out after ${BATCH_TIMEOUT_MS / 1000} seconds.`
					: `${what} failed before an answer came.`
			);
		}
		if (!response.ok) {
			// The body is not read: the API's error can quote the SQL it ran.
			await response.body?.cancel();
			throw new DrillError(`${what} failed with ${httpStatus(response.status)}.`);
		}
		/** @type {unknown} */
		let answer;
		try {
			answer = await response.json();
		} catch {
			throw new DrillError(
				`${what} gave an answer that is not JSON (${httpStatus(response.status)}).`
			);
		}
		const results = isRecord(answer) && answer.success === true ? arrayOf(answer.result) : null;
		if (
			results === null ||
			results.length === 0 ||
			!results.every((result) => isRecord(result) && result.success === true)
		) {
			throw new DrillError(`${what} gave an unsuccessful answer (${httpStatus(response.status)}).`);
		}
	}
}

/**
 * Downloads one object from the bucket to a file, with the token from the environment.
 * @param {string} bucket
 * @param {string} key
 * @param {string} file
 */
async function downloadBackup(bucket, key, file) {
	const { account, token } = apiCredentials();
	// The key's slash is kept, as the API requires; its other characters need no escaping, because
	// backupTime has checked that it is the prefix, digits, letters, dashes and `.json`.
	const url = `${API}/accounts/${account}/r2/buckets/${bucket}/objects/${key}`;
	let response;
	try {
		response = await fetch(url, {
			headers: { Authorization: `Bearer ${token}` },
			redirect: 'error',
			signal: AbortSignal.timeout(120_000)
		});
	} catch {
		throw new DrillError('Downloading the backup failed before an answer came.');
	}
	if (!response.ok) {
		// The body is not read: an error's body could quote the object.
		await response.body?.cancel();
		throw new DrillError(`Downloading the backup failed with HTTP ${response.status}.`);
	}
	const bytes = Buffer.from(await response.arrayBuffer());
	writeFileSync(file, bytes, { mode: 0o600 });
	return bytes.length;
}

/**
 * Reads the downloaded backup and checks it with parseBackup. A failure says which check, without
 * the parser's message, which can name a part of the file.
 * @param {string} dir
 */
async function readDownloaded(dir) {
	let text;
	try {
		text = readFileSync(join(dir, 'backup.json'), 'utf8');
	} catch {
		throw new DrillError(`There is no downloaded backup in ${dir}. Run the fetch step first.`);
	}
	try {
		return await parseBackup(text);
	} catch {
		throw new DrillError(
			"The backup failed parseBackup's checks of its format, shape, canonical form and checksum, so it is not restored."
		);
	}
}

/**
 * A count with its noun, such as `1 row` or `2 rows`.
 * @param {number} n
 * @param {string} noun
 */
function count(n, noun) {
	return `${n} ${noun}${n === 1 ? '' : noun.endsWith('h') ? 'es' : 's'}`;
}

/**
 * Prints each table's name and row count. Table names are the schema's, not data.
 * @param {{ name: string, rows: unknown[] }[]} tables
 */
function printCounts(tables) {
	for (const { name, rows } of tables) console.log(`  ${name}: ${count(rows.length, 'row')}`);
}

/** The schema version of migration 0010, which added the `tickets` table. */
export const TICKETS_SCHEMA_VERSION = 10;

/**
 * Throws, with a fixed message, when a backup at or after the schema version of the tickets table
 * has no such table, which means the daily backup does not carry the tickets.
 * @param {{ schemaVersion: number, tables: { name: string }[] }} content
 */
export function requireTickets(content) {
	if (
		content.schemaVersion >= TICKETS_SCHEMA_VERSION &&
		!content.tables.some((table) => table.name === 'tickets')
	) {
		throw new DrillError(
			`The backup is at schema version ${content.schemaVersion}, which has a tickets table, but it holds none.`
		);
	}
}

/**
 * Checks that the restored `tickets` table holds exactly the backup's rows, and returns a fixed
 * sentence with the counts of tickets and of flights on a ticket, or null for a backup before the
 * table. Nothing from a row is in the sentence or in the error.
 * @param {{ schemaVersion: number, tables: { name: string, columns: string[], rows: unknown[][] }[] }} backup
 * @param {{ tables: { name: string, columns: string[], rows: unknown[][] }[] }} dumped
 * @returns {string | null}
 */
export function checkTickets(backup, dumped) {
	if (backup.schemaVersion < TICKETS_SCHEMA_VERSION) return null;
	requireTickets(backup);
	const saved = backup.tables.find((table) => table.name === 'tickets');
	const restored = dumped.tables.find((table) => table.name === 'tickets');
	if (!saved || !restored || canonicalJson(saved) !== canonicalJson(restored)) {
		throw new DrillError("The restored tickets table does not hold the backup's rows.");
	}
	const flights = dumped.tables.find((table) => table.name === 'flights');
	const at = flights ? flights.columns.indexOf('ticket_id') : -1;
	if (!flights || at < 0) {
		throw new DrillError('The restored flights table has no ticket_id column.');
	}
	const linked = flights.rows.filter((row) => row[at] !== null).length;
	return `The tickets match: ${count(restored.rows.length, 'ticket')} restored as backed up, and ${count(linked, 'flight')} on a ticket.`;
}

/**
 * `fetch DIR`: picks the newest backup, checks its age, downloads and checks it.
 * @param {string | undefined} dir
 * @param {Date} now
 */
export async function fetchStep(dir, now = new Date()) {
	if (!dir) throw new DrillError('Usage: node scripts/restore-drill.js fetch DIR');
	const bucket = backupBucket();
	const key = latestBackupKey(listBackupNames(bucket));
	if (key === null) {
		throw new DrillError(
			`The bucket ${bucket} holds no backup, so there is nothing to restore. The drill wrote nothing.`
		);
	}
	const age = now.getTime() - backupTime(key).getTime();
	console.log(`The newest backup is ${key}.`);
	if (age < -MAX_FUTURE_MS) {
		throw new DrillError('Its name is a time in the future, so the drill stops. It wrote nothing.');
	}
	console.log(`It is ${formatAge(age)} old.`);
	if (age > MAX_AGE_MS) {
		throw new DrillError(
			'It is more than 2 days old, so the daily backup has stopped. The drill wrote nothing.'
		);
	}
	mkdirSync(dir, { recursive: true, mode: 0o700 });
	const bytes = await downloadBackup(bucket, key, join(dir, 'backup.json'));
	const backup = await readDownloaded(dir);
	if (backupKey(new Date(backup.takenAt)) !== key) {
		throw new DrillError("The backup's takenAt is not the time in its name.");
	}
	migrationsThrough(backup.content.schemaVersion);
	requireTickets(backup.content);
	console.log(
		`Downloaded it (${bytes} bytes). It is at schema version ${backup.content.schemaVersion}, and its checksum matches its content. Its tables:`
	);
	printCounts(backup.content.tables);
}

/**
 * `create`: deletes a leftover scratch database, creates a new one, writes its id to
 * $GITHUB_OUTPUT as `id`, and records it in DIR/created-id for `restore` to check.
 * @param {string} dir The directory `fetch` made.
 */
export async function createStep(dir) {
	if (!dir) throw new DrillError('Usage: node scripts/restore-drill.js create DIR');
	const output = process.env.GITHUB_OUTPUT;
	if (!output) throw new DrillError('GITHUB_OUTPUT is not set, so the id could not be passed on.');
	let made;
	try {
		made = statSync(dir).isDirectory();
	} catch {
		made = false;
	}
	if (!made) {
		throw new DrillError(
			"The drill's directory does not exist, so the fetch step did not finish. The drill creates nothing."
		);
	}
	const production = productionDatabase();
	if (SCRATCH_NAME === production.name) checkScratchTarget({ id: '' }, production);

	const leftovers = scratchDatabases();
	if (leftovers.length > 1) {
		throw new DrillError(
			`${leftovers.length} databases are named ${SCRATCH_NAME}, so the drill deletes none of them and stops.`
		);
	}
	if (leftovers.length === 1) {
		const id = checkScratchTarget({ id: leftovers[0].uuid, name: leftovers[0].name }, production);
		await deleteDatabase(id);
		console.log(`Deleted the scratch database ${id}, left by an earlier run.`);
	}

	const what = 'Creating the scratch database';
	const created = /** @type {{ uuid?: unknown, name?: unknown }} */ (
		json(cf(['d1', 'create', '--name', SCRATCH_NAME], what).stdout, what)
	);
	// The id is checked before it is passed on, so the delete step never gets the production id.
	// It goes to the step output first, so that the delete step can remove the database even if
	// the record below cannot be written, and then to DIR/created-id, mode 0600, which restore
	// checks the id it is given against.
	const id = checkScratchTarget({ id: created?.uuid }, production, false);
	appendFileSync(output, `id=${id}\n`);
	const record = join(dir, CREATED_ID_FILE);
	rmSync(record, { force: true });
	writeFileSync(record, `${id}\n`, { mode: 0o600, flag: 'wx' });
	checkScratchTarget({ id, name: created.name }, production);
	console.log(`Created the scratch database ${SCRATCH_NAME}, id ${id}.`);
}

/**
 * `restore DIR ID`: migrates, loads and dumps the scratch database, and compares the checksums.
 * @param {string | undefined} dir
 * @param {string | undefined} id
 */
export async function restoreStep(dir, id) {
	if (!dir || !id) throw new DrillError('Usage: node scripts/restore-drill.js restore DIR ID');
	const production = productionDatabase();
	apiCredentials();
	// `id` comes from the create step's output, through the workflow; `createdId` from the file the
	// create step wrote. They MUST agree before anything is written, and loadBatches checks them
	// again right before its first POST.
	const createdId = recordedId(dir);
	if (id !== createdId) {
		throw new DrillError(
			`The id given to restore is not the id the create step recorded in ${CREATED_ID_FILE}. The drill writes nothing.`
		);
	}
	const backup = await readDownloaded(dir);
	const version = backup.content.schemaVersion;
	const files = migrationsThrough(version);
	guardScratch(id, production);

	// Only the migrations up to the backup's version, from a copy, so that cf applies no later one.
	const migrations = join(dir, 'migrations');
	rmSync(migrations, { recursive: true, force: true });
	mkdirSync(migrations, { recursive: true, mode: 0o700 });
	for (const file of files) copyFileSync(join(migrationsDir, file), join(migrations, file));
	cf(
		['d1', 'migrations', 'apply', id, '--dir', migrations],
		'Applying the migrations to the scratch database'
	);
	console.log(`Applied migrations 1 to ${version} to the scratch database.`);

	// restoreStatements needs every table of the backup, with the same columns, at the same version.
	const db = d1Over(id);
	const migrated = await readBackupContent(db);
	/** @param {{ name: string, columns: string[] }[]} tables */
	const shape = (tables) =>
		new Map(tables.map(({ name, columns }) => [name, canonicalJson(columns)]));
	const want = shape(backup.content.tables);
	const have = shape(migrated.tables);
	const unlike = [...new Set([...want.keys(), ...have.keys()])]
		.filter((name) => want.get(name) !== have.get(name))
		.sort();
	if (unlike.length > 0 || migrated.schemaVersion !== version) {
		throw new DrillError(
			`The migrated scratch database does not have the backup's tables and columns at schema version ${version}. Tables that differ: ${unlike.join(', ') || 'none'}.`
		);
	}

	// The rows go to D1 only in the bodies of POSTs, never on a command line or in a file.
	const batches = chunkStatements(restoreStatements(backup.content));
	const rows = backup.content.tables.reduce((sum, table) => sum + table.rows.length, 0);
	await loadBatches(id, createdId, batches, production);
	console.log(
		`Loaded ${count(rows, 'row')} in ${count(batches.length, 'batch')} of at most ${MAX_BATCH_STATEMENTS} statements.`
	);

	const dumped = await readBackupContent(db);
	console.log('Dumped the scratch database. Its tables:');
	printCounts(dumped.tables);
	const ticketsLine = checkTickets(backup.content, dumped);
	if (ticketsLine !== null) console.log(ticketsLine);
	if ((await contentChecksum(dumped)) === backup.sha256) {
		console.log("The checksums match: the scratch database dumps to the backup's checksum.");
		return;
	}
	const backupTables = new Map(backup.content.tables.map((t) => [t.name, canonicalJson(t)]));
	const dumpedTables = new Map(dumped.tables.map((t) => [t.name, canonicalJson(t)]));
	const differ = [...new Set([...backupTables.keys(), ...dumpedTables.keys()])]
		.filter((name) => backupTables.get(name) !== dumpedTables.get(name))
		.sort();
	const versions = dumped.schemaVersion === version ? '' : ' The schema versions differ.';
	throw new DrillError(
		`The checksums do not match. Tables whose checksums differ: ${differ.join(', ') || 'none'}.${versions}`
	);
}

/**
 * `delete ID`: deletes the scratch database by the id the create step returned, and checks it is
 * gone. It deletes nothing without an id, or if the id is the production one or not the scratch's.
 * @param {string | undefined} id
 */
export async function deleteStep(id) {
	if (!id) {
		throw new DrillError(
			'The create step did not run or gave no id, so the drill deletes nothing.'
		);
	}
	const production = productionDatabase();
	guardScratch(id, production);
	await deleteDatabase(id);
	console.log(`Deleted the scratch database ${id}, and it is no longer listed.`);
}

/**
 * @param {string[]} argv
 * @returns {Promise<void>}
 */
async function main([command, ...args]) {
	switch (command) {
		case 'fetch':
			return fetchStep(args[0]);
		case 'create':
			return createStep(args[0]);
		case 'restore':
			return restoreStep(args[0], args[1]);
		case 'delete':
			return deleteStep(args[0]);
		default:
			throw new DrillError(
				'Usage: node scripts/restore-drill.js <fetch DIR|create DIR|restore DIR ID|delete ID>'
			);
	}
}

/**
 * Runs one command and returns its exit code, printing a failure only as described at the top. A
 * caller MAY give another `cfCommand` and `migrationsDir`; the spec does, to run a fake cf and a
 * fictional migration. The workflow runs this file directly, which always uses CF_COMMAND and
 * MIGRATIONS_DIR.
 * @param {string[]} argv
 * @param {{ cfCommand?: readonly string[], migrationsDir?: string }} [options]
 * @returns {Promise<number>}
 */
export async function run(argv, options = {}) {
	cfCommand = [...(options.cfCommand ?? CF_COMMAND)];
	migrationsDir = options.migrationsDir ?? MIGRATIONS_DIR;
	try {
		await main(argv);
		return 0;
	} catch (error) {
		if (error instanceof DrillError) {
			console.error(`Error: ${error.message}`);
		} else {
			// Only the class and code: a message, such as JSON.parse's, can quote what it read.
			const code = /** @type {{ code?: unknown }} */ (error)?.code;
			const name = error instanceof Error ? error.name : typeof error;
			console.error(
				`Error: the drill stopped on an unexpected ${name}${typeof code === 'string' ? ` (${code})` : ''}. Its message is not shown, because it could quote the backup.`
			);
		}
		return 1;
	}
}

if (import.meta.main) process.exitCode = await run(process.argv.slice(2));
