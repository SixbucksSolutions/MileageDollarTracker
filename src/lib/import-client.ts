// The import page's Save: one `POST` of every new flight, every correction of a saved flight's PQP
// and PQF, and every new PQP activity row to the bulk import, and what its answer means for the
// person.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - Save MUST send every new flight, every changed flight and every new activity row in one
//   request to `importsPath()`, and nothing else from the file. Each activity row carries its
//   `savedCopies` from the preview, the number of saved rows of its key that the preview counted,
//   so that the server refuses the import if more have been saved since (card #64). Each changed
//   flight is sent as an update of the saved flight it matched, with the file's PQP and PQF and,
//   as `previousPqp` and `previousPqf`, the saved values the preview saw, so that the server
//   refuses the import if the flight's PQP or PQF has changed, or the flight has been deleted,
//   since (card #66). The import is all or nothing on the server, so a refusal saves nothing.
// - A function here takes the `fetch` to use and never throws, as in `flight-client.ts`: a
//   network failure, an error answer and an answer the app does not understand are each a result
//   with a message to show.
// - A 400 or 409 that lists flights, activity rows or updates by their index in the body MUST name
//   them by their line in the file, because the person sees lines and not indexes.
// - A redirect is not followed, so that an expired sign-in is seen as one.
// - Save MUST be ignored while an earlier one is in flight, and the flag MUST stay set until the
//   page has gone on to the flight list, with the guard from `flight-client.ts`.
// - This file MUST stay usable from both the client and the server, so it MUST NOT import anything
//   from `src/lib/server/`.
import { importsPath } from './api.ts';
import { CLIENT_MESSAGES, createGuard, type FlightFetch } from './flight-client.ts';
import { importActivityJson, MAX_IMPORT_ITEMS } from './flight-import.ts';
import {
	ACTIVITY_FIELD_LABELS,
	FIELD_LABELS,
	type ChangedFlight,
	type PreviewActivity,
	type PreviewFlight
} from './import-preview.ts';

/** The most rows one message names, so that a long refusal stays readable. */
export const MAX_NAMED_LINES = 20;

/** The messages that are the import's own. The others are `CLIENT_MESSAGES`. */
export const IMPORT_CLIENT_MESSAGES = {
	network:
		'Could not reach the server, so the rows may already have been saved. Reload the page and choose the file again: a row that was saved shows as a duplicate. If the connection is fine, reloading also signs you in again.',
	tooLarge: `The import is too large for the server to accept, so nothing was saved. An import holds at most ${MAX_IMPORT_ITEMS} new flights, corrections and PQP activity rows in all.`,
	invalid: (list: string) => `The server refused some rows, so nothing was saved. ${list}`,
	duplicates: (list: string) =>
		`Some rows are already saved, so nothing was saved. ${list} Reload the page and choose the file again to see the current preview.`,
	changed: (list: string) =>
		`The PQP or PQF of some saved flights changed, or the flights were deleted, after the preview was made, so nothing was saved. ${list} Reload the page and choose the file again to see the current preview.`,
	saved:
		'The rows were saved, but the flight list did not open. Open the flight list from the link on this page.'
} as const;

/** What Save sends: the preview's new flights, changed flights and new activity rows. */
export interface ImportItems {
	flights: readonly PreviewFlight[];
	/** The changed flights, each sent as an update of the saved flight it matched. */
	updates: readonly ChangedFlight[];
	activity: readonly PreviewActivity[];
}

/** The names of an update's fields in a 400, as a person reads them. */
export const UPDATE_FIELD_LABELS: Record<string, string> = {
	id: 'Saved flight',
	pqp: 'PQP',
	pqf: 'PQF',
	previousPqp: 'Saved PQP',
	previousPqf: 'Saved PQF'
};

/** What a Save came to. */
export type ImportResult = { status: 'ok' } | { status: 'failed'; message: string };

/** Reads a problem JSON answer's body as an object, or returns null for an answer that is not one. */
async function readProblem(response: Response): Promise<Record<string, unknown> | null> {
	const type = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
	if (type !== 'application/problem+json') return null;
	try {
		const body: unknown = await response.json();
		if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
		return body as Record<string, unknown>;
	} catch {
		return null;
	}
}

/** The entries of a problem's list, such as `invalid` or `duplicates`, that are objects. */
function entriesOf(value: unknown): Record<string, unknown>[] {
	if (!Array.isArray(value)) return [];
	return value.filter(
		(entry): entry is Record<string, unknown> =>
			typeof entry === 'object' && entry !== null && !Array.isArray(entry)
	);
}

