// The ticket collection of the current API version: `GET` lists every ticket and `POST` makes one
// from an airfare in cents and a list of flight ids (card #181).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - This route MUST NOT be prerendered, because it reads personal data.
// - A ticket's JSON is `ticketJson`'s, and a body is read by `parseTicketJson`. The rules of a
//   ticket's flights are in `src/lib/server/tickets.ts`.
// - The order of the checks on a `POST` is the flight `POST`'s: the method, then the body's media
//   type (415), then the `Idempotency-Key` header (400), then the body (413, then 400), then the
//   write, which is a 409 that lists the flights under `flightConflicts` when one of them is missing
//   or on another ticket, and saves nothing.
// - A `POST` with an `Idempotency-Key` follows `src/lib/server/idempotency.ts`, as the flight `POST`
//   does: a repeat answers 201 with the ticket as it is now, a key used with another body or
//   collection is a 422, and a repeat whose ticket has since been deleted is a 409.
import { env } from 'cloudflare:workers';
import { ticketPath } from '#lib/api.ts';
import { parseTicketJson } from '#lib/ticket-json.ts';
import {
	api,
	json,
	methodNotAllowed,
	problem,
	readJson,
	refuseNonJson
} from '#lib/server/api-response.ts';
import {
	addedThenDeletedProblem,
	keyReusedProblem,
	readIdempotencyKey
} from '#lib/server/idempotency.ts';
import { flightConflictProblem, ticketJson } from '#lib/server/ticket-api.ts';
import { createTicket, createTicketWithKey, getTicket, listTickets } from '#lib/server/tickets.ts';
import type { RequestHandler } from './$types';

export const prerender = false;

export const GET: RequestHandler = api(async () => {
	return json((await listTickets(env.DB)).map(ticketJson));
});

export const POST: RequestHandler = api(async ({ request }) => {
	const refused = refuseNonJson(request);
	if (refused) return refused;

	const keyHeader = readIdempotencyKey(request);
	if (!keyHeader.ok) return keyHeader.response;

	const read = await readJson(request);
	if (!read.ok) return read.response;

	const parsed = parseTicketJson(read.body);
	if (!parsed.ok) return problem(400, parsed.detail, { errors: parsed.errors });

	const added =
		keyHeader.key === null
			? await createTicket(env.DB, parsed.value)
			: await createTicketWithKey(env.DB, parsed.value, keyHeader.key);
	if (added.kind === 'conflict') return flightConflictProblem(added.conflicts);
	if (added.kind === 'mismatch') return keyReusedProblem();
	const ticket = await getTicket(env.DB, added.id);
	if (ticket === null) {
		if (added.kind === 'repeat') return addedThenDeletedProblem();
		throw new Error('A ticket that was just created cannot be read.');
	}
	return json(ticketJson(ticket), { status: 201, headers: { location: ticketPath(added.id) } });
});

// HEAD is answered with the GET handler, so it is allowed too.
export const fallback = methodNotAllowed(['GET', 'HEAD', 'POST']);
