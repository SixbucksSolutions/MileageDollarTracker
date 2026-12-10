// Every path under `/api/` that no endpoint serves, for every method: 404 as problem JSON. That
// covers a version the app does not serve, a retired one such as `2026-12-09` or `2026-12-10`
// included, a resource it does not have and `/api/` itself.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - SvelteKit ranks a route with static segments above one with a rest parameter, so the
//   endpoints under `api/<API_VERSION>/` win over this one. The unit tests call the handlers
//   directly and do not go through SvelteKit's routing, so the ranking was checked against
//   `vite dev` with `curl`: the flight and PQP activity paths answer from their endpoints and every
//   other `/api/...` path from this route.
// - This route MUST NOT be prerendered.
import { API_VERSION } from '#lib/api.ts';
import { api, problem } from '#lib/server/api-response.ts';
import type { RequestHandler } from './$types';

export const prerender = false;

export const fallback: RequestHandler = api(({ params }) => {
	const [version] = params.rest.split('/');
	return problem(
		404,
		version === API_VERSION
			? 'There is no such resource in this version of the API.'
			: 'The API has no such version.'
	);
});
