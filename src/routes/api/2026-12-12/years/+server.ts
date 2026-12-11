// The years collection of the current API version: `GET` lists every activity year's totals and
// standing, newest year first. It is read-only.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - This route MUST NOT be prerendered, because it reads personal data.
// - A year is listed when it has a flight, a PQP activity row or an entry in
//   `src/lib/qualification-years.json`. A year's JSON is `yearReportJson` in
//   `src/lib/server/years.ts`, and today is the date in UTC, as that file says.
// - Every method but `GET` and `HEAD` is answered with 405 and an `Allow` header.
import { env } from 'cloudflare:workers';
import { api, json, methodNotAllowed } from '#lib/server/api-response.ts';
import { listYearReports, yearReportJson } from '#lib/server/years.ts';
import type { RequestHandler } from './$types';

export const prerender = false;

export const GET: RequestHandler = api(async () => {
	return json((await listYearReports(env.DB)).map(yearReportJson));
});

// HEAD is answered with the GET handler, so it is allowed too.
export const fallback = methodNotAllowed(['GET', 'HEAD']);
