// Every path under `/api/` that no endpoint serves, for every method: 404 as problem JSON. That
// covers a version the app does not serve, a retired one such as `2026-12-09`, `2026-12-10`,
// `2026-12-11` or `2026-12-12` included, a resource it does not have and `/api/` itself.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - SvelteKit ranks a route with static segments above one with a rest parameter, so the
//   endpoints under `api/<API_VERSION>/` win over this one. The unit tests call the handlers
//   directly and do not go through SvelteKit's routing, so the ranking was checked against
//   `vite dev` with `curl`: the flight and PQP activity paths answer from their endpoints and every
//   other `/api/...` path from this route.
// - This route MUST NOT be prerendered.
// - The 404 for an unserved version carries the problem `type` `UNSERVED_VERSION_TYPE`, which MUST
//   stay on it for every date the app serves later, so that a tab opened before a deploy can tell
//   it from a 404 for a missing row.
import { API_VERSION, UNSERVED_VERSION_TYPE } from '#lib/api.ts';
import { api, problem } from '#lib/server/api-response.ts';
import type { RequestHandler } from './$types';

export const prerender = false;

// A first segment shaped like an API date is a version the app does not serve, and gets the `type`
// that the browser's clients read. Any other first segment, such as `flights` or none, is not a
// version at all and is a plain 404 as before.
const DATE_SHAPED = /^\d{4}-\d{2}-\d{2}$/;

export const fallback: RequestHandler = api(({ params }) => {
	const [version] = params.rest.split('/');
	if (version === API_VERSION) {
		return problem(404, 'There is no such resource in this version of the API.');
	}
	return problem(404, 'The API has no such version.', {
		...(DATE_SHAPED.test(version ?? '') ? { type: UNSERVED_VERSION_TYPE } : {})
	});
});
