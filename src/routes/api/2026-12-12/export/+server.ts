// The JSON export of the current API version: `GET` answers every flight and every PQP activity row,
// with the API version, the schema version and the time of the export, as a file to save. It is
// read-only. See `src/lib/server/export.ts` for the contract.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - This route MUST NOT be prerendered, because it reads personal data. A prerendered answer is
//   served before the Worker checks the Access token.
// - Its path is in `EXPORT_PATHS` in `src/lib/api.ts`, and MUST stay there.
// - Every method but `GET` and `HEAD` is answered with 405 and an `Allow` header.
import { env } from 'cloudflare:workers';
import { api, methodNotAllowed } from '#lib/server/api-response.ts';
import { exportJsonResponse } from '#lib/server/export.ts';
import type { RequestHandler } from './$types';

export const prerender = false;

export const GET: RequestHandler = api(() => exportJsonResponse(env.DB, new Date()));

// HEAD is answered with the GET handler, so it is allowed too.
export const fallback = methodNotAllowed(['GET', 'HEAD']);
