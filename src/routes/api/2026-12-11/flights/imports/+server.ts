// The bulk import of the current API version: `POST` saves a list of flights and PQP activity rows,
// all or none.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - This route MUST NOT be prerendered, because it reads personal data.
// - The body is `{ "flights": [ ... ], "activity": [ ... ] }`, each flight in the shape a `POST` to
//   the flight collection takes and each activity row in the shape a `POST` to the PQP activity
//   collection takes, and `src/lib/flight-import.ts` reads it. `activity` is optional, so a body
//   that was valid before it existed still is, and the API keeps its date.
// - It MUST save every item or none. Every item is checked first, and the flights and the activity
//   rows are saved in one D1 batch only when every one passes and none is a duplicate.
// - The order of the checks is: the method, then the body's media type (415), then the size of the
//   body (413 over `MAX_IMPORT_BODY_BYTES`), then whether it is JSON and an import (400), then the
//   number of items (413 over `MAX_IMPORT_ITEMS`), then each item (400, listing each failing
//   flight's index and field errors under `invalid` and each failing activity row's under
//   `invalidActivity`), then duplicates within the body and in the database (409, listing each
//   duplicate flight's index under `duplicates` and each duplicate activity row's under
//   `activityDuplicates`), then the write. A 201 answers `{ "flights": [ ... ], "activity": [ ... ] }`,
//   the saved items with their ids, each list in the order sent.
// - The duplicate check before the write and the write are separate requests to D1, so the write
//   checks again as it inserts, in the same transaction; see `importFlights` and
//   `preparePqpActivityImport`.
import { env } from 'cloudflare:workers';
import {
	IMPORT_MESSAGES,
	MAX_IMPORT_BODY_BYTES,
	findActivityRepeats,
	findRepeats,
	parseImportJson,
	type RepeatedImportItem
} from '#lib/flight-import.ts';
import {
	api,
	json,
	methodNotAllowed,
	problem,
	readJson,
	refuseNonJson
} from '#lib/server/api-response.ts';
import { flightJson } from '#lib/server/flight-api.ts';
import { findSavedDuplicates, importFlights } from '#lib/server/flights.ts';
import {
	findSavedActivityDuplicates,
	preparePqpActivityImport,
	readPqpActivityByIds
} from '#lib/server/pqp-activity.ts';
import { pqpActivityJson } from '#lib/server/pqp-activity-api.ts';
import type { RequestHandler } from './$types';

export const prerender = false;

/** One item of the import that is a duplicate, as the 409 lists it. */
interface Duplicate {
	index: number;
	/** The index of the earlier item of the same list that this one repeats. */
	duplicateOf?: number;
	/** The id of the saved item that this one repeats. */
	savedId?: string;
}

/** One entry per duplicate item of a list, in the list's order. */
function duplicatesOf(
	repeats: readonly RepeatedImportItem[],
	saved: readonly { index: number; savedId: string }[]
): Duplicate[] {
	const byIndex = new Map<number, Duplicate>();
	for (const { index, duplicateOf } of repeats) byIndex.set(index, { index, duplicateOf });
	for (const { index, savedId } of saved) {
		byIndex.set(index, { ...(byIndex.get(index) ?? { index }), savedId });
	}
	return [...byIndex.values()].sort((a, b) => a.index - b.index);
}

interface Conflicts {
	repeats?: readonly RepeatedImportItem[];
	saved?: readonly { index: number; savedId: string }[];
	activityRepeats?: readonly RepeatedImportItem[];
	activitySaved?: readonly { index: number; savedId: string }[];
}

/** The 409, listing the duplicate flights and the duplicate activity rows. */
function conflict(found: Conflicts): Response {
	const duplicates = duplicatesOf(found.repeats ?? [], found.saved ?? []);
	const activityDuplicates = duplicatesOf(found.activityRepeats ?? [], found.activitySaved ?? []);
	const detail =
		activityDuplicates.length === 0 ? IMPORT_MESSAGES.duplicates : IMPORT_MESSAGES.duplicateItems;
	return problem(409, detail, { extensions: { duplicates, activityDuplicates } });
}

export const POST: RequestHandler = api(async ({ request }) => {
	const refused = refuseNonJson(request);
	if (refused) return refused;

	const read = await readJson(request, MAX_IMPORT_BODY_BYTES);
	if (!read.ok) return read.response;

	const parsed = parseImportJson(read.body);
	if (!parsed.ok) {
		if (parsed.status === 413) return problem(413, parsed.detail);
		if ('invalid' in parsed) {
			return problem(400, parsed.detail, {
				extensions: { invalid: parsed.invalid, invalidActivity: parsed.invalidActivity }
			});
		}
		return problem(400, parsed.detail, { errors: parsed.errors });
	}
	const { flights, activity } = parsed;

	const found: Conflicts = {
		repeats: findRepeats(flights),
		saved: await findSavedDuplicates(env.DB, flights),
		activityRepeats: findActivityRepeats(activity),
		activitySaved: await findSavedActivityDuplicates(env.DB, activity)
	};
	const lists = [found.repeats, found.saved, found.activityRepeats, found.activitySaved];
	if (lists.some((list) => list !== undefined && list.length > 0)) return conflict(found);

	const prepared = preparePqpActivityImport(env.DB, activity, { refuseSaved: true });
	let result: Awaited<ReturnType<typeof importFlights>>;
	try {
		result = await importFlights(env.DB, flights, prepared.statements);
	} catch (error) {
		// A row saved since the check above makes the guarded insert fail; anything else is thrown.
		const activitySaved = await findSavedActivityDuplicates(env.DB, activity);
		if (activitySaved.length > 0) return conflict({ activitySaved });
		throw error;
	}
	if (!result.ok) {
		const activitySaved = await findSavedActivityDuplicates(env.DB, activity);
		return conflict({ saved: result.duplicates, activitySaved });
	}
	const saved = await readPqpActivityByIds(env.DB, prepared.ids);
	return json(
		{ flights: result.flights.map(flightJson), activity: saved.map(pqpActivityJson) },
		{ status: 201 }
	);
});

export const fallback = methodNotAllowed(['POST']);
