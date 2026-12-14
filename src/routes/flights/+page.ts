// The flight list, read from the API. The load is universal, so it runs in the browser, and a write
// that calls `invalidateAll` or goes on to this page with `goto(..., { invalidateAll: true })` runs
// it again.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - The page MUST NOT be prerendered, because it reads personal data.
// - The load MUST NOT catch what `readJson` throws, so that a failure reaches the error page.
import { readFlights } from '#lib/flight-reads.ts';
import type { PageLoad } from './$types';

export const prerender = false;

export const load: PageLoad = async ({ fetch }) => {
	return { flights: await readFlights(fetch) };
};