/** One list of the body, flights or activity rows, as a refusal names its items. */
interface Kind {
	items: readonly { line: number }[];
	/** The name of an item whose line is not known, such as `A flight`. */
	unknown: string;
	/** The name of another item of the same list, for a repeat whose line is not known. */
	another: string;
	labels: Record<string, string>;
}

/** The line in the file of an index of the body, or null for an index the body does not have. */
function lineOf(kind: Kind, index: unknown): number | null {
	if (typeof index === 'number' && Number.isInteger(index) && kind.items[index] !== undefined) {
		return kind.items[index].line;
	}
	return null;
}

/** Names an index of the body by its line in the file. */
function lineName(kind: Kind, index: unknown): string {
	const line = lineOf(kind, index);
	return line === null ? kind.unknown : `Line ${line}`;
}

/** Joins sentences, naming at most `MAX_NAMED_LINES` of them and counting the rest. */
function joinNamed(sentences: string[]): string {
	const named = sentences.slice(0, MAX_NAMED_LINES);
	const rest = sentences.length - named.length;
	if (rest > 0) named.push(`And ${rest} more.`);
	return named.join(' ');
}

/** The sentences of a 400's list, each item by its line and its fields' messages. */
function invalidSentences(kind: Kind, invalid: Record<string, unknown>[]): string[] {
	return invalid.map((entry) => {
		const errors =
			typeof entry.errors === 'object' && entry.errors !== null && !Array.isArray(entry.errors)
				? Object.entries(entry.errors as Record<string, unknown>)
						.filter(([, message]) => typeof message === 'string')
						.map(([field, message]) => {
							const label = Object.hasOwn(kind.labels, field) ? kind.labels[field] : field;
							return `${label}: ${message as string}`;
						})
				: [];
		const detail = typeof entry.detail === 'string' ? entry.detail : '';
		const why = errors.length > 0 ? errors.join(' ') : detail || 'It is not valid.';
		return `${lineName(kind, entry.index)}: ${why}`;
	});
}

/** The sentences of a 409's list, each item by its line and what it repeats. */
function duplicateSentences(kind: Kind, duplicates: Record<string, unknown>[]): string[] {
	return duplicates.map((entry) => {
		const name = lineName(kind, entry.index);
		if (typeof entry.savedId === 'string') return `${name} is already saved.`;
		const earlier = lineOf(kind, entry.duplicateOf);
		return earlier === null
			? `${name} repeats ${kind.another}.`
			: `${name} repeats line ${earlier}.`;
	});
}

/** The sentences of a 409's `updateConflicts`, each by its line. */
function conflictSentences(kind: Kind, conflicts: Record<string, unknown>[]): string[] {
	return conflicts.map(
		(entry) =>
			`${lineName(kind, entry.index)}: the PQP or PQF of the saved flight it corrects changed, or the flight was deleted, after the preview was made.`
	);
}

/** True when the answer's `Content-Type` is `application/json`, with or without parameters. */
function isJson(response: Response): boolean {
	const type = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
	return type === 'application/json';
}

/** Turns the import's answer into a result. Only a 201 of JSON that followed no redirect is ok. */
async function resultOf(response: Response, items: ImportItems): Promise<ImportResult> {
	const { status } = response;
	if (response.type === 'opaqueredirect')
		return { status: 'failed', message: CLIENT_MESSAGES.refused };
	if (status === 201) {
		return !response.redirected && isJson(response)
			? { status: 'ok' }
			: { status: 'failed', message: CLIENT_MESSAGES.unexpected(status) };
	}
	if (status === 400 || status === 409) {
		const flights: Kind = {
			items: items.flights,
			unknown: 'A flight',
			another: 'another flight of the file',
			labels: FIELD_LABELS
		};
		const activity: Kind = {
			items: items.activity,
			unknown: 'A PQP activity row',
			another: 'another PQP activity row of the file',
			labels: ACTIVITY_FIELD_LABELS
		};
		const updates: Kind = {
			items: items.updates,
			unknown: 'A correction',
			another: 'another correction',
			labels: UPDATE_FIELD_LABELS
		};
		const problem = await readProblem(response);
		if (status === 400) {
			const sentences = [
				...invalidSentences(flights, entriesOf(problem?.invalid)),
				...invalidSentences(updates, entriesOf(problem?.invalidUpdates)),
				...invalidSentences(activity, entriesOf(problem?.invalidActivity))
			];
			if (sentences.length > 0) {
				return { status: 'failed', message: IMPORT_CLIENT_MESSAGES.invalid(joinNamed(sentences)) };
			}
		} else {
			const changed = conflictSentences(updates, entriesOf(problem?.updateConflicts));
			const sentences = [
				...duplicateSentences(flights, entriesOf(problem?.duplicates)),
				...changed,
				...duplicateSentences(activity, entriesOf(problem?.activityDuplicates))
			];
			if (sentences.length > 0) {
				const message =
					changed.length > 0 ? IMPORT_CLIENT_MESSAGES.changed : IMPORT_CLIENT_MESSAGES.duplicates;
				return { status: 'failed', message: message(joinNamed(sentences)) };
			}
		}
		const detail = typeof problem?.detail === 'string' ? problem.detail : undefined;
		return { status: 'failed', message: CLIENT_MESSAGES.badRequest(detail) };
	}
	if (status === 401 || status === 403)
		return { status: 'failed', message: CLIENT_MESSAGES.refused };
	if (status === 404) return { status: 'failed', message: CLIENT_MESSAGES.notServed };
	if (status === 413) return { status: 'failed', message: IMPORT_CLIENT_MESSAGES.tooLarge };
	if (status === 415) return { status: 'failed', message: CLIENT_MESSAGES.notAccepted };
	if (status >= 500) return { status: 'failed', message: CLIENT_MESSAGES.serverError };
	return { status: 'failed', message: CLIENT_MESSAGES.unexpected(status) };
}

