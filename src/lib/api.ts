// The version of the JSON API, and the paths it serves.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - The version is the date its contract was set (Terry, 2026-12-09: "date rev the API.
//   /api/YYYY-MM-DD/..."). A new method or a breaking change MUST get a new date, and the old date
//   MUST keep answering until nothing calls it. A deployed version's contract MUST NOT change in a
//   way that breaks a caller. A backwards-compatible change, such as a new optional field, keeps
//   the date.
// - A change to a rule that the pages' reader checks MUST get a new date too, though the JSON keeps
//   its shape. `src/lib/years-reads.ts` works out each pace tier's state, rate, verdict, Safe PQP,
//   shares, margin and trips to book again with the tab's own copy of `src/lib/pace.ts`, and refuses
//   any difference. So under the same date, a new percentage in place of 120, for example, would break
//   every tab already open, with the message for an unexpected answer and not the one that the app was
//   updated.
// - The app serves one version. `2026-12-09` was retired when `2026-12-10` replaced it, because the
//   app's own pages were its only caller (Terry, 2026-12-09), and `2026-12-10` was retired the same
//   way when `2026-12-11` added the PQP activity resources, `2026-12-11` when `2026-12-12` added
//   the export (card #77), `2026-12-12` when `2026-12-14` added the status read (card #96;
//   Terry, 2026-12-13), `2026-12-14` when `2026-12-16` took the straight line's fields out of a
//   year's pace (card #152), `2026-12-16` when `2026-12-17` took the margin of a tier short only of
//   United-operated flights from the estimate (card #161), `2026-12-17` when `2026-12-18` gave a
//   tier on pace what is still to book (card #166), `2026-12-18` when `2026-12-19` added the cabin
//   `premium_plus` (card #168), and `2026-12-19` when `2026-12-20` gave a year's pace the chance of
//   each tier, the likely range and the what-ifs (card #172), and `2026-12-20` when `2026-12-21` was
//   set first for v1.07 (card #86), which adds the tickets resource, the flight fields (a flight's
//   resolved price, whether it is an estimate, its ticket and its flown miles worked out from the
//   airports) and the years API's cost fields, so that its stories add their fields to one date in
//   parallel (card #180). Each answers 404 like any other version
//   the app does not serve. `2026-12-18`, `2026-12-19`, `2026-12-20` and `2026-12-21` were set ahead of their dates in
//   UTC, because the dates before them were taken, and nothing compares the date with the clock.
//   `2026-12-20` kept the contract of every resource of `2026-12-19` unchanged, the order of each list
//   included, as the README's Status section states, apart from the new fields of a year's pace.
//   `2026-12-21` keeps the contract of every resource of `2026-12-20` unchanged, the order of each
//   list included, apart from the tickets resource and the new fields of a flight (card #181).
// - `2026-12-20` was set for the new fields of the pace (card #172), though the reader of a tab on
//   `2026-12-19` ignores a field that it does not know, because the reader of `2026-12-20` requires
//   them and checks them against the rest of the pace, as it does `toBook`.
// - A new value of a field that the pages' reader checks against a list, such as a flight's `cabin`,
//   MUST get a new date as well. `src/lib/flight-reads.ts` and `src/lib/years-reads.ts` refuse a cabin
//   that they do not know, so under `2026-12-18` one `premium_plus` flight would turn every open tab's
//   flight list, and its `/years` once that cabin had a past trip, into the page for an unexpected
//   answer.
// - `2026-12-17` gained one field the day it was set, `toBook` in each tier of a year's pace (card
//   #163). It kept its date, because the field is new and the reader of a tab opened before it ignores
//   a field that it does not know. The reader checks the field from then on, so a change to its rule
//   needs a new date, as above. Card #166 is such a change: a tab on `2026-12-17` refuses a `toBook` for
//   a tier on pace, which the API gives from `2026-12-18`. The typical PQP of a trip is not checked, so
//   its rule MAY change.
// - `API_VERSION` is the one place the date is written in code. A caller, such as a page or a
//   test, MUST build a path with the functions here and MUST NOT spell the date out.
// - The one exception is the name of the folder under `src/routes/api/`, which SvelteKit reads as
//   the route. A test checks that it equals `API_VERSION`, so a new date is this constant and a
//   rename of that folder.
// - This file MUST stay usable from both the client and the server, so it MUST NOT import anything
//   from `src/lib/server/`.

