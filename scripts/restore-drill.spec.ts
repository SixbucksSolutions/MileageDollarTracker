// Runs scripts/restore-drill.js end to end against a fake `npx --no cf` and a fake `fetch`, with a
// fictional backup that the merged backup.ts made from Miniflare's D1. The fake keeps each D1
// database in a real SQLite file (node:sqlite), and R2's objects in files, so the drill migrates,
// loads and dumps real tables. Every value is fictional.
import { spawnSync } from 'node:child_process';
import {
	chmodSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import config from '../cloudflare.config.ts';
import { backupKey, serializeBackup, type BackupContent } from '../src/lib/server/backup-format.ts';
import { readBackupContent } from '../src/lib/server/backup.ts';
import { startTestDb, type TestDb } from '../src/lib/server/test-support/miniflare-d1.ts';
import {
	CF_COMMAND,
	MAX_BATCH_BYTES,
	MAX_BATCH_STATEMENTS,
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
// arguments and the content of any --dir's files on stdout and stderr, as a real D1 error can quote
// the SQL it ran. Any command it does not know fails.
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
		const dir = flag('--dir');
		const quoted = dir ? readdirSync(dir).map((f) => readFileSync(join(dir, f), 'utf8')).join('') : '';
		console.log('Fictional API error for: ' + line + quoted);
		console.error('Fictional API error for: ' + line + quoted);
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
	const { statements } = await import(${JSON.stringify(splitterUrl)});
	const dir = flag('--dir');
	db.exec('CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TEXT)');
	const done = new Set(db.prepare('SELECT name FROM d1_migrations').all().map((row) => row.name));
	const drop = read('drop', '');
	const applied = [];
	for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
		if (done.has(file)) continue;
		const text = readFileSync(join(dir, file), 'utf8');
		if (file.startsWith('load-')) {
			appendFileSync(join(state, 'modes'), (statSync(dir).mode & 0o777).toString(8) + ' ' + (statSync(join(dir, file)).mode & 0o777).toString(8) + '\\n');
			// The drill's load files: one statement per line. $STATE/drop names a value whose
			// statement is silently skipped, so that a row does not restore.
			db.exec(text.split('\\n').filter((l) => drop === '' || !l.includes(drop)).join('\\n'));
		} else {
			// Migrations are split as Miniflare's test database splits them, so that a table's SQL in
			// sqlite_master matches the backup's.
			for (const sql of statements(text)) db.prepare(sql).run();
		}
		db.prepare('INSERT INTO d1_migrations (name) VALUES (?)').run(file);
		applied.push({ name: file, status: '✅' });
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

// The fake fetch, loaded with --import. It answers only the R2 objects API's GET with the key's
// slash kept and the fictional token, from the files the fake cf lists. If $STATE/fail has a line
// "r2 get", it answers 500 with a body that quotes the object, as an error could.
const fakeFetch = `import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
const state = process.env.STATE;
globalThis.fetch = async (url, init) => {
	const match = /^https:\\/\\/api\\.cloudflare\\.com\\/client\\/v4\\/accounts\\/${ACCOUNT}\\/r2\\/buckets\\/mileage-dollar-tracker-backups\\/objects\\/(backups\\/[^%]+)$/.exec(String(url));
	if (!match || init?.headers?.Authorization !== 'Bearer ${TOKEN}') return new Response('{}', { status: 400 });
	const file = join(state, 'r2', encodeURIComponent(match[1]));
	if (!existsSync(file)) return new Response('{}', { status: 404 });
	const body = readFileSync(file, 'utf8');
	const failing = existsSync(join(state, 'fail')) && readFileSync(join(state, 'fail'), 'utf8').split('\\n').includes('r2 get');
	return failing ? new Response('Fictional error quoting ' + body, { status: 500 }) : new Response(body);
};
`;

/**
 * Values from inside the fictional backup's rows, as SQL would quote them. None MAY appear in any
 * spawned command's arguments. The airport codes are quoted, because the dump's SELECTs say ORDER.
 */
const ROW_VALUES = [
	'Fictional',
	'quoted',
	"'SFO'",
	"'ORD'",
	"'NRT'",
	'2099-0',
	'00000000-0000-4000',
	'23456'
];

/** Values from inside the fictional backup, and the token. None MAY appear in the drill's output. */
const SECRETS = [
	'Fictional',
	'quoted',
	'SFO',
	'ORD',
	'NRT',
	'2099-',
	'00000000-0000-4000',
	'23456',
	'2345',
	'INSERT',
	'VALUES',
	'SELECT',
	TOKEN
];

let testDb: TestDb | undefined;
let content: BackupContent;
const dirs: string[] = [];

beforeAll(async () => {
	testDb = await startTestDb();
	const db = testDb.db;
	await db.batch([
		db.prepare(
			`INSERT INTO flights (uuid, departure_date, origin, destination, flight_number, cabin,
				fare_class, price_cents, pqp, pqf, created_at, updated_at)
			VALUES ('00000000-0000-4000-8000-00000000000b', '2099-01-01', 'SFO', 'ORD', 1234,
				'economy', 'K', 23456, 2345, 1, '2099-01-01 09:00:00', '2099-01-02 10:00:00')`
		),
		db.prepare(
			`INSERT INTO flights (uuid, departure_date, origin, destination, operating_carrier,
				marketing_carrier, currency, pqp, pqf, created_at, updated_at)
			VALUES ('00000000-0000-4000-8000-00000000000a', '2099-02-03', 'SFO', 'NRT', NULL, NULL,
				NULL, 0, 0, '2099-02-03 00:00:00', '2099-02-03 00:00:00')`
		),
		db.prepare(
			`INSERT INTO pqp_activity (uuid, activity_date, description, pqp_tenths, pqf, created_at,
				updated_at)
			VALUES ('00000000-0000-4000-9000-000000000001', '2099-03-04',
				'Fictional seat purchase, "quoted" and it''s fine', 125, 0, '2099-03-04 01:02:03',
				'2099-03-04 01:02:03'),
				('00000000-0000-4000-a000-000000000002', '2099-03-05', 'Fictional refund', -125, 0,
				'2099-03-05 01:02:03', '2099-03-05 01:02:03')`
		)
	]);
	content = await readBackupContent(db);
});

afterAll(async () => {
	await testDb?.dispose();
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
function setUp(): Setup {
	const dir = mkdtempSync(join(tmpdir(), 'restore-drill-'));
	dirs.push(dir);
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
			`process.exitCode = await run(process.argv.slice(2), { cfCommand: [process.execPath, ${JSON.stringify(join(dir, 'fake-cf.mjs'))}] });\n`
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
 * Checks that no row value is in any argument of any cf call so far, and that npx never ran. The
 * test's own temporary paths are skipped, because their random part could spell a short value.
 */
function expectCleanCalls(s: Setup) {
	expect(existsSync(join(s.state, 'npx-called')), 'npx ran').toBe(false);
	const args = calls(s)
		.flat()
		.filter((arg) => !arg.startsWith(s.dir));
	for (const value of ROW_VALUES) {
		expect(args.join(' '), `A cf argument holds ${value}`).not.toContain(value);
	}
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
		expect(fetched.out).toContain('It is at schema version 6');
		expect(fetched.out).toContain('  flights: 2 rows');
		expect(fetched.out).toContain('  pqp_activity: 2 rows');

		const created = drill(s, 'create');
		expect(created.status, created.out).toBe(0);
		expect(created.out).toContain(
			`Deleted the scratch database ${leftover}, left by an earlier run.`
		);
		const id = createdId(s);
		expect(id).toMatch(/^[0-9a-f-]{36}$/);
		expect(registry(s).map((db) => db.uuid)).toEqual([productionId, id]);

		const restored = drill(s, 'restore', s.work, id);
		expect(restored.status, restored.out).toBe(0);
		expect(restored.out).toContain('Applied migrations 1 to 6 to the scratch database.');
		expect(restored.out).toContain('Loaded 10 rows from 1 file of at most 100 statements.');
		expect(restored.out).toContain(
			"The checksums match: the scratch database dumps to the backup's checksum."
		);
		// The rows went to cf only in a load file, mode 0600 in a 0700 directory, removed after.
		expect(readFileSync(join(s.state, 'modes'), 'utf8')).toBe('700 600\n');
		expect(existsSync(join(s.work, 'load'))).toBe(false);
		// The migrations were applied from a copy holding only 0001 to 0006.
		const apply = calls(s).find(([a, b]) => a === 'd1' && b === 'migrations');
		expect(apply?.[3]).toBe(id);

		const deleted = drill(s, 'delete', id);
		expect(deleted.status, deleted.out).toBe(0);
		expect(registry(s).map((db) => db.uuid)).toEqual([productionId]);
		// No call ever named the production database.
		expect(calls(s).some((args) => args.includes(productionId))).toBe(false);
		for (const { out } of [fetched, created, restored, deleted]) expectNoLeak(out);
	});

	it('restores a backup at an older schema version with only the migrations up to it', async () => {
		const s = setUp();
		// A fictional database at version 3: schema_version and flights only, before migration 4.
		await testDb!.reset(3);
		const older = await readBackupContent(testDb!.db);
		await testDb!.reset();
		await putBackup(s, hoursAgo(2), older);
		expect(drill(s, 'fetch', s.work).status).toBe(0);
		expect(drill(s, 'create').status).toBe(0);
		const restored = drill(s, 'restore', s.work, createdId(s));
		expect(restored.status, restored.out).toBe(0);
		expect(restored.out).toContain('Applied migrations 1 to 3 to the scratch database.');
		expect(restored.out).toContain('The checksums match');
	});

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
			'The backup is at schema version 99, and the migrations here run from 1 to 6'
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
		expect(drill(s, 'create').status).toBe(0);
		const { status, out } = drill(s, 'restore', s.work, createdId(s));
		expect(status).toBe(1);
		expect(out).toContain('Tables that differ: zz_later.');
		// Nothing of the backup was loaded.
		expect(calls(s).some((args) => args.some((arg) => arg.endsWith('/load')))).toBe(false);
	});

	it('names only the tables whose checksums differ when a row does not restore', async () => {
		const s = setUp();
		await putBackup(s, hoursAgo(1));
		writeFileSync(join(s.state, 'drop'), 'Fictional refund');
		expect(drill(s, 'fetch', s.work).status).toBe(0);
		expect(drill(s, 'create').status).toBe(0);
		const { status, out } = drill(s, 'restore', s.work, createdId(s));
		expect(status).toBe(1);
		expect(out).toContain(
			'The checksums do not match. Tables whose checksums differ: pqp_activity.'
		);
		expect(out).toContain('  pqp_activity: 1 row');
		expectNoLeak(out);
	});

	it('prints no value from the backup when a cf call or the download fails and echoes it', async () => {
		// Each failure, and the command it fails: a load, any query, the migrations and the list.
		const failures: [string, string][] = [
			['/work/load', 'restore'],
			['--batch', 'restore'],
			['migrations apply', 'restore'],
			['r2 objects list', 'fetch']
		];
		for (const [failure, command] of failures) {
			const s = setUp();
			await putBackup(s, hoursAgo(1));
			expect(drill(s, 'fetch', s.work).status).toBe(0);
			expect(drill(s, 'create').status).toBe(0);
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

describe("the drill's unexpected errors and its cf", () => {
	it('prints only the class of an error that is not its own, never its message', async () => {
		const s = setUp();
		await putBackup(s, hoursAgo(1));
		expect(drill(s, 'fetch', s.work).status).toBe(0);
		expect(drill(s, 'create').status).toBe(0);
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
		writeFileSync(join(s.state, 'createId'), productionId);
		const { status, out } = drill(s, 'create');
		expect(status).toBe(1);
		expect(out).toContain('is the production database');
		expect(createdId(s)).toBe('');
		expect(calls(s).some(([, b]) => b === 'delete')).toBe(false);
	});

	it('refuses to delete a leftover with the production id, or more than one leftover', () => {
		const prod = setUp();
		writeFileSync(
			join(prod.state, 'd1.json'),
			JSON.stringify([{ uuid: productionId, name: SCRATCH_NAME }])
		);
		const refused = drill(prod, 'create');
		expect(refused.status).toBe(1);
		expect(refused.out).toContain('is the production database');
		expect(writes(prod)).toEqual([]);

		const two = setUp();
		writeFileSync(
			join(two.state, 'd1.json'),
			JSON.stringify([
				{ uuid: '11111111-1111-4111-8111-111111111111', name: SCRATCH_NAME },
				{ uuid: '22222222-2222-4222-8222-222222222222', name: SCRATCH_NAME }
			])
		);
		const both = drill(two, 'create');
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
