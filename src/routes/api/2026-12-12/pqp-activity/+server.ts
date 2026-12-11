// The PQP activity collection of the current API version: `GET` lists every row and `POST` creates
// one. A `POST` does not check for a duplicate.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - This route MUST NOT be prerendered, because it reads personal data. A prerendered answer is
//   served before the Worker checks the Access token.
// - A row's JSON is `pqpActivityJson` in `src/lib/server/pqp-activity-api.ts`, and a body is read by
//   `parsePqpActivityJson` in `src/lib/pqp-activity-json.ts`, with the rules of
//   `src/lib/pqp-activity-rules.ts`.
// - `GET` lists the rows in the order of `listPqpActivity`: newest activity date first.
// - The order of the checks on a `POST` is: the method, then the body's media type (415), then
//   the body (413 when it is over `MAX_BODY_BYTES`, 400 when it is not JSON or has invalid
//   fields), then the write.
import { env } from 'cloudflare:workers';
import { pqpActivityItemPath } from '#lib/api.ts';
import { parsePqpActivityJson } from '#lib/pqp-activity-json.ts';
import {
	api,
	json,
	methodNotAllowed,
	problem,
	readJson,
	refuseNonJson
} from '#lib/server/api-response.ts';
import { createPqpActivity, getPqpActivity, listPqpActivity } from '#lib/server/pqp-activity.ts';
import { pqpActivityJson } from '#lib/server/pqp-activity-api.ts';
import type { RequestHandler } from './$types';

export const prerender = false;

export const GET: RequestHandler = api(async () => {
	return json((await listPqpActivity(env.DB)).map(pqpActivityJson));
});

export const POST: RequestHandler = api(async ({ request }) => {
	const refused = refuseNonJson(request);
	if (refused) return refused;

	const read = await readJson(request);
	if (!read.ok) return read.response;

	const parsed = parsePqpActivityJson(read.body);
	if (!parsed.ok) return problem(400, parsed.detail, { errors: parsed.errors });

	const id = await createPqpActivity(env.DB, parsed.value);
	const activity = await getPqpActivity(env.DB, id);
	if (activity === null) {
		throw new Error('A PQP activity row that was just created cannot be read.');
	}
	return json(pqpActivityJson(activity), {
		status: 201,
		headers: { location: pqpActivityItemPath(id) }
	});
});

// HEAD is answered with the GET handler, so it is allowed too.
export const fallback = methodNotAllowed(['GET', 'HEAD', 'POST']);
