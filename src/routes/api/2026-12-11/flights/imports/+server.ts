// The bulk import of the current API version: `POST` saves a list of flights, all or none.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - This route MUST NOT be prerendered, because it reads personal data.
// - The body is `{ "flights": [ ... ] }`, each flight in the shape a `POST` to the flight
//   collection takes, and `src/lib/flight-import.ts` reads it.
// - It MUST save every flight or none. Every flight is checked first, and the flights are saved in
//   one D1 batch only when every one passes and none is a duplicate.
// - The order of the checks is: the method, then the body's media type (415), then the size of the
//   body (413 over `MAX_IMPORT_BODY_BYTES`), then whether it is JSON and an import (400), then the
//   number of flights (413 over `MAX_IMPORT_FLIGHTS`), then each flight (400, listing each failing
//   flight's index and field errors), then duplicates within the body and in the database (409,
//   listing each duplicate's index), then the write. A 201 answers `{ "flights": [ ... ] }`, the
//   saved flights with their ids, in the order sent.
// - The duplicate check before the write and the write are separate requests to D1, so the write
//   checks again as it inserts, in the same transaction; see `importFlights`.
import { env } from 'cloudflare:workers';
import {
	IMPORT_MESSAGES,
	MAX_IMPORT_BODY_BYTES,
	findRepeats,
	parseImportJson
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
import { findSavedDuplicates, importFlights, type SavedDuplicate } from '#lib/server/flights.ts';
import type { RequestHandler } from './$types';

export const prerender = false;

/** One flight of the import that is a duplicate, as the 409 lists it. */
interface Duplicate {
	index: number;
	/** The index of the earlier flight of the same import that this one repeats. */
	duplicateOf?: number;
	/** The id of the saved flight that this one repeats. */
	savedId?: string;
}

/** The 409, with one entry per duplicate flight, in the import's order. */
function conflict(
	repeats: readonly { index: number; duplicateOf: number }[],
	saved: readonly SavedDuplicate[]
): Response {
	const byIndex = new Map<number, Duplicate>();
	for (const { index, duplicateOf } of repeats) byIndex.set(index, { index, duplicateOf });
	for (const { index, savedId } of saved) {
		byIndex.set(index, { ...(byIndex.get(index) ?? { index }), savedId });
	}
	const duplicates = [...byIndex.values()].sort((a, b) => a.index - b.index);
	return problem(409, IMPORT_MESSAGES.duplicates, { extensions: { duplicates } });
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
			return problem(400, parsed.detail, { extensions: { invalid: parsed.invalid } });
		}
		return problem(400, parsed.detail, { errors: parsed.errors });
	}

	const repeats = findRepeats(parsed.flights);
	const saved = await findSavedDuplicates(env.DB, parsed.flights);
	if (repeats.length > 0 || saved.length > 0) return conflict(repeats, saved);

	const result = await importFlights(env.DB, parsed.flights);
	if (!result.ok) return conflict([], result.duplicates);
	return json({ flights: result.flights.map(flightJson) }, { status: 201 });
});

export const fallback = methodNotAllowed(['POST']);
