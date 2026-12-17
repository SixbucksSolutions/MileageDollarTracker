import { readJson } from '#lib/api-client.ts';
import { yearsPath } from '#lib/api.ts';
import { parseYearReports } from '#lib/years-reads.ts';
import type { PageLoad } from './$types';

// The page reads personal data, so it MUST NOT be prerendered (RFC 2119 keywords; the capitals are
// load-bearing). A prerendered page is served before the Worker checks the Access token.
//
// The page MUST NOT export `actions`. It only reads, and SvelteKit answers a `POST` to a page that
// has none with 405. A test checks that this file exports none.
export const prerender = false;

// Every year that has a flight, a PQP activity row or an entry in the thresholds file, newest
// first, as the years API lists them, with its PQP as exact tenths again. The read throws
// SvelteKit's `error` for a failure, which this load MUST NOT catch. The day the page counts as
// today is each report's `asOf`, which the API gives, and this load MUST NOT read the browser's
// clock.
//
// This load MUST NOT read `params`, `url` or `route`. SvelteKit would then run it, and read the API,
// again on a move between `/years` and `/years/<yyyy>`, and the list it has serves both (card #160).
export const load: PageLoad = async ({ fetch }) => {
	return { years: await readJson(fetch, yearsPath(), { parse: parseYearReports }) };
};