/** The update that corrects a changed flight's saved flight, as the import's body carries it. */
export function updateJson(entry: ChangedFlight) {
	return {
		id: entry.savedId,
		pqp: entry.flight.pqp,
		pqf: entry.flight.pqf,
		previousPqp: entry.savedPqp,
		previousPqf: entry.savedPqf
	};
}

/**
 * Sends every new flight, every changed flight's update and every new activity row in one `POST`
 * to the bulk import, which answers 201.
 */
export async function saveImport(fetchFn: FlightFetch, items: ImportItems): Promise<ImportResult> {
	const init = {
		method: 'POST',
		headers: { 'content-type': 'application/json', accept: 'application/json' },
		redirect: 'manual',
		body: JSON.stringify({
			flights: items.flights.map((entry) => entry.flight),
			updates: items.updates.map(updateJson),
			activity: items.activity.map((entry) => ({
				...importActivityJson(entry.activity),
				savedCopies: entry.savedCopies
			}))
		})
	} satisfies RequestInit;
	let response: Response;
	try {
		response = await fetchFn(importsPath(), init);
	} catch {
		return { status: 'failed', message: IMPORT_CLIENT_MESSAGES.network };
	}
	return resultOf(response, items);
}

/** What a click on Save came to. */
export type ImportOutcome =
	/** A Save was already in flight, or there was nothing to save, so nothing was done. */
	| { status: 'ignored' }
	/** Nothing was saved, with a message to show. Save MAY be tried again. */
	| { status: 'message'; message: string }
	/** The rows were saved, but the list did not open. Save MUST NOT be offered again. */
	| { status: 'saved'; message: string }
	/** The rows were saved and the page has moved on. */
	| { status: 'done' };

export interface ImportSubmitterOptions {
	/** Sends the rows, with the page's `fetch`: `saveImport`. */
	save: (items: ImportItems) => Promise<ImportResult>;
	/** Goes on to the flight list after a save. It is awaited while the guard is still set. */
	onSaved: () => Promise<void>;
	/** Called with the guard's flag, for the button's `disabled`. */
	onBusyChange?: (busy: boolean) => void;
}

/**
 * The import page's Save, with the guard that keeps a second click from sending it twice. Once a
 * Save has gone through, `saved` stays true and every later Save is ignored, so that rows saved
 * when the list did not open are not sent again.
 */
export function createImportSubmitter(options: ImportSubmitterOptions) {
	const guard = createGuard(options.onBusyChange);
	let saved = false;
	return {
		get busy() {
			return guard.busy;
		},
		get saved() {
			return saved;
		},
		async submit(items: ImportItems): Promise<ImportOutcome> {
			const empty =
				items.flights.length === 0 && items.updates.length === 0 && items.activity.length === 0;
			if (empty || saved) {
				return { status: 'ignored' };
			}
			const ran = await guard.run(async (): Promise<ImportOutcome> => {
				const result = await options.save(items);
				if (result.status !== 'ok') return { status: 'message', message: result.message };
				saved = true;
				try {
					await options.onSaved();
				} catch {
					return { status: 'saved', message: IMPORT_CLIENT_MESSAGES.saved };
				}
				return { status: 'done' };
			});
			return ran.ran ? ran.value : { status: 'ignored' };
		}
	};
}
