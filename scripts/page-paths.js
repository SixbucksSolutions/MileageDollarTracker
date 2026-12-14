// Every page of the app, for the checks that visit each one (card #114).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - A new page MUST be added to `PATHS`, so that the shell check (`scripts/check-shell.js`) and the
//   contrast check (`scripts/check-contrast.js`) both visit it, and its `h1` MUST be added to
//   `HEADINGS` in `scripts/check-contrast.js`, which fails a page without one.
//   `scripts/check-pages-405.js` keeps its own list, and a new page MUST be added there too.
// - This module MUST NOT do anything when it is imported, because both checks import it.
// - The edit pages' ids are the seed's own: `e2e/seed.sql` fixes the flight's and the activity
//   row's `uuid`.

/** The seeded flight's id, from `e2e/seed.sql`. */
export const FLIGHT_ID = '00000000-0000-4000-8000-000000009990';

/** The seeded PQP activity row's id, from `e2e/seed.sql`. */
export const ACTIVITY_ID = '00000000-0000-4000-8000-000000009890';

/** Every page, in the order the checks visit them. */
export const PATHS = Object.freeze([
	'/pace',
	'/years',
	'/flights',
	'/flights/new',
	`/flights/${FLIGHT_ID}`,
	'/flights/import',
	'/activity',
	'/activity/new',
	`/activity/${ACTIVITY_ID}`,
	'/export'
]);
