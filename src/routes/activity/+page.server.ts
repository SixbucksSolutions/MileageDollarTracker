import { env } from 'cloudflare:workers';
import { listPqpActivity } from '#lib/server/pqp-activity.ts';
import type { PageServerLoad } from './$types';

// The page reads personal data, so it MUST NOT be prerendered (RFC 2119 keywords; the capitals are
// load-bearing). A prerendered page is served before the Worker checks the Access token.
//
// The page MUST NOT export `actions`. It writes through the API, and SvelteKit answers a `POST` to a
// page that has none with 405. A test checks that this file exports none.
export const prerender = false;

export const load: PageServerLoad = async () => {
	return { activity: await listPqpActivity(env.DB) };
};
