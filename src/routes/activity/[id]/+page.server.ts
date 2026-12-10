// The edit page for one PQP activity row. It reads the row, and the form on the page writes through
// the API. A row is deleted only from the activity list, through the same API.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - This route MUST NOT be prerendered, because it reads personal data.
// - It MUST NOT export `actions`. SvelteKit answers a `POST` to a page that has none with 405, and
//   a test checks that this file exports none.
import { env } from 'cloudflare:workers';
import { error } from '@sveltejs/kit';
import { activityToFormValues } from '#lib/activity-display.ts';
import { getPqpActivity } from '#lib/server/pqp-activity.ts';
import { PQP_ACTIVITY_NOT_FOUND, parsePqpActivityId } from '#lib/server/pqp-activity-id.ts';
import type { PageServerLoad } from './$types';

export const prerender = false;

export const load: PageServerLoad = async ({ params }) => {
	const id = parsePqpActivityId(params.id);
	const activity = await getPqpActivity(env.DB, id);
	if (activity === null) error(404, PQP_ACTIVITY_NOT_FOUND);
	return { values: activityToFormValues(activity) };
};
