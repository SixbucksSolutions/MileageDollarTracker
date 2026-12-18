// Runs scripts/restore-drill.js end to end against a fake cf and a fake `fetch`, with a fictional
// backup that the merged backup.ts made from Miniflare's D1. The fakes keep each D1 database in a
// real SQLite file (node:sqlite), and R2's objects in files, so the drill migrates, loads and dumps
// real tables. The drill runs with the repository's migrations plus a fictional one numbered after
// the newest, which adds a table that holds a REAL and a BLOB, which no real column can. Every
// value is fictional.
import { spawnSync } from 'node:child_process';
import {
	chmodSync,
	copyFileSync,
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import config from '../cloudflare.config.ts';
import {
	MAX_FUTURE_MS as FORMAT_MAX_FUTURE_MS,
	backupKey,
	restoreStatements,
	serializeBackup,
	type BackupContent
} from '../src/lib/server/backup-format.ts';
import { readBackupContent } from '../src/lib/server/backup.ts';
import {
	startTestDb,
	statements,
	type TestDb
} from '../src/lib/server/test-support/miniflare-d1.ts';
import {
	CF_COMMAND,
	CREATED_ID_FILE,
	MIGRATIONS_DIR,
	loadBatches,
	MAX_BATCH_BYTES,
	MAX_BATCH_STATEMENTS,
	MAX_FUTURE_MS,
	SCRATCH_NAME,
	checkScratchTarget,
	chunkStatements,
	formatAge,
	migrationsThrough,
	statusOf
} from './restore-drill.js';

const script = fileURLToPath(new URL('./restore-drill.js', import.meta.url));
const repo = fileURLToPath(new URL('..', import.meta.url));
const splitterUrl = new URL('../src/lib/server/test-support/miniflare-d1.ts', import.meta.url).href;
const productionId = config.worker.env.DB.id as string;
const ACCOUNT = 'f'.repeat(32);
const TOKEN = 'fictional-token-value';

// The fake cf, which the spec's runner gives `run` as its cfCommand. It logs each call's arguments
// to $STATE/calls, and fails a call whose arguments contain a line of $STATE/fail, echoing those
// arguments on stdout and stderr, as a real error can quote the SQL it ran. Any command it does not
// know fails.
const fakeCf = `import { appendFileSync, existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const state = process.env.STATE;
const args = process.argv.slice(2);
const line = args.join(' ');
appendFileSync(join(state, 'calls'), JSON.stringify(args) + '\\n');
const read = (name, fallback) => existsSync(join(state, name)) ? readFileSync(join(state, name), 'utf8') : fallback;
const flag = (name) => { const i = args.indexOf(name); return i < 0 ? undefined : args[i + 1]; };
for (const prefix of read('fail', '').split('\\n')) {
	if (prefix !== '' && line.includes(prefix)) {
		console.log('Fictional API error for: ' + line);
		console.error('Fictional API error for: ' + line);
		console.error('│ 500 Internal Server Error');
		process.exit(1);
	}
}
const registry = () => JSON.parse(read('d1.json', '[]'));
const save = (dbs) => writeFileSync(join(state, 'd1.json'), JSON.stringify(dbs));
const open = (id) => {
	if (!registry().some((db) => db.uuid === id)) { console.error('│ 404 Not Found'); process.exit(1); }
	return new DatabaseSync(join(state, 'db-' + id + '.sqlite'));
};
const out = (value) => console.log(JSON.stringify(value, null, 2));
const [a, b, c] = args;
if (a === 'd1' && b === 'list') {
	const name = flag('--name') ?? '';
	out(registry().filter((db) => db.name.includes(name)));
	console.error('result_info: {"count":0}');
} else if (a === 'd1' && b === 'create') {
	const uuid = read('createId', '').trim() || randomUUID();
	save([...registry(), { uuid, name: flag('--name') }]);
	out({ uuid, name: flag('--name'), created_at: '2099-01-01T00:00:00Z' });
} else if (a === 'd1' && b === 'get') {
	const found = registry().find((db) => db.uuid === c);
	if (!found) { console.error('│ 404 Not Found'); process.exit(1); }
	out(found);
} else if (a === 'd1' && b === 'delete' && args.includes('--force')) {
	if (!registry().some((db) => db.uuid === c)) { console.error('│ 404 Not Found'); process.exit(1); }
	if (!existsSync(join(state, 'stickyDelete'))) {
		save(registry().filter((db) => db.uuid !== c));
		rmSync(join(state, 'db-' + c + '.sqlite'), { force: true });
	}
} else if (a === 'd1' && b === 'migrations' && c === 'apply') {
	const db = open(args[3]);
	const dir = flag('--dir');
	// The spec precomputes each file's split with the same function, in $SPLITS, because loading
	// that function here costs seconds of CPU in every call. A file the spec did not precompute, or
	// whose text differs from the precomputed text, is split by loading the function.
	const presplit = process.env.SPLITS ? JSON.parse(readFileSync(process.env.SPLITS, 'utf8')) : {};
	const split = async (file, text) =>
		presplit[file]?.text === text ? presplit[file].statements : (await import(${JSON.stringify(splitterUrl)})).statements(text);
	db.exec('CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TEXT)');
	const done = new Set(db.prepare('SELECT name FROM d1_migrations').all().map((row) => row.name));
	const applied = [];
	for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
		if (done.has(file)) continue;
		// Split as Miniflare's test database splits them, so that a table's SQL in sqlite_master
		// matches the backup's.
		const text = readFileSync(join(dir, file), 'utf8');
		for (const sql of await split(file, text)) db.prepare(sql).run();
		db.prepare('INSERT INTO d1_migrations (name) VALUES (?)').run(file);
		applied.push({ name: file, status: '✅' });
	}
	// $STATE/renameOnApply renames the database to the production name once it is migrated, so
	// that the check right before the first load finds it is no longer the scratch database.
	if (existsSync(join(state, 'renameOnApply'))) {
		save(registry().map((d) => (d.uuid === args[3] ? { ...d, name: 'mileage-dollar-tracker' } : d)));
	}
	out(applied);
} else if (a === 'd1' && b === 'query') {
	const db = open(c);
	const marker = read('badType', '');
	const results = JSON.parse(flag('--batch')).map(({ sql }) => ({
		// $STATE/badType holds a value to report as a storage class, so that the dump fails on an
		// error that is not the drill's own and whose message holds that value.
		results: db.prepare(sql).all().map((row) => (marker !== '' && 't0' in row ? { ...row, t0: marker } : row)),
		success: true,
		meta: {}
	}));
	out(results);
} else if (a === 'r2' && b === 'objects' && c === 'list') {
	const prefix = flag('--prefix') ?? '';
	const dir = join(state, 'r2');
	const keys = existsSync(dir) ? readdirSync(dir).map(decodeURIComponent) : [];
	out(keys.filter((key) => key.startsWith(prefix)).map((key) => ({ key, size: statSync(join(dir, encodeURIComponent(key))).size })));
	console.error('result_info: {"is_truncated":false,"per_page":1000}');
} else {
	console.error('Unexpected command: ' + line);
	process.exit(2);
}
`;

// A tripwire on PATH: the drill MUST NOT run cf through npx, so a call to npx marks the run.
const tripwireNpx = `#!/bin/sh
touch "$STATE/npx-called"
exit 1
`;

/** A fictional value of each storage class, distinctive enough that nothing else contains it. */
const MARKERS = {
	text: 'Fictional-text-marker-QX7',
	integer: '731415926535',
	real: '2718.28182845',
	blob: 'DEADBEEFCAFEF00D'
};

/** The fictional `body_sha256` of the fixture's idempotency key, distinctive enough to find. */
const KEY_SHA256 = '5eed'.repeat(16);

/** A fictional marker in the fake D1's error messages. It MUST NOT reach the output. */
const ERROR_MARKER = 'Fictional-error-marker-ZK9';

// The fake fetch, loaded with --import. It logs each request's method, URL and Authorization
// header to $STATE/fetches, and each D1 POST's body to $STATE/bodies, and answers only:
//   - The R2 objects API's GET, with the key's slash kept and the fictional token, from the files
//     the fake cf lists. If $STATE/fail has a line "r2 get", it answers 500 with a body that quotes
//     the object, as an error could.
//   - D1's query API's POST, with the fictional token and a JSON body {sql}, against the database's
//     SQLite file, in one transaction. $STATE/drop names a value whose statement is silently
//     skipped, so that a row does not restore. $STATE/postFail makes it fail as D1 can, with an
//     error message that holds ERROR_MARKER and the SQL: "500" answers HTTP 500, "successFalse"
//     answers 200 with success false but every statement's success true, "statementFalse" answers
//     200 with one statement's success false, "oneOfSeveralFalse" answers 200 with three
//     results of which only the middle one is unsuccessful, "timeout" throws the TimeoutError that
//     AbortSignal.timeout raises, and "network" throws a TypeError that quotes the error.
const fakeFetch = `import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
const state = process.env.STATE;
const read = (name) => existsSync(join(state, name)) ? readFileSync(join(state, name), 'utf8') : '';
const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });
globalThis.fetch = async (url, init = {}) => {
	const headers = init.headers ?? {};
	appendFileSync(join(state, 'fetches'), JSON.stringify({ method: init.method ?? 'GET', url: String(url), authorization: headers.Authorization ?? null, headers }) + '\\n');
	if (headers.Authorization !== 'Bearer ${TOKEN}' || init.redirect !== 'error') return json({ success: false }, 400);
	const r2 = /^https:\\/\\/api\\.cloudflare\\.com\\/client\\/v4\\/accounts\\/${ACCOUNT}\\/r2\\/buckets\\/mileage-dollar-tracker-backups\\/objects\\/(backups\\/[^%]+)$/.exec(String(url));
	if (r2 && (init.method ?? 'GET') === 'GET') {
		const file = join(state, 'r2', encodeURIComponent(r2[1]));
		if (!existsSync(file)) return new Response('{}', { status: 404 });
		const body = readFileSync(file, 'utf8');
		return read('fail').split('\\n').includes('r2 get') ? new Response('Fictional error quoting ' + body, { status: 500 }) : new Response(body);
	}
	const d1 = /^https:\\/\\/api\\.cloudflare\\.com\\/client\\/v4\\/accounts\\/${ACCOUNT}\\/d1\\/database\\/([0-9a-f-]{36})\\/query$/.exec(String(url));
	if (!d1 || init.method !== 'POST' || headers['Content-Type'] !== 'application/json') return json({ success: false }, 400);
	if (!JSON.parse(read('d1.json') || '[]').some((db) => db.uuid === d1[1])) return json({ success: false }, 404);
	const { sql } = JSON.parse(init.body);
	appendFileSync(join(state, 'bodies'), init.body + '\\n');
	const error = { code: 7500, message: '${ERROR_MARKER} near: ' + sql };
	// $STATE/postFailAt, if set, limits the failure to the POST with that number, counted from 1.
	const number = read('bodies').trim().split('\\n').length;
	const at = read('postFailAt').trim();
	const fail = at === '' || Number(at) === number ? read('postFail').trim() : '';
	if (fail === '500') return json({ success: false, errors: [error], messages: [], result: null }, 500);
	if (fail === 'successFalse') return json({ success: false, errors: [error], messages: [], result: [{ results: [], success: true, meta: {} }] });
	if (fail === 'network') throw new TypeError('fetch failed: ' + error.message);
	if (fail === 'timeout') throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
	if (fail === 'oneOfSeveralFalse') return json({ success: true, errors: [], messages: [], result: [{ results: [], success: true, meta: {} }, { success: false, error: error.message }, { results: [], success: true, meta: {} }] });
	if (fail === 'statementFalse') return json({ success: true, errors: [], messages: [], result: [{ success: false, error: error.message }] });
	const drop = read('drop');
	const db = new DatabaseSync(join(state, 'db-' + d1[1] + '.sqlite'));
	try {
		db.exec('BEGIN');
		db.exec(sql.split('\\n').filter((line) => drop === '' || !line.includes(drop)).join('\\n'));
		db.exec('COMMIT');
	} catch {
		db.exec('ROLLBACK');
		return json({ success: false, errors: [error], messages: [], result: null }, 400);
	} finally {
		db.close();
	}
	return json({ success: true, errors: [], messages: [], result: [{ results: [], success: true, meta: {} }] });
};
`;

/**
 * Values from inside the fictional backup's rows: the four markers, the fictional amounts, which
 * are long enough that nothing else holds them, and the rows' text, airport codes, dates and ids.
 * The fixture leaves every other column NULL or a 0 or 1 flag. None MAY appear in any spawned
 * command's arguments, any fetch URL or the output; they MAY appear only in a POST's body.
 */
const ROW_VALUES = [
	...Object.values(MARKERS),
	'Fictional',
	'QQQ',
	'ZZZ',
	'2099-0',
	'00000000-0000-4000',
	'86753091',
	'7654321',
	'4815162',
	'3141592',
	'2468013',
	KEY_SHA256
];

/** Values from inside the fictional backup, and the token. None MAY appear in the drill's output. */
const SECRETS = [
	...ROW_VALUES,
	ERROR_MARKER,
	'quoted',
	'2099-',
	'INSERT',
	'VALUES',
	'SELECT',
	TOKEN
];

let testDb: TestDb | undefined;
let content: BackupContent;
/** The repository's migrations plus the fictional one. */
let migrations = '';
/** The file of each migration's split into statements, which the fake cf reads. */
let splits = '';

/** The newest of the repository's migrations, which every real backup is at or below. */
const NEWEST = Math.max(
	...readdirSync(MIGRATIONS_DIR)
		.filter((file) => file.endsWith('.sql'))
		.map((file) => Number.parseInt(file, 10))
);

/** The fictional migration's number, after the newest real one, as the restore checks it. */
const FICTIONAL = NEWEST + 1;

/** The fictional migration's table: a column of each storage class, with no type check. */
const MARKERS_TABLE = 'CREATE TABLE zz_markers (n INTEGER, r REAL, b BLOB, t TEXT)';
const dirs: string[] = [];
/** The directories of the states that tests copy, which outlast a test. */
const kept: string[] = [];

beforeAll(async () => {
	testDb = await startTestDb();
	const db = testDb.db;
	await db.batch([
		db.prepare(
			`INSERT INTO flights (uuid, departure_date, origin, destination, operating_carrier,
				marketing_carrier, currency, cabin, price_cents, pqp, pqf, created_at, updated_at)
			VALUES ('00000000-0000-4000-8000-00000000000b', '2099-01-01', 'QQQ', 'ZZZ', NULL, NULL,
				NULL, 'premium_plus', 86753091, 4815162, 1, '2099-01-01 09:00:00', '2099-01-02 10:00:00')`
		),
		db.prepare(
			`INSERT INTO flights (uuid, departure_date, origin, destination, operating_carrier,
				marketing_carrier, currency, pqp, pqf, created_at, updated_at, ticket_id)
			VALUES ('00000000-0000-4000-8000-00000000000a', '2099-02-03', 'ZZZ', 'QQQ', NULL, NULL,
				NULL, 7654321, 0, '2099-02-03 00:00:00', '2099-02-03 00:00:00',
				'00000000-0000-4000-8000-0000000000d1')`
		),
		db.prepare(
			`INSERT INTO tickets (uuid, airfare_cents, created_at, updated_at)
			VALUES ('00000000-0000-4000-8000-0000000000d1', 2468013, '2099-02-03 00:00:00',
				'2099-02-03 00:00:00')`
		),
		db.prepare(
			`INSERT INTO pqp_activity (uuid, activity_date, description, pqp_tenths, pqf, created_at,
				updated_at, annual_recurring)
			VALUES ('00000000-0000-4000-9000-000000000001', '2099-03-04',
				'Fictional seat purchase, "quoted" and it''s fine', 3141592, 0, '2099-03-04 01:02:03',
				'2099-03-04 01:02:03', 1),
				('00000000-0000-4000-a000-000000000002', '2099-03-05', 'Fictional refund', -3141592, 0,
				'2099-03-05 01:02:03', '2099-03-05 01:02:03', 0)`
		),
		db.prepare(
			`INSERT INTO idempotency_keys (idempotency_key, resource, created_id, body_sha256,
				created_at)
			VALUES ('00000000-0000-4000-b000-0000000000c1', 'pqp-activity',
				'00000000-0000-4000-9000-000000000001', '${KEY_SHA256}', '2099-03-04 01:02:03')`
		)
	]);
	// The fictional migration, as the fake cf will apply it to the scratch database.
	await db.batch([
		db.prepare(MARKERS_TABLE),
		db.prepare(
			`INSERT INTO zz_markers VALUES (${MARKERS.integer}, ${MARKERS.real}, X'${MARKERS.blob}', '${MARKERS.text}')`
		),
		db.prepare(`INSERT INTO schema_version (version) VALUES (${FICTIONAL})`)
	]);
	content = await readBackupContent(db);
	migrations = mkdtempSync(join(tmpdir(), 'restore-drill-migrations-'));
	for (const file of readdirSync(MIGRATIONS_DIR)) {
		copyFileSync(join(MIGRATIONS_DIR, file), join(migrations, file));
	}
	writeFileSync(
		join(migrations, `${String(FICTIONAL).padStart(4, '0')}_fictional_markers.sql`),
		`${MARKERS_TABLE};\nINSERT INTO schema_version (version) VALUES (${FICTIONAL});\n`
	);
	splits = join(mkdtempSync(join(tmpdir(), 'restore-drill-splits-')), 'splits.json');
	writeFileSync(
		splits,
		JSON.stringify(
			Object.fromEntries(
				readdirSync(migrations).map((file) => {
					const text = readFileSync(join(migrations, file), 'utf8');
					return [file, { text, statements: statements(text) }];
				})
			)
		)
	);
});

afterAll(async () => {
	await testDb?.dispose();
	if (migrations) rmSync(migrations, { recursive: true, force: true });
	if (splits) rmSync(join(splits, '..'), { recursive: true, force: true });
	for (const dir of kept.splice(0)) rmSync(dir, { recursive: true, force: true });
});

afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

interface Setup {
	dir: string;
	state: string;
	work: string;
	output: string;
}

/** A fresh fake: the two fakes, an empty bucket and no database. */
function setUp(keep = false): Setup {
	const into = keep ? kept : dirs;
	let dir = mkdtempSync(join(tmpdir(), 'restore-drill-'));
	into.push(dir);
	// The directory's random part MUST NOT spell a row value, or the argument checks would misfire.
	while (ROW_VALUES.some((value) => dir.includes(value))) {
		dir = mkdtempSync(join(tmpdir(), 'restore-drill-'));
		into.push(dir);
	}
	const state = join(dir, 'state');
	mkdirSync(join(state, 'r2'), { recursive: true });
	writeFileSync(join(dir, 'npx'), tripwireNpx);
	chmodSync(join(dir, 'npx'), 0o755);
	writeFileSync(join(dir, 'fake-cf.mjs'), fakeCf);
	writeFileSync(join(dir, 'fake-fetch.mjs'), fakeFetch);
	// The runner calls the drill's `run` with the fake cf, the seam the workflow never uses.
	writeFileSync(
		join(dir, 'runner.mjs'),
		`import { run } from ${JSON.stringify(pathToFileURL(script).href)};\n` +
			`process.exitCode = await run(process.argv.slice(2), { cfCommand: [process.execPath, ${JSON.stringify(join(dir, 'fake-cf.mjs'))}], migrationsDir: ${JSON.stringify(migrations)} });\n`
	);
	writeFileSync(join(state, 'calls'), '');
	writeFileSync(join(dir, 'output'), '');
	return { dir, state, work: join(dir, 'work'), output: join(dir, 'output') };
}

/** The current time to the second, less some hours, as a backup's time. */
function hoursAgo(hours: number): Date {
	return new Date(Math.floor(Date.now() / 1000) * 1000 - hours * 3600_000);
}

/** Puts a backup of `body` (default: the fictional content) in the fake bucket, and returns its name. */
async function putBackup(s: Setup, time: Date, body: BackupContent = content): Promise<string> {
	const key = backupKey(time);
	writeFileSync(join(s.state, 'r2', encodeURIComponent(key)), await serializeBackup(body, time));
	return key;
}

function registry(s: Setup): { uuid: string; name: string }[] {
	const file = join(s.state, 'd1.json');
	return existsSync(file)
		? (JSON.parse(readFileSync(file, 'utf8')) as { uuid: string; name: string }[])
		: [];
}

function calls(s: Setup): string[][] {
	return readFileSync(join(s.state, 'calls'), 'utf8')
		.trim()
		.split('\n')
		.filter(Boolean)
		.map((line) => JSON.parse(line) as string[]);
}

function writes(s: Setup): string[][] {
	return calls(s).filter(([a, b]) => a === 'd1' && /^(create|delete|migrations)$/.test(b));
}

/**
 * Checks that npx never ran, and that no row value and no token is in any argument of any cf call
 * or in any fetch URL so far.
 */
function expectCleanCalls(s: Setup) {
	expect(existsSync(join(s.state, 'npx-called')), 'npx ran').toBe(false);
	const args = calls(s).flat().join(' ');
	const urls = fetches(s)
		.map(({ url }) => url)
		.join(' ');
	for (const value of [...ROW_VALUES, TOKEN]) {
		expect(args, `A cf argument holds ${value}`).not.toContain(value);
		expect(urls, `A fetch URL holds ${value}`).not.toContain(value);
	}
	// The token went only in the Authorization header, as `Bearer <token>`, on every request, and
	// in no other header's name or value.
	for (const { authorization, headers } of fetches(s)) {
		expect(authorization).toBe(`Bearer ${TOKEN}`);
		for (const [name, value] of Object.entries(headers)) {
			if (name.toLowerCase() === 'authorization') continue;
			expect(name, `The header ${name} holds the token`).not.toContain(TOKEN);
			expect(String(value), `The header ${name} holds the token`).not.toContain(TOKEN);
		}
	}
}

/** Every request the fake fetch saw. */
function fetches(s: Setup): {
	method: string;
	url: string;
	authorization: string | null;
	headers: Record<string, unknown>;
}[] {
	const file = join(s.state, 'fetches');
	if (!existsSync(file)) return [];
	return readFileSync(file, 'utf8')
		.trim()
		.split('\n')
		.filter(Boolean)
		.map(
			(line) =>
				JSON.parse(line) as {
					method: string;
					url: string;
					authorization: string | null;
					headers: Record<string, unknown>;
				}
		);
}

/** The POSTs to D1's query API the fake fetch saw. */
function posts(s: Setup) {
	return fetches(s).filter(({ method }) => method === 'POST');
}

/** Runs one command of the drill against the fakes, checks its cf calls, and returns its output. */
function drill(s: Setup, ...args: string[]) {
	const result = spawnSync(
		process.execPath,
		[
			'--import',
			pathToFileURL(join(s.dir, 'fake-fetch.mjs')).href,
			join(s.dir, 'runner.mjs'),
			...args
		],
		{
			cwd: repo,
			encoding: 'utf8',
			env: {
				PATH: `${s.dir}:${process.env.PATH ?? ''}`,
				STATE: s.state,
				SPLITS: splits,
				CLOUDFLARE_ACCOUNT_ID: ACCOUNT,
				CLOUDFLARE_API_TOKEN: TOKEN,
				GITHUB_OUTPUT: s.output
			}
		}
	);
	expectCleanCalls(s);
	return { status: result.status, out: result.stdout + result.stderr };
}

function expectNoLeak(out: string) {
	for (const secret of SECRETS) expect(out, `The output holds ${secret}`).not.toContain(secret);
}

/** The id the create step passed on, or ''. */
function createdId(s: Setup): string {
	return /^id=(.*)$/m.exec(readFileSync(s.output, 'utf8'))?.[1] ?? '';
}

describe('the restore drill', () => {
	useReady();

	it('restores the newest backup, matches its checksum, and deletes the scratch database', async () => {
		const s = setUp();
		await putBackup(s, hoursAgo(30));
		const key = await putBackup(s, hoursAgo(1));
		writeFileSync(join(s.state, 'r2', encodeURIComponent('backups/notes.txt')), 'not a backup');
		// A scratch database left by an earlier run, which create deletes first.
		const leftover = '11111111-1111-4111-8111-111111111111';
		writeFileSync(
			join(s.state, 'd1.json'),
			JSON.stringify([
				{ uuid: leftover, name: SCRATCH_NAME },
				{ uuid: productionId, name: 'mileage-dollar-tracker' }
			])
		);

		const fetched = drill(s, 'fetch', s.work);
		expect(fetched.status, fetched.out).toBe(0);
		expect(fetched.out).toContain(`The newest backup is ${key}.`);
		expect(fetched.out).toMatch(/It is (1 hour and 0 minutes|59 minutes) old\./);
		expect(fetched.out).toContain(`It is at schema version ${FICTIONAL}`);
		expect(fetched.out).toContain('  flights: 2 rows');
		expect(fetched.out).toContain('  pqp_activity: 2 rows');
		expect(fetched.out).toContain('  idempotency_keys: 1 row');
		expect(fetched.out).toContain('  tickets: 1 row');
		expect(fetched.out).toContain('  zz_markers: 1 row');

		const created = drill(s, 'create', s.work);
		expect(created.status, created.out).toBe(0);
		expect(created.out).toContain(
			`Deleted the scratch database ${leftover}, left by an earlier run.`
		);
		const id = createdId(s);
		expect(id).toMatch(/^[0-9a-f-]{36}$/);
		// The create step recorded the id, mode 0600, for restore to check.
		const record = join(s.work, CREATED_ID_FILE);
		expect(readFileSync(record, 'utf8')).toBe(`${id}\n`);
		expect((statSync(record).mode & 0o777).toString(8)).toBe('600');
		expect(registry(s).map((db) => db.uuid)).toEqual([productionId, id]);

		const restored = drill(s, 'restore', s.work, id);
		expect(restored.status, restored.out).toBe(0);
		expect(restored.out).toContain(`Applied migrations 1 to ${FICTIONAL} to the scratch database.`);
		// 2 flights, 1 ticket, 2 activity rows, 1 idempotency key, 1 marker and a schema_version row
		// per migration.
		expect(restored.out).toContain(
			`Loaded ${7 + FICTIONAL} rows in 1 batch of at most 100 statements.`
		);
		expect(restored.out).toContain('  tickets: 1 row');
		expect(restored.out).toContain(
			'The tickets match: 1 ticket restored as backed up, and 1 flight on a ticket.'
		);
		expect(restored.out).toContain(
			"The checksums match: the scratch database dumps to the backup's checksum."
		);
		// Every row value is in the backup and went to D1 in the body of one POST to the scratch
		// database's query API, and nowhere else. The first half shows the leak checks look at
		// values that are there to find.
		const backupText = readFileSync(join(s.work, 'backup.json'), 'utf8');
		const bodies = readFileSync(join(s.state, 'bodies'), 'utf8');
		for (const value of ROW_VALUES) {
			expect(backupText).toContain(value.replaceAll("'", ''));
			expect(bodies).toContain(value);
		}
		expect(posts(s).map(({ url }) => url)).toEqual([
			`https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/d1/database/${id}/query`
		]);
		expect(readdirSync(s.work).sort()).toEqual(['backup.json', CREATED_ID_FILE, 'migrations']);
		// The migrations were applied from a copy of 0001 to the fictional one.
		const apply = calls(s).find(([a, b]) => a === 'd1' && b === 'migrations');
		expect(apply?.[3]).toBe(id);

		const deleted = drill(s, 'delete', id);
		expect(deleted.status, deleted.out).toBe(0);
		expect(registry(s).map((db) => db.uuid)).toEqual([productionId]);
		// No call ever named the production database.
		expect(calls(s).some((args) => args.includes(productionId))).toBe(false);
		for (const { out } of [fetched, created, restored, deleted]) expectNoLeak(out);
		// Measured 2.5 s at 4x load and 6.7 s at about 10x (CPU 0 with 3 and with 9 busy loops), so it
		// has its own limit instead of the default 5 seconds. It runs the drill's four steps, each a process that starts a fake cf of its own, and every one is checked, so its work cannot be lighter.
	}, 20_000);

	it('restores a backup at an older schema version with only the migrations up to it', async () => {
		const s = setUp();
		// A fictional database at version 3: schema_version and flights only, before migration 4.
		await testDb!.reset(3);
		const older = await readBackupContent(testDb!.db);
		await testDb!.reset();
		await putBackup(s, hoursAgo(2), older);
		expect(drill(s, 'fetch', s.work).status).toBe(0);
		expect(drill(s, 'create', s.work).status).toBe(0);
		const restored = drill(s, 'restore', s.work, createdId(s));
		expect(restored.status, restored.out).toBe(0);
		expect(restored.out).toContain('Applied migrations 1 to 3 to the scratch database.');
		expect(restored.out).toContain('The checksums match');
		// A backup before the tickets table has no tickets to check.
		expect(restored.out).not.toContain('The tickets match');
		// Measured 2.3 s at 4x load and 6.5 s at about 10x (CPU 0 with 3 and with 9 busy loops), so it
		// has its own limit instead of the default 5 seconds. It runs the drill's fetch, create and restore for a backup of its own, which no other test shares.
	}, 20_000);

	it('fails with a plain message, writing nothing, when the bucket holds no backup', () => {
		const s = setUp();
		writeFileSync(join(s.state, 'r2', encodeURIComponent('backups/notes.txt')), 'not a backup');
		const { status, out } = drill(s, 'fetch', s.work);
		expect(status).toBe(1);
		expect(out).toContain(
			'holds no backup, so there is nothing to restore. The drill wrote nothing.'
		);
		expect(existsSync(s.work)).toBe(false);
		expect(writes(s)).toEqual([]);
	});

	it('fails, printing only its age, when the newest backup is more than 2 days old', async () => {
		const s = setUp();
		const key = await putBackup(s, hoursAgo(49));
		const { status, out } = drill(s, 'fetch', s.work);
		expect(status).toBe(1);
		expect(out).toContain(`The newest backup is ${key}.`);
		expect(out).toContain('It is 2 days, 1 hour and 0 minutes old.');
		expect(out).toContain('more than 2 days old, so the daily backup has stopped');
		expect(existsSync(s.work)).toBe(false);
	});

	it('fails a backup whose schema version is above the newest migration', async () => {
		const s = setUp();
		const later: BackupContent = {
			...content,
			schemaVersion: 99,
			tables: content.tables.map((table) =>
				table.name === 'schema_version'
					? { ...table, rows: [...table.rows, [99, '2099-01-01 00:00:00']] }
					: table
			)
		};
		await putBackup(s, hoursAgo(1), later);
		const { status, out } = drill(s, 'fetch', s.work);
		expect(status).toBe(1);
		expect(out).toContain(
			`The backup is at schema version 99, and the migrations here run from 1 to ${FICTIONAL}`
		);
		expect(writes(s)).toEqual([]);
	});

	it('fails a backup whose tables are not the migrated ones, naming the table', async () => {
		const s = setUp();
		const extra: BackupContent = {
			...content,
			tables: [
				...content.tables,
				{ name: 'zz_later', sql: 'CREATE TABLE zz_later (n INTEGER)', columns: ['n'], rows: [[1]] }
			]
		};
		await putBackup(s, hoursAgo(1), extra);
		expect(drill(s, 'fetch', s.work).status).toBe(0);
		expect(drill(s, 'create', s.work).status).toBe(0);
		const { status, out } = drill(s, 'restore', s.work, createdId(s));
		expect(status).toBe(1);
		expect(out).toContain('Tables that differ: zz_later.');
		// Nothing of the backup was loaded.
		expect(posts(s)).toEqual([]);
		// Measured 1.5 s at 4x load and 4.0 s at about 10x (CPU 0 with 3 and with 9 busy loops), so it
		// has its own limit instead of the default 5 seconds. It builds a backup of its own, so it runs fetch, create and restore itself.
	}, 20_000);

	it('fails a backup at the tickets table’s schema version that holds no tickets table', async () => {
		const s = setUp();
		const without: BackupContent = {
			...content,
			tables: content.tables.filter((table) => table.name !== 'tickets')
		};
		await putBackup(s, hoursAgo(1), without);
		const { status, out } = drill(s, 'fetch', s.work);
		expect(status).toBe(1);
		expect(out).toContain(
			`schema version ${FICTIONAL}, which has a tickets table, but it holds none.`
		);
		expectNoLeak(out);
		expect(writes(s)).toEqual([]);
	});

	it('names the tickets, and not only a checksum, when a ticket does not restore', () => {
		const s = readyToRestore();
		// The line of the INSERT of the one ticket, which holds its airfare.
		writeFileSync(join(s.state, 'drop'), '2468013');
		const { status, out } = drill(s, 'restore', s.work, createdId(s));
		expect(status).toBe(1);
		expect(out).toContain("The restored tickets table does not hold the backup's rows.");
		expect(out).toContain('  tickets: 0 rows');
		expect(out).not.toContain('The checksums');
		expectNoLeak(out);
	}, 20_000);

	it('names only the tables whose checksums differ when a row does not restore', () => {
		const s = readyToRestore();
		writeFileSync(join(s.state, 'drop'), 'Fictional refund');
		const { status, out } = drill(s, 'restore', s.work, createdId(s));
		expect(status).toBe(1);
		expect(out).toContain(
			'The checksums do not match. Tables whose checksums differ: pqp_activity.'
		);
		expect(out).toContain('  pqp_activity: 1 row');
		expectNoLeak(out);
		// Measured 1.1 s at 4x load and 3.0 s at about 10x (CPU 0 with 3 and with 9 busy loops), so it
		// has its own limit instead of the default 5 seconds. Its restore loads and dumps every table, so its work cannot be lighter.
	}, 20_000);

	// Each failure, and the command it fails: a load, any query, the migrations and the list.
	it.each([
		['--batch', 'restore'],
		['migrations apply', 'restore'],
		['r2 objects list', 'fetch']
	])(
		'prints no value from the backup when a cf call fails and echoes it: %s',
		(failure, command) => {
			const s = readyToRestore();
			writeFileSync(join(s.state, 'fail'), `${failure}\n`);
			const { status, out } =
				command === 'fetch'
					? drill(s, 'fetch', join(s.dir, 'again'))
					: drill(s, 'restore', s.work, createdId(s));
			expect(status, failure).toBe(1);
			expect(out, failure).toContain('failed (HTTP 500 Internal Server Error).');
			expect(out, failure).not.toContain('Fictional API error');
			expectNoLeak(out);
		}
	);

	it('prints no value from the backup when the download fails and echoes it', async () => {
		const s = setUp();
		await putBackup(s, hoursAgo(1));
		writeFileSync(join(s.state, 'fail'), 'r2 get\n');
		const { status, out } = drill(s, 'fetch', s.work);
		expect(status).toBe(1);
		expect(out).toContain('Downloading the backup failed with HTTP 500.');
		expectNoLeak(out);
	});

	it('refuses a downloaded backup that fails its checks, without quoting it', async () => {
		const s = setUp();
		const key = await putBackup(s, hoursAgo(1));
		const file = join(s.state, 'r2', encodeURIComponent(key));
		writeFileSync(
			file,
			readFileSync(file, 'utf8').replace('Fictional refund', 'Fictional refunds')
		);
		const { status, out } = drill(s, 'fetch', s.work);
		expect(status).toBe(1);
		expect(out).toContain("The backup failed parseBackup's checks");
		expectNoLeak(out);
	});
});

/** The state after a fresh backup of the fictional content is fetched and a scratch database created. */
let ready: Setup;
let readyBuilt: Promise<Setup> | undefined;

/**
 * Registers, in the describe block that calls it, the build of the state that its tests copy. The
 * state is built once for the file, by the first block that needs it, so that a failure of the
 * build fails only the blocks that start from it, and says which step failed.
 */
function useReady() {
	beforeAll(async () => {
		ready = await (readyBuilt ??= buildReady(content));
	});
}

/** Fetches `body`'s fresh backup and creates the scratch database, once, for tests to copy. */
async function buildReady(body: BackupContent): Promise<Setup> {
	const s = setUp(true);
	await putBackup(s, hoursAgo(1), body);
	const fetched = drill(s, 'fetch', s.work);
	expect(fetched.status, `The setup's fetch step failed: ${fetched.out}`).toBe(0);
	const created = drill(s, 'create', s.work);
	expect(created.status, `The setup's create step failed: ${created.out}`).toBe(0);
	return s;
}

/**
 * A fake in the state `buildReady` left, ready for `restore`: the same bucket, registry, record
 * and logs of calls, in a fresh directory of its own. Each test spawns only what it tests.
 */
function readyToRestore(from: Setup = ready): Setup {
	const s = setUp();
	cpSync(from.state, s.state, { recursive: true });
	cpSync(from.work, s.work, { recursive: true });
	copyFileSync(from.output, s.output);
	return s;
}

describe("the load's POSTs to D1's query API", () => {
	useReady();

	it('fails on a non-2xx answer, printing only the batch and the status', () => {
		const s = readyToRestore();
		writeFileSync(join(s.state, 'postFail'), '500');
		const { status, out } = drill(s, 'restore', s.work, createdId(s));
		expect(status).toBe(1);
		expect(out).toContain(
			'Error: Loading batch 1 of 1 into the scratch database failed with HTTP 500 Internal Server Error.'
		);
		expect(out).not.toContain('Loaded ');
		expect(posts(s)).toHaveLength(1);
		expectNoLeak(out);
	});

	it('fails on a 200 whose JSON says success false, without its error message', () => {
		const s = readyToRestore();
		writeFileSync(join(s.state, 'postFail'), 'successFalse');
		const { status, out } = drill(s, 'restore', s.work, createdId(s));
		expect(status).toBe(1);
		expect(out).toContain(
			'Error: Loading batch 1 of 1 into the scratch database gave an unsuccessful answer (HTTP 200).'
		);
		expectNoLeak(out);
	});

	it('fails on a 200 in which one statement says success false', () => {
		const s = readyToRestore();
		writeFileSync(join(s.state, 'postFail'), 'statementFalse');
		const { status, out } = drill(s, 'restore', s.work, createdId(s));
		expect(status).toBe(1);
		expect(out).toContain(
			'Error: Loading batch 1 of 1 into the scratch database gave an unsuccessful answer'
		);
		expectNoLeak(out);
	});

	it('fails on a 200 in which one of several statements says success false', () => {
		const s = readyToRestore();
		writeFileSync(join(s.state, 'postFail'), 'oneOfSeveralFalse');
		const { status, out } = drill(s, 'restore', s.work, createdId(s));
		expect(status).toBe(1);
		expect(out).toContain(
			'Error: Loading batch 1 of 1 into the scratch database gave an unsuccessful answer'
		);
		expect(out).not.toContain('Loaded ');
		expectNoLeak(out);
	});

	it('fails with the batch number when a POST times out', () => {
		const s = readyToRestore();
		writeFileSync(join(s.state, 'postFail'), 'timeout');
		const { status, out } = drill(s, 'restore', s.work, createdId(s));
		expect(status).toBe(1);
		expect(out).toContain(
			'Error: Loading batch 1 of 1 into the scratch database timed out after 25 seconds.'
		);
		expectNoLeak(out);
	});

	it('fails without the error when a POST gets no answer', () => {
		const s = readyToRestore();
		writeFileSync(join(s.state, 'postFail'), 'network');
		const { status, out } = drill(s, 'restore', s.work, createdId(s));
		expect(status).toBe(1);
		expect(out).toContain(
			'Error: Loading batch 1 of 1 into the scratch database failed before an answer came.'
		);
		expectNoLeak(out);
	});

	it('sends nothing when, right before the first POST, the target is no longer the scratch database', () => {
		const s = readyToRestore();
		writeFileSync(join(s.state, 'renameOnApply'), '');
		const { status, out } = drill(s, 'restore', s.work, createdId(s));
		expect(status).toBe(1);
		expect(out).toContain(`is not named ${SCRATCH_NAME}. The drill changes nothing.`);
		expect(posts(s)).toEqual([]);
	});

	it('sends nothing to the production id, or to an id the create step did not return', async () => {
		const production = { name: 'mileage-dollar-tracker', id: productionId };
		const spy = vi.spyOn(globalThis, 'fetch');
		try {
			await expect(
				loadBatches(productionId, productionId, ['SELECT 1;\n'], production)
			).rejects.toThrow('is the production database');
			await expect(
				loadBatches(
					'55555555-5555-4555-8555-555555555555',
					'66666666-6666-4666-8666-666666666666',
					['SELECT 1;\n'],
					production
				)
			).rejects.toThrow('is not the database the create step returned');
			expect(spy).not.toHaveBeenCalled();
		} finally {
			spy.mockRestore();
		}
	});
});

describe("the create step's record of the scratch database's id", () => {
	useReady();

	it('restores nothing when the id given to restore is not the recorded one', () => {
		const s = readyToRestore();
		const other = '77777777-7777-4777-8777-777777777777';
		writeFileSync(join(s.work, CREATED_ID_FILE), `${other}\n`);
		const { status, out } = drill(s, 'restore', s.work, createdId(s));
		expect(status).toBe(1);
		expect(out).toContain(
			`Error: The id given to restore is not the id the create step recorded in ${CREATED_ID_FILE}. The drill writes nothing.`
		);
		expect(calls(s).some(([a, b]) => a === 'd1' && b === 'migrations')).toBe(false);
		expect(posts(s)).toEqual([]);
	});

	it.each([
		['missing', null],
		['empty', ''],
		['not an id', 'Fictional\n'],
		['an id with no newline', '88888888-8888-4888-8888-888888888888'],
		['two ids', '88888888-8888-4888-8888-888888888888\n88888888-8888-4888-8888-888888888888\n'],
		['a directory', 'dir']
	])('restores nothing when the record is %s', (_, text) => {
		const s = readyToRestore();
		const record = join(s.work, CREATED_ID_FILE);
		rmSync(record);
		if (text === 'dir') mkdirSync(record);
		else if (text !== null) writeFileSync(record, text);
		const { status, out } = drill(s, 'restore', s.work, createdId(s));
		expect(status).toBe(1);
		expect(out).toContain(
			`Error: The create step's record of the scratch database's id, ${CREATED_ID_FILE}, is missing, unreadable or not an id. The drill writes nothing.`
		);
		expect(calls(s).some(([a, b]) => a === 'd1' && b === 'migrations')).toBe(false);
		expect(posts(s)).toEqual([]);
	});

	it('creates nothing when the fetch step made no directory', () => {
		const s = setUp();
		const { status, out } = drill(s, 'create', s.work);
		expect(status).toBe(1);
		expect(out).toContain(
			"Error: The drill's directory does not exist, so the fetch step did not finish. The drill creates nothing."
		);
		expect(calls(s)).toEqual([]);
	});
});

describe('a backup that takes more than one batch', () => {
	/** The fictional backup of 150 activity rows and nothing else, so over 100 statements. */
	let large: BackupContent;
	/** The state after `fetch` and `create` for the large backup. */
	let largeReady: Setup;

	beforeAll(async () => {
		await testDb!.reset();
		const db = testDb!.db;
		await db.batch(
			Array.from({ length: 150 }, (_, n) =>
				db.prepare(
					`INSERT INTO pqp_activity (uuid, activity_date, description, pqp_tenths, pqf,
						created_at, updated_at)
					VALUES ('00000000-0000-4000-b000-${String(n).padStart(12, '0')}', '2099-04-01',
						'Fictional batch row ${n}', ${7654321 + n}, 0, '2099-04-01 00:00:00',
						'2099-04-01 00:00:00')`
				)
			)
		);
		large = await readBackupContent(db);
		await testDb!.reset();
		largeReady = await buildReady(large);
	});

	it('sends every batch, in order, with every row, and the checksums match', () => {
		const batches = chunkStatements(restoreStatements(large));
		expect(batches.length).toBeGreaterThanOrEqual(2);
		const sizes = batches.map((batch) => batch.split(';\n').length - 1);
		expect(sizes.slice(0, -1).every((size) => size === MAX_BATCH_STATEMENTS)).toBe(true);
		expect(sizes.at(-1)).toBeLessThan(MAX_BATCH_STATEMENTS);
		const rows = large.tables.reduce((sum, table) => sum + table.rows.length, 0);

		const s = readyToRestore(largeReady);
		const id = createdId(s);
		const { status, out } = drill(s, 'restore', s.work, id);
		expect(status, out).toBe(0);
		expect(out).toContain(
			`Loaded ${rows} rows in ${batches.length} batches of at most ${MAX_BATCH_STATEMENTS} statements.`
		);
		expect(out).toContain('  pqp_activity: 150 rows');
		expect(out).toContain('The checksums match');
		// One POST per batch, to the scratch database, each body exactly its batch, in order.
		expect(posts(s)).toHaveLength(batches.length);
		for (const { url } of posts(s)) {
			expect(url).toBe(
				`https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/d1/database/${id}/query`
			);
		}
		const sent = readFileSync(join(s.state, 'bodies'), 'utf8')
			.trim()
			.split('\n')
			.map((line) => (JSON.parse(line) as { sql: string }).sql);
		expect(sent).toEqual(batches);
		for (let n = 0; n < 150; n++) expect(sent.join('')).toContain(`'Fictional batch row ${n}'`);
		expectNoLeak(out);
		// Measured 1.2 s at 4x load and 3.0 s at about 10x (CPU 0 with 3 and with 9 busy loops), so it
		// has its own limit instead of the default 5 seconds. Its restore loads 150 rows in several batches and dumps them again, which is the case it checks.
	}, 20_000);

	it('fails, naming the batch, when a later batch fails', () => {
		const count = chunkStatements(restoreStatements(large)).length;
		const s = readyToRestore(largeReady);
		writeFileSync(join(s.state, 'postFail'), '500');
		writeFileSync(join(s.state, 'postFailAt'), '2');
		const { status, out } = drill(s, 'restore', s.work, createdId(s));
		expect(status).toBe(1);
		expect(out).toContain(
			`Error: Loading batch 2 of ${count} into the scratch database failed with HTTP 500 Internal Server Error.`
		);
		expect(out).not.toContain('Loaded ');
		expect(out).not.toContain('Fictional batch row');
		// The drill stopped at the failed batch.
		expect(posts(s)).toHaveLength(2);
		expectNoLeak(out);
	});
});

describe("the drill's unexpected errors and its cf", () => {
	useReady();

	it('prints only the class of an error that is not its own, never its message', () => {
		const s = readyToRestore();
		const marker = 'Fictional-marker-Q7Z';
		writeFileSync(join(s.state, 'badType'), marker);
		const { status, out } = drill(s, 'restore', s.work, createdId(s));
		expect(status).toBe(1);
		expect(out).toContain('Error: the drill stopped on an unexpected Error.');
		expect(out).not.toContain(marker);
		expectNoLeak(out);
	});

	it('runs cf with node from node_modules, never through npx', () => {
		expect(CF_COMMAND).toEqual([process.execPath, join(repo, 'node_modules', 'cf', 'bin', 'cf')]);
		expect(existsSync(CF_COMMAND[1])).toBe(true);

		// The limit below is 30 seconds because the real cf starts here, which costs CPU that a slow
		// runner stretches: 1.1 s at 4x load and 2.4 s at about 10x (CPU 0 with 3 and with 9 busy
		// loops), and its work cannot be lighter, since starting the real cf is what it checks.
		// The real entry point, with no seam: with no token and an isolated home, the real cf fails
		// before it reaches any network, and the tripwire npx on PATH is never run.
		const s = setUp();
		const home = join(s.dir, 'home');
		mkdirSync(home);
		const result = spawnSync(process.execPath, [script, 'fetch', s.work], {
			cwd: repo,
			encoding: 'utf8',
			env: {
				PATH: `${s.dir}:${process.env.PATH ?? ''}`,
				STATE: s.state,
				HOME: home,
				XDG_CONFIG_HOME: join(home, 'config'),
				XDG_CACHE_HOME: join(home, 'cache'),
				CI: 'true',
				CLOUDFLARE_ACCOUNT_ID: ACCOUNT,
				CLOUDFLARE_API_BASE_URL: 'http://127.0.0.1:9/client/v4'
			}
		});
		expect(result.status).toBe(1);
		expect(result.stdout + result.stderr).toContain('Error: Listing the backups failed');
		expect(existsSync(join(s.state, 'npx-called'))).toBe(false);
	}, 30_000);
});

describe("the drill's guards on the scratch database", () => {
	it('refuses, passing no id on, when create returns the production id', () => {
		const s = setUp();
		mkdirSync(s.work);
		writeFileSync(join(s.state, 'createId'), productionId);
		const { status, out } = drill(s, 'create', s.work);
		expect(status).toBe(1);
		expect(out).toContain('is the production database');
		expect(createdId(s)).toBe('');
		expect(existsSync(join(s.work, CREATED_ID_FILE))).toBe(false);
		expect(calls(s).some(([, b]) => b === 'delete')).toBe(false);
	});

	it('refuses to delete a leftover with the production id, or more than one leftover', () => {
		const prod = setUp();
		mkdirSync(prod.work);
		writeFileSync(
			join(prod.state, 'd1.json'),
			JSON.stringify([{ uuid: productionId, name: SCRATCH_NAME }])
		);
		const refused = drill(prod, 'create', prod.work);
		expect(refused.status).toBe(1);
		expect(refused.out).toContain('is the production database');
		expect(writes(prod)).toEqual([]);

		const two = setUp();
		mkdirSync(two.work);
		writeFileSync(
			join(two.state, 'd1.json'),
			JSON.stringify([
				{ uuid: '11111111-1111-4111-8111-111111111111', name: SCRATCH_NAME },
				{ uuid: '22222222-2222-4222-8222-222222222222', name: SCRATCH_NAME }
			])
		);
		const both = drill(two, 'create', two.work);
		expect(both.status).toBe(1);
		expect(both.out).toContain(`2 databases are named ${SCRATCH_NAME}, so the drill deletes none`);
		expect(writes(two)).toEqual([]);
	});

	it('deletes nothing when the create step gave no id', () => {
		const s = setUp();
		const { status, out } = drill(s, 'delete', '');
		expect(status).toBe(1);
		expect(out).toContain(
			'The create step did not run or gave no id, so the drill deletes nothing.'
		);
		expect(calls(s)).toEqual([]);
	});

	it('deletes nothing when given the production id, even under the scratch name', () => {
		const s = setUp();
		writeFileSync(
			join(s.state, 'd1.json'),
			JSON.stringify([{ uuid: productionId, name: SCRATCH_NAME }])
		);
		const { status, out } = drill(s, 'delete', productionId);
		expect(status).toBe(1);
		expect(out).toContain('is the production database');
		expect(calls(s)).toEqual([]);
		expect(registry(s)).toHaveLength(1);
	});

	it('deletes nothing when the id is not the scratch database', () => {
		const s = setUp();
		const other = '33333333-3333-4333-8333-333333333333';
		writeFileSync(join(s.state, 'd1.json'), JSON.stringify([{ uuid: other, name: 'other' }]));
		const { status, out } = drill(s, 'delete', other);
		expect(status).toBe(1);
		expect(out).toContain(`is not named ${SCRATCH_NAME}`);
		expect(writes(s)).toEqual([]);
	});

	it('restores nothing into the production database', async () => {
		const s = setUp();
		await putBackup(s, hoursAgo(1));
		expect(drill(s, 'fetch', s.work).status).toBe(0);
		writeFileSync(
			join(s.state, 'd1.json'),
			JSON.stringify([{ uuid: productionId, name: SCRATCH_NAME }])
		);
		// Even with the production id in the create step's record, so that the record agrees.
		writeFileSync(join(s.work, CREATED_ID_FILE), `${productionId}\n`);
		const { status, out } = drill(s, 'restore', s.work, productionId);
		expect(status).toBe(1);
		expect(out).toContain('is the production database');
		expect(writes(s)).toEqual([]);
	});

	it('fails when the scratch database is still listed after its delete', () => {
		const s = setUp();
		const id = '44444444-4444-4444-8444-444444444444';
		writeFileSync(join(s.state, 'd1.json'), JSON.stringify([{ uuid: id, name: SCRATCH_NAME }]));
		writeFileSync(join(s.state, 'stickyDelete'), '');
		const { status, out } = drill(s, 'delete', id);
		expect(status).toBe(1);
		expect(out).toContain(`The scratch database ${id} is still listed after its delete.`);
		// The drill checks three times, 2 seconds apart, so this test waits 4 seconds in real time
		// that a slow runner does not stretch: 4.7 s at 4x load and 5.7 s at about 10x (CPU 0 with 3
		// and with 9 busy loops). The wait is the drill's own, so its work cannot be lighter.
	}, 20_000);

	it('refuses any target when the production name is the scratch name', () => {
		expect(() =>
			checkScratchTarget(
				{ id: '55555555-5555-4555-8555-555555555555', name: SCRATCH_NAME },
				{ name: SCRATCH_NAME, id: productionId }
			)
		).toThrow('The scratch database name is the production database name.');
		expect(() =>
			checkScratchTarget(
				{ id: productionId, name: SCRATCH_NAME },
				{ name: 'prod', id: productionId }
			)
		).toThrow('is the production database');
		expect(() =>
			checkScratchTarget({ id: 'not-an-id' }, { name: 'prod', id: productionId }, false)
		).toThrow('missing or malformed');
	});
});

describe("the drill's helpers", () => {
	it('takes its 5 minutes into the future from backup-format.ts, which the status read shares', () => {
		expect(MAX_FUTURE_MS).toBe(FORMAT_MAX_FUTURE_MS);
		expect(MAX_FUTURE_MS).toBe(5 * 60 * 1000);
	});

	it('chunks statements by count and by size, in order', () => {
		const small = Array.from({ length: 250 }, (_, i) => `SELECT ${i}`);
		const byCount = chunkStatements(small);
		expect(byCount.map((file) => file.split(';\n').length - 1)).toEqual([
			MAX_BATCH_STATEMENTS,
			MAX_BATCH_STATEMENTS,
			50
		]);
		expect(byCount.join('')).toBe(small.map((sql) => `${sql};\n`).join(''));

		const big = Array.from({ length: 10 }, (_, i) => `SELECT '${String(i).repeat(20_000)}'`);
		const bySize = chunkStatements(big);
		expect(bySize.length).toBeGreaterThan(1);
		for (const file of bySize) {
			expect(Buffer.byteLength(file)).toBeLessThanOrEqual(MAX_BATCH_BYTES);
		}
		expect(bySize.join('')).toBe(big.map((sql) => `${sql};\n`).join(''));

		expect(() => chunkStatements([`SELECT '${'x'.repeat(MAX_BATCH_BYTES)}'`])).toThrow(
			/too large to load in one call\.$/
		);
	});

	it('words an age', () => {
		expect(formatAge(59_000)).toBe('0 minutes');
		expect(formatAge(61 * 60_000)).toBe('1 hour and 1 minute');
		expect(formatAge((49 * 60 + 2) * 60_000)).toBe('2 days, 1 hour and 2 minutes');
		expect(formatAge(24 * 3600_000)).toBe('1 day, 0 hours and 0 minutes');
	});

	it('takes only a standard HTTP status from cf’s stderr', () => {
		expect(statusOf('┌ APIError\n│ [error] Something\n│ 403 Forbidden\n└')).toBe(
			' (HTTP 403 Forbidden)'
		);
		expect(statusOf('│ 500 Fictional seat purchase')).toBe('');
		expect(statusOf('INSERT INTO flights VALUES (404)')).toBe('');
	});

	it('picks the migrations up to a version, and refuses one above the newest', () => {
		expect(migrationsThrough(3)).toEqual([
			'0001_schema_version.sql',
			'0002_flights.sql',
			'0003_flight_number.sql'
		]);
		expect(() => migrationsThrough(0)).toThrow('cannot restore it');
		expect(() => migrationsThrough(99)).toThrow('cannot restore it');
	});
});
