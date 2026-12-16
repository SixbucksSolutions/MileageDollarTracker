// What the PQP activity pages' universal loads read from the API, and how they read it.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - A load MUST read through `readJson`, with the `fetch` SvelteKit gives the load and a path built
//   by `api.ts`, and MUST NOT catch what it throws, so that a failure reaches the error page.
// - The API sends PQP as a JSON number of PQP with at most one decimal place, and the pages hold it
//   as a whole number of tenths, as `activity-display.ts` formats it. The one conversion is
//   `pqpToTenths` in `pqp-activity-rules.ts`, which rounds `pqp * 10` and refuses a number whose
//   tenths do not give it back exactly, and this file MUST NOT convert any other way. A body it
//   refuses is read as unexpected.
// - The API sends the PQF as the JSON number 0 or 1, and the pages hold it as a boolean.
// - A row with no boolean `annualRecurring` MUST be read as unexpected, not as unmarked, because the
//   edit form sends back the mark it was given and would clear a saved one.
// - This file MUST stay usable from both the client and the server, so it MUST NOT import anything
//   from `src/lib/server/`, and it MUST NOT import `airports.ts` or `flight-rules.ts`.
import type { SavedActivityFields } from './activity-display.ts';
import { readJson, type ApiFetch } from './api-client.ts';
import { pqpActivityItemPath, pqpActivityPath } from './api.ts';
import { pqpToTenths } from './pqp-activity-rules.ts';

/**
 * The message for a row that is not there. It is the API's own message for a 404, which is
 * `PQP_ACTIVITY_NOT_FOUND` in `src/lib/server/pqp-activity-id.ts`; a test checks that the two are
 * equal, because this file cannot import that one.
 */
export const ACTIVITY_NOT_FOUND = 'PQP activity not found.';

/** A saved PQP activity row as the pages hold it: its id and its fields, with PQP in tenths. */
export type ActivityRow = SavedActivityFields & { id: string };

/** Reads one row of the API's JSON, and throws an `Error` when it is not a row. */
export function activityFromJson(body: unknown): ActivityRow {
	if (typeof body !== 'object' || body === null || Array.isArray(body)) {
		throw new Error('A PQP activity row is not an object.');
	}
	const { id, activityDate, description, pqp, pqf, annualRecurring } = body as Record<
		string,
		unknown
	>;
	if (typeof id !== 'string') throw new Error('A PQP activity row has no id.');
	if (typeof activityDate !== 'string') throw new Error('A PQP activity row has no date.');
	if (typeof description !== 'string') throw new Error('A PQP activity row has no description.');
	if (typeof pqp !== 'number') throw new Error('A PQP activity row has no PQP.');
	if (pqf !== 0 && pqf !== 1) throw new Error('A PQP activity row has no PQF of 0 or 1.');
	if (typeof annualRecurring !== 'boolean') {
		throw new Error('A PQP activity row does not say whether it is annual recurring.');
	}
	const pqpTenths = pqpToTenths(pqp);
	if (pqpTenths === null) throw new Error('A PQP activity row has a PQP that is not in tenths.');
	return { id, activityDate, description, pqpTenths, pqf: pqf === 1, annualRecurring };
}

/** Reads the API's list of rows, and throws an `Error` when it is not a list of rows. */
export function activityListFromJson(body: unknown): ActivityRow[] {
	if (!Array.isArray(body)) throw new Error('The PQP activity list is not an array.');
	return body.map(activityFromJson);
}

/**
 * Reads every PQP activity row, in the order the API gives: newest activity date first, then the
 * most recently saved first. That order is part of the API's contract, so a page MUST NOT sort.
 */
export function readActivityList(fetchFn: ApiFetch): Promise<ActivityRow[]> {
	return readJson(fetchFn, pqpActivityPath(), { parse: activityListFromJson });
}

/** Reads one PQP activity row, with a 404 for a row that is not there. */
export function readActivity(fetchFn: ApiFetch, id: string): Promise<ActivityRow> {
	return readJson(fetchFn, pqpActivityItemPath(id), {
		notFound: ACTIVITY_NOT_FOUND,
		parse: activityFromJson
	});
}
