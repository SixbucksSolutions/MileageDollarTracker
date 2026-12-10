// The flight collection of the current API version: `GET` lists every flight and `POST` creates
// one. A `POST` does not check for a duplicate; the bulk import does.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - This route MUST NOT be prerendered, because it reads personal data. A prerendered answer is
//   served before the Worker checks the Access token.
// - The folder's name is `API_VERSION` from `src/lib/api.ts`, and a test checks that it is.
// - The order of the checks on a `POST` is: the method, then the body's media type (415), then
//   the body (413 when it is over `MAX_BODY_BYTES`, 400 when it is not JSON or has invalid
//   fields), then the write.
import { env } from 'cloudflare:workers';
import { flightPath } from '#lib/api.ts';
import { parseFlightJson } from '#lib/flight-json.ts';
import {
	api,
	json,
	methodNotAllowed,
	problem,
	readJson,
	refuseNonJson
} from '#lib/server/api-response.ts';
import { flightJson } from '#lib/server/flight-api.ts';
import { createFlight, getFlight, listFlights } from '#lib/server/flights.ts';
import type { RequestHandler } from './$types';

export const prerender = false;

export const GET: RequestHandler = api(async () => {
	return json((await listFlights(env.DB)).map(flightJson));
});

export const POST: RequestHandler = api(async ({ request }) => {
	const refused = refuseNonJson(request);
	if (refused) return refused;

	const read = await readJson(request);
	if (!read.ok) return read.response;

	const parsed = parseFlightJson(read.body);
	if (!parsed.ok) return problem(400, parsed.detail, { errors: parsed.errors });

	const id = await createFlight(env.DB, parsed.value);
	const flight = await getFlight(env.DB, id);
	if (flight === null) throw new Error('A flight that was just created cannot be read.');
	return json(flightJson(flight), { status: 201, headers: { location: flightPath(id) } });
});

// HEAD is answered with the GET handler, so it is allowed too.
export const fallback = methodNotAllowed(['GET', 'HEAD', 'POST']);
