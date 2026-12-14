import { readActivityList } from '#lib/activity-reads.ts';
import type { PageLoad } from './$types';

// The list is drawn in the browser, from the API (RFC 2119 keywords; the capitals are
// load-bearing).
//
// The page MUST NOT be prerendered, because it reads personal data, and MUST NOT export `actions`.
// It writes through the API, and SvelteKit answers a `POST` to a page that has none with 405.
// `scripts/check-pages-405.js` checks that on a running server.
//
// The load MUST NOT catch what `readJson` throws, so that a failure reaches the error page.
export const prerender = false;

export const load: PageLoad = async ({ fetch }) => {
	return { activity: await readActivityList(fetch) };
};
