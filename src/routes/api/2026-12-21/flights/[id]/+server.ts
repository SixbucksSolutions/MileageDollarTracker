// One flight of the current API version: `GET` reads it, `PUT` replaces its editable fields and
// `DELETE` deletes it.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - This route MUST NOT be prerendered, because it reads personal data.
// - SvelteKit's own origin check runs before any handler, and it covers a `POST`, `PUT`, `PATCH`
//   or `DELETE` that has no `Content-Type` or a form one. A `DELETE` from a script with neither
//   a `Content-Type` nor an `Origin` header that matches is therefore answered with 403 by
//   SvelteKit, whatever the token says. A browser's `fetch` sends `Origin`, so it is not affected.
// - The id is read with `parseFlightId`, so a malformed id is answered with 404, as on the pages.
// - The order of the checks on a `PUT` is: the method, then the body's media type (415), then
//   the id (404 when malformed), then whether the flight exists (404), then the size of the body
//   (413 when it is over `MAX_BODY_BYTES`), then the body (400 when it is not JSON or has invalid
//   fields), then the write (404 if the flight went away in between). The pages check the id
//   first as well, so an unknown flight is 404 whatever the body holds, and a body is never read
//   for a flight that is not there.
// - A flight on a ticket takes its price from the ticket (card #181), so a `PUT` that gives it a
//   price above zero MUST be refused with a 400 keyed `priceCents`, and saves nothing. The check is
//   made by the write itself, so a ticket that takes the flight in between cannot be missed.
// - A flight on a ticket MUST NOT be deleted until it is taken off its ticket, so a `DELETE` of one is
//   a 409 that says so, and deletes nothing.
import { env } from 'cloudflare:workers';
import { parseFlightJson } from '#lib/flight-json.ts';
import {
	api,
	json,
	methodNotAllowed,
	noContent,
	problem,
	readJson,
	refuseNonJson
} from '#lib/server/api-response.ts';
import { DELETE_ON_TICKET, PRICE_ON_TICKET, flightJson } from '#lib/server/flight-api.ts';
import { parseFlightId } from '#lib/server/flight-id.ts';
import { deleteFlight, getFlight, updateFlight } from '#lib/server/flights.ts';
import type { RequestHandler } from './$types';

export const prerender = false;

const NOT_FOUND = 'Flight not found.';

export const GET: RequestHandler = api(async ({ params }) => {
	const flight = await getFlight(env.DB, parseFlightId(params.id));
	if (flight === null) return problem(404, NOT_FOUND);
	return json(flightJson(flight));
});

export const PUT: RequestHandler = api(async ({ params, request }) => {
	const refused = refuseNonJson(request);
	if (refused) return refused;

	const id = parseFlightId(params.id);
	if ((await getFlight(env.DB, id)) === null) return problem(404, NOT_FOUND);

	const read = await readJson(request);
	if (!read.ok) return read.response;

	const parsed = parseFlightJson(read.body);
	if (!parsed.ok) return problem(400, parsed.detail, { errors: parsed.errors });

	const updated = await updateFlight(env.DB, id, parsed.value);
	if (updated === 'not-found') return problem(404, NOT_FOUND);
	if (updated === 'on-ticket') {
		return problem(400, 'The flight has fields that are not valid.', {
			errors: { priceCents: PRICE_ON_TICKET }
		});
	}
	const flight = await getFlight(env.DB, id);
	if (flight === null) return problem(404, NOT_FOUND);
	return json(flightJson(flight));
});

export const DELETE: RequestHandler = api(async ({ params }) => {
	const deleted = await deleteFlight(env.DB, parseFlightId(params.id));
	if (deleted === 'not-found') return problem(404, NOT_FOUND);
	if (deleted === 'on-ticket') return problem(409, DELETE_ON_TICKET);
	return noContent();
});

// HEAD is answered with the GET handler, so it is allowed too.
export const fallback = methodNotAllowed(['GET', 'HEAD', 'PUT', 'DELETE']);
