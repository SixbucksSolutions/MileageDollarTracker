// One PQP activity row of the current API version: `GET` reads it, `PUT` replaces its editable
// fields and `DELETE` deletes it.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - This route MUST NOT be prerendered, because it reads personal data.
// - SvelteKit's own origin check runs before any handler, as it does for a flight: a `DELETE` with
//   neither a `Content-Type` nor an `Origin` header that matches is answered with 403 by SvelteKit.
// - The id is read with `parsePqpActivityId`, so an id that is not a lower-case UUIDv4 is answered
//   with 404, as a flight's is.
// - The order of the checks on a `PUT` is the flight's: the method, then the body's media type
//   (415), then the id (404 when malformed), then whether the row exists (404), then the size of
//   the body (413 when it is over `MAX_BODY_BYTES`), then the body (400 when it is not JSON or has
//   invalid fields), then the write (404 if the row went away in between). A body is never read
//   for a row that is not there.
import { env } from 'cloudflare:workers';
import { parsePqpActivityJson } from '#lib/pqp-activity-json.ts';
import {
	api,
	json,
	methodNotAllowed,
	noContent,
	problem,
	readJson,
	refuseNonJson
} from '#lib/server/api-response.ts';
import { deletePqpActivity, getPqpActivity, updatePqpActivity } from '#lib/server/pqp-activity.ts';
import { pqpActivityJson } from '#lib/server/pqp-activity-api.ts';
import { PQP_ACTIVITY_NOT_FOUND, parsePqpActivityId } from '#lib/server/pqp-activity-id.ts';
import type { RequestHandler } from './$types';

export const prerender = false;

export const GET: RequestHandler = api(async ({ params }) => {
	const activity = await getPqpActivity(env.DB, parsePqpActivityId(params.id));
	if (activity === null) return problem(404, PQP_ACTIVITY_NOT_FOUND);
	return json(pqpActivityJson(activity));
});

export const PUT: RequestHandler = api(async ({ params, request }) => {
	const refused = refuseNonJson(request);
	if (refused) return refused;

	const id = parsePqpActivityId(params.id);
	if ((await getPqpActivity(env.DB, id)) === null) return problem(404, PQP_ACTIVITY_NOT_FOUND);

	const read = await readJson(request);
	if (!read.ok) return read.response;

	const parsed = parsePqpActivityJson(read.body);
	if (!parsed.ok) return problem(400, parsed.detail, { errors: parsed.errors });

	if (!(await updatePqpActivity(env.DB, id, parsed.value))) {
		return problem(404, PQP_ACTIVITY_NOT_FOUND);
	}
	const activity = await getPqpActivity(env.DB, id);
	if (activity === null) return problem(404, PQP_ACTIVITY_NOT_FOUND);
	return json(pqpActivityJson(activity));
});

export const DELETE: RequestHandler = api(async ({ params }) => {
	if (!(await deletePqpActivity(env.DB, parsePqpActivityId(params.id)))) {
		return problem(404, PQP_ACTIVITY_NOT_FOUND);
	}
	return noContent();
});

// HEAD is answered with the GET handler, so it is allowed too.
export const fallback = methodNotAllowed(['GET', 'HEAD', 'PUT', 'DELETE']);
