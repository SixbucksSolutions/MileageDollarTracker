// The export page needs no data: it only links to the export's three files under the API.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - The page MUST NOT be prerendered. It shows no personal data, but the root layout's `load` reads
//   the database, and a prerendered page is served before the Worker checks the Access token.
// - The page MUST NOT export `actions`, so that SvelteKit answers a `POST` to it with 405, which
//   `scripts/check-pages-405.js` checks on a running server. A test checks that this file exports
//   only `prerender`.
export const prerender = false;
