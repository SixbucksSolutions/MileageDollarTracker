import { env } from 'cloudflare:workers';
import { listFlights } from '#lib/server/flights.ts';
import type { PageServerLoad } from './$types';

// The page reads personal data, so it MUST NOT be prerendered (RFC 2119 keywords; the capitals are
// load-bearing). A prerendered page is served before the Worker checks the Access token.
export const prerender = false;

export const load: PageServerLoad = async () => {
	return { flights: await listFlights(env.DB) };
};
