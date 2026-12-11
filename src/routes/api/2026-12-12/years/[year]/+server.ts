// One activity year of the current API version: `GET` reads its totals and standing. It is
// read-only.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - This route MUST NOT be prerendered, because it reads personal data.
// - The year is four digits, such as `2099`; any other text is answered with 404, as a malformed
//   id is. A year with no flight, no PQP activity row and no entry in
//   `src/lib/qualification-years.json` is answered with 404 too.
// - A year's JSON is `yearReportJson` in `src/lib/server/years.ts`, the same as one entry of the
//   collection, and today is the date in UTC, as that file says.
// - Every method but `GET` and `HEAD` is answered with 405 and an `Allow` header.
import { env } from 'cloudflare:workers';
import { api, json, methodNotAllowed, problem } from '#lib/server/api-response.ts';
import { getYearReport, yearReportJson } from '#lib/server/years.ts';
import type { RequestHandler } from './$types';

export const prerender = false;

const YEAR_NOT_FOUND = 'Year not found.';

export const GET: RequestHandler = api(async ({ params }) => {
	if (!/^\d{4}$/.test(params.year)) return problem(404, YEAR_NOT_FOUND);
	const report = await getYearReport(env.DB, Number(params.year));
	if (report === null) return problem(404, YEAR_NOT_FOUND);
	return json(yearReportJson(report));
});

// HEAD is answered with the GET handler, so it is allowed too.
export const fallback = methodNotAllowed(['GET', 'HEAD']);
