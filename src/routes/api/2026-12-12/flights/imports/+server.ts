// The bulk import of the current API version: `POST` saves a list of flights and PQP activity rows
// and corrects saved flights' PQP and PQF, all or none.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - This route MUST NOT be prerendered, because it reads personal data.
// - The body is `{ "flights": [ ... ], "activity": [ ... ], "updates": [ ... ] }`, each flight in
//   the shape a `POST` to the flight collection takes, each activity row in the shape a `POST` to
//   the PQP activity collection takes, and each update a correction of a saved flight's PQP and
//   PQF, and `src/lib/flight-import.ts` reads it. `activity` and `updates` are optional, so a body
//   that was valid before either existed still is, and the API keeps its date.
// - It MUST save every item or none. Every item is checked first, and the flights, the updates and
//   the activity rows are written in one D1 batch only when every one passes, none is a duplicate
//   and no update is stale.
// - The order of the checks is: the method, then the body's media type (415), then the size of the
//   body (413 over `MAX_IMPORT_BODY_BYTES`), then whether it is JSON and an import (400), then the
//   number of items (413 over `MAX_IMPORT_ITEMS`), then each item (400, listing each failing
//   flight's index and field errors under `invalid`, each failing activity row's under
//   `invalidActivity` and each failing update's under `invalidUpdates`), then duplicates and stale
//   updates (409, listing each flight that repeats a saved flight or an earlier flight of the body
//   under `duplicates`, each activity row that is a duplicate of a saved row by the rule for copies
//   under `activityDuplicates`, and each update whose flight is gone or no longer has its
//   `previousPqp` and `previousPqf` under `updateConflicts`, with its index and id), then the write.
//   A 201 answers `{ "flights": [ ... ], "activity": [ ... ], "updates": [ ... ] }`, the saved
//   items with their ids and the corrected flights, each list in the order sent.
// - Activity rows follow the rule for copies in `src/lib/server/pqp-activity.ts` (card #64): copies
//   of one key in the body are each saved, and the import is refused when the database holds more
//   rows of a key than the copies' `savedCopies`. A flight that repeats an earlier flight of the
//   body is still a duplicate, because one flight cannot be flown twice.
// - Updates follow the rule for corrections in `src/lib/server/flights.ts` (card #66).
// - The checks before the write and the write are separate requests to D1, so the write checks
//   again in the same transaction; see `importFlights`, `prepareFlightUpdates`'s guard and
//   `preparePqpActivityImport`'s guard.
import { env } from 'cloudflare:workers';
import {
	IMPORT_MESSAGES,
	MAX_IMPORT_BODY_BYTES,
	findRepeats,
	parseImportJson,
	type ImportActivity,
	type ImportUpdate,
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
import {
	findSavedDuplicates,
	findUpdateConflicts,
	importFlights,
	prepareFlightUpdates,
	readFlightsByIds,
	type UpdateConflict
} from '#lib/server/flights.ts';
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
	activitySaved?: readonly { index: number; savedId: string }[];
	updateConflicts?: readonly UpdateConflict[];
}

/** True when any list of the conflicts has an entry. */
function anyConflict(found: Conflicts): boolean {
	return [found.repeats, found.saved, found.activitySaved, found.updateConflicts].some(
		(list) => list !== undefined && list.length > 0
	);
}

/** The 409, listing the duplicate flights, the duplicate activity rows and the stale updates. */
function conflict(found: Conflicts): Response {
	const duplicates = duplicatesOf(found.repeats ?? [], found.saved ?? []);
	const activityDuplicates = duplicatesOf([], found.activitySaved ?? []);
	const updateConflicts = [...(found.updateConflicts ?? [])];
	let detail: string;
	if (updateConflicts.length === 0) {
		detail =
			activityDuplicates.length === 0 ? IMPORT_MESSAGES.duplicates : IMPORT_MESSAGES.duplicateItems;
	} else {
		detail =
			duplicates.length + activityDuplicates.length === 0
				? IMPORT_MESSAGES.updateConflicts
				: IMPORT_MESSAGES.conflicts;
	}
	return problem(409, detail, {
		extensions: { duplicates, activityDuplicates, updateConflicts }
	});
}

/**
 * Looks again for what can fail the write's guards once the checks before it passed: an activity
 * row or a stale update. A duplicate flight is found by `importFlights` itself.
 */
async function lookAgain(
	db: D1Database,
	activity: readonly ImportActivity[],
	updates: readonly ImportUpdate[]
): Promise<Conflicts> {
	return {
		activitySaved: await findSavedActivityDuplicates(db, activity),
		updateConflicts: await findUpdateConflicts(db, updates)
	};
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
				extensions: {
					invalid: parsed.invalid,
					invalidActivity: parsed.invalidActivity,
					invalidUpdates: parsed.invalidUpdates
				}
			});
		}
		return problem(400, parsed.detail, { errors: parsed.errors });
	}
	const { flights, activity, updates } = parsed;

	const found: Conflicts = {
		repeats: findRepeats(flights),
		saved: await findSavedDuplicates(env.DB, flights),
		...(await lookAgain(env.DB, activity, updates))
	};
	if (anyConflict(found)) return conflict(found);

	const prepared = preparePqpActivityImport(env.DB, activity, { guard: true });
	const extra = [...prepareFlightUpdates(env.DB, updates), ...prepared.statements];
	let result: Awaited<ReturnType<typeof importFlights>>;
	try {
		result = await importFlights(env.DB, flights, extra);
	} catch (error) {
		// A row saved, or a flight changed, since the checks above makes a guard fail; anything else
		// is thrown.
		const again = await lookAgain(env.DB, activity, updates);
		if (anyConflict(again)) return conflict(again);
		throw error;
	}
	if (!result.ok) {
		return conflict({ saved: result.duplicates, ...(await lookAgain(env.DB, activity, updates)) });
	}
	const saved = await readPqpActivityByIds(env.DB, prepared.ids);
	const corrected = await readFlightsByIds(
		env.DB,
		updates.map((update) => update.id)
	);
	return json(
		{
			flights: result.flights.map(flightJson),
			activity: saved.map(pqpActivityJson),
			updates: corrected.map(flightJson)
		},
		{ status: 201 }
	);
});

export const fallback = methodNotAllowed(['POST']);
