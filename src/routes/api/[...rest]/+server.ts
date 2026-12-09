// Every path under `/api/` that no endpoint serves, for every method: 404 as problem JSON. That
// covers a version the app does not serve, a resource it does not have and `/api/` itself.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - SvelteKit ranks a route with static segments above one with a rest parameter, so the
//   endpoints under `api/2026-12-09/` win over this one, and a test checks it.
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
