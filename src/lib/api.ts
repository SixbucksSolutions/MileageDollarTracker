// The version of the JSON API, and the paths it serves.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - The version is the date its contract was set (Terry, 2026-12-09: "date rev the API.
//   /api/YYYY-MM-DD/..."). A new method or a breaking change MUST get a new date, and the old date
//   MUST keep answering until nothing calls it. A deployed version's contract MUST NOT change in a
//   way that breaks a caller. A backwards-compatible change, such as a new optional field, keeps
//   the date.
// - `API_VERSION` is the one place the date is written in code. A caller, such as a page, MUST
//   build a path with the functions here and MUST NOT spell the date out.
// - The one exception is the name of the folder `src/routes/api/2026-12-09/`, which SvelteKit reads
//   as the route. A test checks that it equals `API_VERSION`.
// - This file MUST stay usable from both the client and the server, so it MUST NOT import anything
//   from `src/lib/server/`.

/** The version of the API this app serves, which is the date its contract was set. */
export const API_VERSION = '2026-12-09';

/** The path every call of this version starts with. */
export const API_BASE = `/api/${API_VERSION}`;

/** The path of the flight collection: `GET` lists, `POST` creates. */
export function flightsPath(): string {
	return `${API_BASE}/flights`;
}

/** The path of one flight: `GET` reads, `PUT` replaces, `DELETE` deletes. */
export function flightPath(id: string): string {
	return `${flightsPath()}/${encodeURIComponent(id)}`;
}
