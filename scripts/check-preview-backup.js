// Fires the built Worker's `scheduled` handler under `npm run preview`, against the local D1
// database and local R2, and requires it to write a valid backup.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// Usage: node scripts/check-preview-backup.js [port]
//
// Run it after `npm run build` and `npm run db:migrate:local`; CI does. It starts the preview
// server in its own process group, invokes `scheduled` through the Local Explorer API that the
// preview serves on 127.0.0.1 (`POST /cdn-cgi/local/explorer/api/local/scheduled`), requires the
// outcome `ok`, then requires a backup object newer than the run's start, reads it back and checks
// it with parseBackup from src/lib/server/backup-format.ts, which also proves that Node can load
// that module as the restore drill will. It prints only names, sizes and counts, never a value
// from inside the backup, even though the local database holds no real data.
import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import config from '../cloudflare.config.ts';
import { backupKey, isBackupKey, parseBackup } from '../src/lib/server/backup-format.ts';

const port = Number(process.argv[2] ?? process.env.BACKUP_CHECK_PORT ?? 4174);
const base = `http://127.0.0.1:${port}`;
const explorer = `${base}/cdn-cgi/local/explorer/api`;
const worker = config.worker.name;
const bucket = config.worker.env.BACKUPS.name;
const cron = config.worker.triggers.find((trigger) => trigger.type === 'scheduled')?.schedule;
const latestMigration = Math.max(
	...readdirSync(new URL('../migrations/', import.meta.url))
		.filter((file) => file.endsWith('.sql'))
		.map((file) => Number.parseInt(file, 10))
);
const TIMEOUT_MS = 60_000;

/** @param {string} message */
function fail(message) {
	console.error(message);
	process.exitCode = 1;
}

/**
 * Fetches JSON from the Local Explorer API and returns its `result`, or throws.
 * @param {string} path
 * @param {RequestInit} [init]
 * @returns {Promise<unknown>}
 */
async function api(path, init) {
	const response = await fetch(`${explorer}${path}`, init);
	const body = /** @type {{ success?: unknown, result?: unknown }} */ (await response.json());
	if (!response.ok || body.success !== true) {
		throw new Error(`${init?.method ?? 'GET'} ${path} answered ${response.status}.`);
	}
	return body.result;
}

async function check() {
	if (typeof cron !== 'string') throw new Error('cloudflare.config.ts has no scheduled trigger.');
	if (typeof bucket !== 'string') throw new Error('cloudflare.config.ts has no BACKUPS bucket.');

	// Names are to the second, so a backup from this run sorts at or after this one.
	const startKey = backupKey(new Date(Math.floor(Date.now() / 1000) * 1000));
	const ran = /** @type {{ outcome?: unknown } | null} */ (
		await api(`/local/scheduled?worker=${encodeURIComponent(worker)}`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ cron })
		})
	);
	if (ran?.outcome !== 'ok') {
		throw new Error(`The scheduled handler's outcome was ${String(ran?.outcome)}.`);
	}

	const listed = /** @type {{ key: string, size: number }[]} */ (
		await api(
			`/r2/buckets/${encodeURIComponent(bucket)}/objects?prefix=${encodeURIComponent('backups/')}`
		)
	);
	const fresh = listed.filter(({ key }) => isBackupKey(key) && key >= startKey);
	if (fresh.length === 0) throw new Error('The scheduled handler wrote no backup object.');
	const { key, size } = fresh.sort((a, b) => (a.key < b.key ? 1 : -1))[0];

	const response = await fetch(
		`${explorer}/r2/buckets/${encodeURIComponent(bucket)}/objects/${encodeURIComponent(key)}`
	);
	if (!response.ok) throw new Error(`Reading ${key} answered ${response.status}.`);
	const backup = await parseBackup(await response.text());
	if (backup.content.schemaVersion !== latestMigration) {
		throw new Error(
			`${key} is at schema version ${backup.content.schemaVersion}, not ${latestMigration}.`
		);
	}
	console.log(
		`The scheduled handler wrote ${key} (${size} bytes, ${backup.content.tables.length} tables, ` +
			`schema version ${backup.content.schemaVersion}), and it parses with a valid checksum.`
	);
}

// Fail if anything already answers on the port, so the check cannot pass against it.
if (
	await fetch(base, { signal: AbortSignal.timeout(2000) }).then(
		() => true,
		() => false
	)
) {
	console.error(`Something already answers on port ${port}; refusing to check.`);
	process.exit(1);
}

let log = '';
const server = spawn(
	'npm',
	['run', 'preview', '--', '--host', '127.0.0.1', '--port', String(port), '--strictPort'],
	{ detached: true, env: { ...process.env, X_LOCAL_EXPLORER: 'true' } }
);
server.stdout.on('data', (chunk) => (log += chunk));
server.stderr.on('data', (chunk) => (log += chunk));
let exited = false;
server.on('exit', () => (exited = true));

try {
	const deadline = Date.now() + TIMEOUT_MS;
	let up = false;
	while (!up && !exited && Date.now() < deadline) {
		up = await fetch(`${explorer}/local/workers`, { signal: AbortSignal.timeout(2000) }).then(
			(response) => response.ok,
			() => false
		);
		if (!up) await sleep(1000);
	}
	if (!up) throw new Error('The preview server did not start.');
	await check();
} catch (error) {
	fail(error instanceof Error ? error.message : String(error));
	console.error('Preview server log:');
	console.error(log);
} finally {
	// The server leads its own process group, so this stops npm, vite and workerd together.
	try {
		if (server.pid !== undefined) process.kill(-server.pid, 'SIGTERM');
	} catch {
		// It has already exited.
	}
}
