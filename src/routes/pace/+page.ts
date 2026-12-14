import { readJson } from '#lib/api-client.ts';
import { yearsPath } from '#lib/api.ts';
import { pacedYears } from '#lib/pace-display.ts';
import { parseYearReports } from '#lib/years-reads.ts';
import type { PageLoad } from './$types';

// The page reads personal data, so it MUST NOT be prerendered (RFC 2119 keywords; the capitals are
// load-bearing). A prerendered page is served before the Worker checks the Access token.
//
// The page MUST NOT export `actions`. It only reads, and SvelteKit answers a `POST` to a page that
// has none with 405. A test checks that this file exports none.
export const prerender = false;

// Every year that has a pace, earliest first, from the years API, which lists every year newest
// first. `pacedYears` keeps the years with a pace and sorts them, as `listPacedYears` in
// `src/lib/server/pace-years.ts` does. The read throws SvelteKit's `error` for a failure, which
// this load MUST NOT catch, and this load MUST NOT read the browser's clock.
export const load: PageLoad = async ({ fetch }) => {
	const years = await readJson(fetch, yearsPath(), { parse: parseYearReports });
	return { years: pacedYears(years) };
};
