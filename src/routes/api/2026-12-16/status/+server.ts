// The status read of the current API version: `GET` answers the schema version, the Worker's time
// and the state of the latest backup. It is read-only. See `src/lib/server/status.ts` for the
// contract.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - This route MUST NOT be prerendered, because it is read on every request, behind the Access
//   token check.
// - Its path MUST NOT be in `EXPORT_PATHS` in `src/lib/api.ts`, so that the export's service token
//   is refused on it.
// - Every method but `GET` and `HEAD` is answered with 405 and an `Allow` header.
import { env } from 'cloudflare:workers';
import { api, json, methodNotAllowed } from '#lib/server/api-response.ts';
import { readStatus } from '#lib/server/status.ts';
import type { RequestHandler } from './$types';

export const prerender = false;

export const GET: RequestHandler = api(async () => {
	return json(await readStatus(env.DB, env.BACKUPS, new Date()));
});

// HEAD is answered with the GET handler, so it is allowed too.
export const fallback = methodNotAllowed(['GET', 'HEAD']);