/**
 * The problem `type` of the 404 for an API date the app does not serve. Both the route that sends
 * it and the browser's clients, which read it to say that the app was updated, import it from here.
 * It is a contract with every tab already open: it MUST NOT change, and every later date MUST keep
 * sending it, or a tab of an older version would read the 404 as a missing row. It is a `urn:`
 * because it names a kind of problem and is not an address anyone fetches, and it does not hold
 * the app's host name, which could change.
 */
export const UNSERVED_VERSION_TYPE = 'urn:mileage-dollar-tracker:problem:unserved-api-version';

/** The version of the API this app serves, which is the date its contract was set. */
export const API_VERSION = '2026-12-21';

/** The path every call of this version starts with. */
export const API_BASE = `/api/${API_VERSION}` as const;

/** The path of the flight collection: `GET` lists, `POST` creates. */
export function flightsPath(): string {
	return `${API_BASE}/flights`;
}

/** The path of the bulk import: `POST` saves a list of flights, all or none. */
export function importsPath(): string {
	return `${flightsPath()}/imports`;
}

/** The path of one flight: `GET` reads, `PUT` replaces, `DELETE` deletes. */
export function flightPath(id: string): string {
	return `${flightsPath()}/${encodeURIComponent(id)}`;
}

/** The path of the PQP activity collection: `GET` lists, `POST` creates. */
export function pqpActivityPath(): string {
	return `${API_BASE}/pqp-activity`;
}

/** The path of one PQP activity row: `GET` reads, `PUT` replaces, `DELETE` deletes. */
export function pqpActivityItemPath(id: string): string {
	return `${pqpActivityPath()}/${encodeURIComponent(id)}`;
}

/** The path of the ticket collection: `GET` lists, `POST` creates (card #181). */
export function ticketsPath(): string {
	return `${API_BASE}/tickets`;
}

/** The path of one ticket: `GET` reads, `PUT` replaces, `DELETE` deletes. */
export function ticketPath(id: string): string {
	return `${ticketsPath()}/${encodeURIComponent(id)}`;
}

/** The path of the years collection: `GET` lists every year's totals and standing. */
export function yearsPath(): string {
	return `${API_BASE}/years`;
}

/** The path of one activity year: `GET` reads its totals and standing. */
export function yearPath(year: number | string): string {
	return `${yearsPath()}/${encodeURIComponent(String(year))}`;
}

/**
 * The path of the status read: `GET` reads the schema version, the Worker's time and the state of
 * the latest backup. It is not an export path, so the export's service token MUST NOT reach it.
 */
export function statusPath() {
	return `${API_BASE}/status` as const;
}

/** The path of the JSON export: `GET` reads every flight and every PQP activity row at once. */
export function exportPath() {
	return `${API_BASE}/export` as const;
}

/** The path of the flights' CSV export: `GET` reads every flight as CSV. */
export function flightsCsvExportPath() {
	return `${exportPath()}/flights.csv` as const;
}

/** The path of the PQP activity's CSV export: `GET` reads every PQP activity row as CSV. */
export function pqpActivityCsvExportPath() {
	return `${exportPath()}/pqp-activity.csv` as const;
}

/**
 * Every path of the export at the served version, which answer only `GET` and `HEAD`. An
 * unattended script calls exactly these with an Access service token, so a check that admits that
 * token MUST match on this list and nothing wider.
 */
export const EXPORT_PATHS: readonly string[] = Object.freeze([
	exportPath(),
	flightsCsvExportPath(),
	pqpActivityCsvExportPath()
]);
