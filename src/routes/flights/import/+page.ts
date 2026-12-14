import { readImportKeys } from '#lib/import-reads.ts';
import type { PageLoad } from './$types';

// RFC 2119 keywords; the capitals are load-bearing.
//
// The page reads personal data, so it MUST NOT be prerendered. A prerendered page is served before
// the Worker checks the Access token.
//
// The page MUST NOT have a `+page.server.ts` with `actions`. It saves through the API's bulk
// import, and SvelteKit answers a `POST` to a page that has none with 405, which
// `scripts/check-pages-405.js` checks.
//
// The load reads every saved flight and every saved PQP activity row from the API in the browser
// (card #102), because the preview's duplicate checks MUST see them all, and gives only the fields
// those checks need: a flight's key and, so that a flight whose PQP or PQF changed is told from a
// duplicate (card #66), its PQP and PQF. The file is read in the browser and never reaches this
// load. `src/lib/import-reads.ts` keeps the API's order of the flights and gives the activity rows
// oldest first, as the preview requires.
export const prerender = false;

export const load: PageLoad = ({ fetch }) => readImportKeys(fetch);
