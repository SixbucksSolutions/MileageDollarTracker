// The PQP activity's CSV export of the current API version: `GET` answers every PQP activity row as
// CSV, in the order of `GET .../pqp-activity`, as a file to save. It is read-only. See
// `src/lib/export-csv.ts` for the format.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - This route MUST NOT be prerendered, because it reads personal data. A prerendered answer is
//   served before the Worker checks the Access token.
// - Its path is in `EXPORT_PATHS` in `src/lib/api.ts`, and MUST stay there.
// - Every method but `GET` and `HEAD` is answered with 405 and an `Allow` header.
import { env } from 'cloudflare:workers';
import { api, methodNotAllowed } from '#lib/server/api-response.ts';
import { pqpActivityCsvResponse } from '#lib/server/export.ts';
import type { RequestHandler } from './$types';

export const prerender = false;

export const GET: RequestHandler = api(() => pqpActivityCsvResponse(env.DB, new Date()));

// HEAD is answered with the GET handler, so it is allowed too.
export const fallback = methodNotAllowed(['GET', 'HEAD']);
