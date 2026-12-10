import { env } from 'cloudflare:workers';
import { listYearReports } from '#lib/server/years.ts';
import type { PageServerLoad } from './$types';

// The page reads personal data, so it MUST NOT be prerendered (RFC 2119 keywords; the capitals are
// load-bearing). A prerendered page is served before the Worker checks the Access token.
//
// The page MUST NOT export `actions`. It only reads, and SvelteKit answers a `POST` to a page that
// has none with 405. A test checks that this file exports none.
export const prerender = false;

// Every year that has a flight, a PQP activity row or an entry in the thresholds file, newest
// first, as of today in UTC. The reports are plain data, so SvelteKit hands them to the page as is.
export const load: PageServerLoad = async () => {
	return { years: await listYearReports(env.DB) };
};
