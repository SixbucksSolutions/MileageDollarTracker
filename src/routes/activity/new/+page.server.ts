import { emptyActivityFormValues } from '#lib/activity-form.ts';
import type { PageServerLoad } from './$types';

// The page is behind the token check, and it MUST NOT be prerendered (RFC 2119 keywords; the
// capitals are load-bearing). A prerendered page is served before the Worker checks the token.
//
// The page MUST NOT export `actions`. It adds a row through the API, and SvelteKit answers a `POST`
// to a page that has none with 405. A test checks that this file exports none.
export const prerender = false;

export const load: PageServerLoad = () => {
	return { values: emptyActivityFormValues() };
};
