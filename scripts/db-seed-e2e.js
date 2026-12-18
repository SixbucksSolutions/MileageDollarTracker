// Applies e2e/seed.sql, fictional rows, to the local D1 database for the phone guard.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// Usage: node scripts/db-seed-e2e.js
//
// The rows are dated in the seed year of scripts/seed-year.js, which the script puts in place of
// `{{YEAR}}` in the seed: today's year in UTC, or on December 31 the next one, so that a run that
// crosses midnight keeps a year that the server paces. It fails, naming the year to add to `src/lib/qualification-years.json`,
// when no year from today on has thresholds.
//
// It MUST touch the local database only, and has no argument that chooses another, so it needs no
// Cloudflare token. Run `npm run db:migrate:local` first. It is safe to run again, because the
// seed removes its own rows before it inserts them.
//
// The cf CLI has no local `d1 query`, so this opens the SQLite file that the local simulation
// keeps under `.cloudflare/state/v3/d1/miniflare-D1DatabaseObject/`. That folder holds one file for
// each local database, and the migrations create the only one this project has, so the script fails
// if it finds none or more than one, rather than guess. It MUST NOT run while the dev server writes.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { currentSeedYear } from './seed-year.js';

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
	const year = currentSeedYear();
	db.exec(
		readFileSync(new URL('../e2e/seed.sql', import.meta.url), 'utf8').replaceAll(
			'{{YEAR}}',
			String(year)
		)
	);
	// The checks read the year from this file, by `seededYear` of scripts/page-paths.js, so that they
	// check the year seeded here even when a run crosses midnight UTC. `.cloudflare/` is gitignored.
	const yearFile = new URL('../.cloudflare/e2e-seed-year.txt', import.meta.url);
	mkdirSync(new URL('./', yearFile), { recursive: true });
	writeFileSync(yearFile, `${year}\n`);
	const flights = db
		.prepare("SELECT count(*) AS n FROM flights WHERE uuid LIKE '00000000-%'")
		.get();
	console.log(
		`Seeded the year ${year}. The local database holds ${String(flights?.n)} fictional flights.`
	);
} finally {
	db.close();
}
