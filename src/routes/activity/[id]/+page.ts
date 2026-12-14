// The edit page for one PQP activity row. It reads the row from the API in the browser, and the
// form on the page writes through the API. A row is deleted only from the activity list, through
// the same API.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - This route MUST NOT be prerendered, because it reads personal data.
// - It MUST NOT export `actions`. SvelteKit answers a `POST` to a page that has none with 405, and
//   `scripts/check-pages-405.js` checks that on a running server.
// - The load MUST NOT catch what `readJson` throws, so that a missing row shows its 404 on the page.
import { activityToFormValues } from '#lib/activity-display.ts';
import { readActivity } from '#lib/activity-reads.ts';
import type { PageLoad } from './$types';

export const prerender = false;

export const load: PageLoad = async ({ fetch, params }) => {
	return { values: activityToFormValues(await readActivity(fetch, params.id)) };
};
