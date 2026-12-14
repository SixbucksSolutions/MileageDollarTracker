import { emptyActivityFormValues } from '#lib/activity-form.ts';
import type { PageLoad } from './$types';

// The page is behind the token check, and it MUST NOT be prerendered (RFC 2119 keywords; the
// capitals are load-bearing). A prerendered page is served before the Worker checks the token.
//
// The page MUST NOT export `actions`. It adds a row through the API, and SvelteKit answers a `POST`
// to a page that has none with 405. `scripts/check-pages-405.js` checks that on a running server.
//
// The load reads nothing, so it needs no API call: an empty form is the same for every visit.
export const prerender = false;

export const load: PageLoad = () => {
	return { values: emptyActivityFormValues() };
};
