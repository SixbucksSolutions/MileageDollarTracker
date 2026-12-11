// Applies e2e/seed.sql, fictional rows, to the local D1 database for the phone guard.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// Usage: node scripts/db-seed-e2e.js
//
// It MUST touch the local database only, and has no argument that chooses another, so it needs no
// Cloudflare token. Run `npm run db:migrate:local` first. It is safe to run again, because the
// seed removes its own rows before it inserts them.
//
// The cf CLI has no local `d1 query`, so this opens the SQLite file that the local simulation
// keeps under `.cloudflare/state/v3/d1/miniflare-D1DatabaseObject/`. That folder holds one file for
// each local database, and the migrations create the only one this project has, so the script fails
// if it finds none or more than one, rather than guess. Do not run it while the dev server writes.
import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';

const dir = new URL('../.cloudflare/state/v3/d1/miniflare-D1DatabaseObject/', import.meta.url);
/** @type {string[]} */
let files = [];
try {
	files = readdirSync(dir).filter((name) => name.endsWith('.sqlite') && name !== 'metadata.sqlite');
} catch {
	// The folder is missing, so the check below reports it.
}
if (files.length !== 1) {
	console.error(
		`Expected one local D1 database in ${dir.pathname}, found ${files.length}. Run "npm run db:migrate:local" first.`
	);
	process.exit(1);
}

const db = new DatabaseSync(new URL(files[0], dir));
try {
	db.exec(readFileSync(new URL('../e2e/seed.sql', import.meta.url), 'utf8'));
	const flights = db
		.prepare("SELECT count(*) AS n FROM flights WHERE uuid LIKE '00000000-%'")
		.get();
	console.log(`The local database holds ${String(flights?.n)} fictional flights.`);
} finally {
	db.close();
}
