// The import page's reads: every saved flight and every saved PQP activity row, from the API, in the
// form the preview's duplicate checks take (card #102).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - The preview MUST see every saved flight and every saved activity row, because one left out
//   would preview as new and the server's 409 would then refuse the whole import. So a list that
//   does not have the API's shape MUST fail the read, through `readJson`'s `parse`, and MUST NOT
//   drop the rows it cannot read.
// - The saved flights MUST keep the order of `GET .../flights`, newest departure date first, then
//   the most recently saved first, which is the order of `listFlights` that the page's server load
//   gave before card #102. A changed flight corrects the first saved flight of its key in the order
//   given, so a different order could pick a different flight.
// - The saved activity MUST be oldest first, because the preview names a copy's saved row by its
//   position among its key's saved rows in the order given, and the server's 409 numbers them oldest
//   first. `GET .../pqp-activity` lists the rows newest first, and the contract makes that exactly
//   the reverse of `listPqpActivityOldestFirst`, so the list is reversed here.
// - The API sends an activity row's PQP as a number with at most one decimal place, and the
//   preview keys a row on its PQP in tenths, so the PQP MUST become `Math.round(pqp * 10)`, which
//   is exactly the stored tenths.
// - This file MUST stay usable from the browser, so it MUST NOT import anything from
//   `src/lib/server/`.
import { flightsPath, pqpActivityPath } from './api.ts';
import { readJson, type ApiFetch } from './api-client.ts';
import type { SavedActivityKey, SavedFlightKey } from './import-preview.ts';

/** What the import page's load gives the preview. */
export interface ImportReads {
	/** Every saved flight's key, PQP and PQF, in the API's order. */
	saved: SavedFlightKey[];
	/** Every saved activity row's id and duplicate key, oldest first. */
	savedActivity: SavedActivityKey[];
}

/** Throws unless the value is an object that is not an array, and returns its fields. */
function objectOf(value: unknown, what: string): Record<string, unknown> {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) {
		throw new Error(`${what} is not an object.`);
	}
	return value as Record<string, unknown>;
}

/** Throws unless the value is an array, and returns it. */
function arrayOf(value: unknown, what: string): unknown[] {
	if (!Array.isArray(value)) throw new Error(`${what} is not a list.`);
	return value;
}

function stringOf(fields: Record<string, unknown>, name: string): string {
	const value = fields[name];
	if (typeof value !== 'string') throw new Error(`The field ${name} is not a string.`);
	return value;
}

function numberOf(fields: Record<string, unknown>, name: string): number {
	const value = fields[name];
	if (typeof value !== 'number' || !Number.isFinite(value)) {
		throw new Error(`The field ${name} is not a number.`);
	}
	return value;
}

/**
 * Reads the body of `GET .../flights` as the saved flights' keys, PQP and PQF, in the order the API
 * gives. Throws when the body is not a list of flights.
 */
export function savedFlightsOf(body: unknown): SavedFlightKey[] {
	return arrayOf(body, 'The flight list').map((item) => {
		const fields = objectOf(item, 'A flight');
		const flightNumber = fields.flightNumber;
		if (
			flightNumber !== null &&
			(typeof flightNumber !== 'number' || !Number.isFinite(flightNumber))
		) {
			throw new Error('The field flightNumber is not a number or null.');
		}
		if (typeof fields.pqf !== 'boolean') throw new Error('The field pqf is not a boolean.');
		return {
			id: stringOf(fields, 'id'),
			departureDate: stringOf(fields, 'departureDate'),
			flightNumber,
			origin: stringOf(fields, 'origin'),
			destination: stringOf(fields, 'destination'),
			pqp: numberOf(fields, 'pqp'),
			pqf: fields.pqf
		};
	});
}

/**
 * Reads the body of `GET .../pqp-activity`, which is newest first, as the saved activity rows' ids
 * and duplicate keys, oldest first, with the PQP in tenths. Throws when the body is not a list of
 * activity rows.
 */
export function savedActivityOldestFirstOf(body: unknown): SavedActivityKey[] {
	return arrayOf(body, 'The PQP activity list')
		.map((item) => {
			const fields = objectOf(item, 'A PQP activity row');
			return {
				id: stringOf(fields, 'id'),
				activityDate: stringOf(fields, 'activityDate'),
				description: stringOf(fields, 'description'),
				pqpTenths: Math.round(numberOf(fields, 'pqp') * 10)
			};
		})
		.reverse();
}

/**
 * Reads every saved flight and every saved activity row through the API, for the import page's
 * universal `load`, with the `fetch` SvelteKit gives it. A failed read throws SvelteKit's `error`,
 * as `readJson` says, and the caller MUST NOT catch it.
 */
export async function readImportKeys(fetchFn: ApiFetch): Promise<ImportReads> {
	const [saved, savedActivity] = await Promise.all([
		readJson(fetchFn, flightsPath(), { parse: savedFlightsOf }),
		readJson(fetchFn, pqpActivityPath(), { parse: savedActivityOldestFirstOf })
	]);
	return { saved, savedActivity };
}
