// Every page of the app, for the checks that visit each one (card #114).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - A new page MUST be added to `PATHS`, so that the shell check (`scripts/check-shell.js`) and the
//   contrast check (`scripts/check-contrast.js`) both visit it, and its `h1` MUST be added to
//   `HEADINGS` in `scripts/check-contrast.js`, which fails a page without one.
//   `scripts/check-pages-405.js` keeps its own list, and a new page MUST be added there too.
// - This module MUST NOT do anything when it is imported, because both checks import it.
// - The edit pages' ids are the seed's own: `e2e/seed.sql and e2e/seed-tickets.sql` fixes the flight's, the activity row's and
//   the ticket's `uuid`, and the id of a flight that is on the ticket.
// - The seed's year is not fixed, because only a year from today on is paced: `npm run e2e:seed`
//   chooses it, the next year on December 31, and records it in `SEED_YEAR_FILE`. `/years` shows one year at a time, and the year
//   it shows first is today's (card #128), so a check that looks for the seed's values on `/years`
//   MUST open it at the seeded year, `seededAddress('/years')`, and MUST NOT rely on the seed's year
//   being the one shown first. No check MAY depend on today's date (architect, 2026-12-14).

import { readFileSync } from 'node:fs';

/** The seeded flight's id, from `e2e/seed.sql`. */
export const FLIGHT_ID = '00000000-0000-4000-8000-000000009990';

/** The seeded PQP activity row's id, from `e2e/seed.sql`. */
export const ACTIVITY_ID = '00000000-0000-4000-8000-000000009890';

/** The seeded ticket's id, from `e2e/seed-tickets.sql`. */
export const TICKET_ID = '00000000-0000-4000-8000-000000009790';

/** The id of the first of the seeded ticket's two flights, from `e2e/seed-tickets.sql`. */
export const TICKETED_FLIGHT_ID = '00000000-0000-4000-8000-000000009980';

/** Every page, in the order the checks visit them. */
export const PATHS = Object.freeze([
	'/pace',
	'/years',
	'/flights',
	'/flights/new',
	`/flights/${FLIGHT_ID}`,
	// A flight on a ticket has its own page too (card #184), checked once the page shows its ticket.
	`/flights/${TICKETED_FLIGHT_ID}`,
	'/flights/import',
	'/activity',
	'/activity/new',
	`/activity/${ACTIVITY_ID}`,
	'/tickets/new',
	`/tickets/${TICKET_ID}`,
	'/export'
]);

/**
 * The file in which `npm run e2e:seed` (scripts/db-seed-e2e.js) records the year it seeded, so that
 * every check reads that year rather than work it out again from the date.
 */
export const SEED_YEAR_FILE = new URL('../.cloudflare/e2e-seed-year.txt', import.meta.url);

/**
 * The year the seed was put in, read from `SEED_YEAR_FILE` when called, never on import. It throws
 * when the file is missing or holds no year, naming the commands to run.
 * @returns {number}
 */
export function seededYear() {
	let text;
	try {
		text = readFileSync(SEED_YEAR_FILE, 'utf8').trim();
	} catch {
		throw new Error(
			'The seed year file .cloudflare/e2e-seed-year.txt is missing: run npm run db:migrate:local and npm run e2e:seed first.'
		);
	}
	if (!/^\d{4}$/.test(text)) {
		throw new Error(
			`The seed year file holds ${JSON.stringify(text)}, not a year: run npm run e2e:seed.`
		);
	}
	return Number(text);
}

/**
 * The address a check opens for a page of `PATHS`: `/years` at the seeded year, as
 * `/years/2026`, and any other page as it is. The year is read only for `/years`.
 * @param {string} path
 * @param {() => number} [year] Gives the seeded year; a test MAY pass its own.
 * @returns {string}
 */
export function seededAddress(path, year = seededYear) {
	return path === '/years' ? `/years/${year()}` : path;
}
