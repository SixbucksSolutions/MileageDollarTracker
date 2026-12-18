// One ticket of the current API version: `GET` reads it, `PUT` replaces its airfare and its flights
// and `DELETE` deletes it (card #181).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - This route MUST NOT be prerendered, because it reads personal data.
// - SvelteKit's own origin check runs before any handler, as it does for a flight's route.
// - The id is read with `parseTicketId`, so a malformed id is answered with 404, as a flight's is.
// - The order of the checks on a `PUT` is the flight `PUT`'s: the method, then the body's media type
//   (415), then the id (404 when malformed), then whether the ticket exists (404), then the size of
//   the body (413), then the body (400), then the write: 404 if the ticket went away in between, and
//   a 409 that lists the flights under `flightConflicts` when one of them is missing or on another
//   ticket, which saves nothing.
// - A `PUT` that leaves a flight out takes it off the ticket, so it has no price and is estimated. A
//   `PUT` MUST name at least one flight, so a ticket is never left empty; to take every flight off,
//   delete the ticket.
// - A `DELETE` takes every flight off the ticket in the same batch, so each of them is estimated.
import { env } from 'cloudflare:workers';
import { parseTicketJson } from '#lib/ticket-json.ts';
import {
	api,
	json,
	methodNotAllowed,
	noContent,
	problem,
	readJson,
	refuseNonJson
} from '#lib/server/api-response.ts';
import {
	TICKET_NOT_FOUND,
	flightConflictProblem,
	parseTicketId,
	ticketJson
} from '#lib/server/ticket-api.ts';
import { deleteTicket, getTicket, replaceTicket } from '#lib/server/tickets.ts';
import type { RequestHandler } from './$types';

export const prerender = false;

export const GET: RequestHandler = api(async ({ params }) => {
	const ticket = await getTicket(env.DB, parseTicketId(params.id));
	if (ticket === null) return problem(404, TICKET_NOT_FOUND);
	return json(ticketJson(ticket));
});

export const PUT: RequestHandler = api(async ({ params, request }) => {
	const refused = refuseNonJson(request);
	if (refused) return refused;

	const id = parseTicketId(params.id);
	if ((await getTicket(env.DB, id)) === null) return problem(404, TICKET_NOT_FOUND);

	const read = await readJson(request);
	if (!read.ok) return read.response;

	const parsed = parseTicketJson(read.body);
	if (!parsed.ok) return problem(400, parsed.detail, { errors: parsed.errors });

	const replaced = await replaceTicket(env.DB, id, parsed.value);
	if (replaced.kind === 'not-found') return problem(404, TICKET_NOT_FOUND);
	if (replaced.kind === 'conflict') return flightConflictProblem(replaced.conflicts);
	const ticket = await getTicket(env.DB, id);
	if (ticket === null) return problem(404, TICKET_NOT_FOUND);
	return json(ticketJson(ticket));
});

export const DELETE: RequestHandler = api(async ({ params }) => {
	if (!(await deleteTicket(env.DB, parseTicketId(params.id)))) {
		return problem(404, TICKET_NOT_FOUND);
	}
	return noContent();
});

// HEAD is answered with the GET handler, so it is allowed too.
export const fallback = methodNotAllowed(['GET', 'HEAD', 'PUT', 'DELETE']);
