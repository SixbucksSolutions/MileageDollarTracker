// The import page's Save: one `POST` of every new flight to the bulk import, and what its answer
// means for the person.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - Save MUST send every new flight in one request to `importsPath()`, and nothing else from the
//   file. The import is all or nothing on the server, so a refusal saves nothing.
// - A function here takes the `fetch` to use and never throws, as in `flight-client.ts`: a
//   network failure, an error answer and an answer the app does not understand are each a result
//   with a message to show.
// - A 400 or 409 that lists flights by their index in the body MUST name them by their line in the
//   file, because the person sees lines and not indexes.
// - A redirect is not followed, so that an expired sign-in is seen as one.
// - Save MUST be ignored while an earlier one is in flight, and the flag MUST stay set until the
//   page has gone on to the flight list, with the guard from `flight-client.ts`.
// - This file MUST stay usable from both the client and the server, so it MUST NOT import anything
//   from `src/lib/server/`.
import { importsPath } from './api.ts';
import { CLIENT_MESSAGES, createGuard, type FlightFetch } from './flight-client.ts';
import { MAX_IMPORT_FLIGHTS } from './flight-import.ts';
import { FIELD_LABELS, type PreviewFlight } from './import-preview.ts';
import type { FlightField } from './flight-rules.ts';

/** The most flights one message names, so that a long refusal stays readable. */
export const MAX_NAMED_LINES = 20;

/** The messages that are the import's own. The others are `CLIENT_MESSAGES`. */
export const IMPORT_CLIENT_MESSAGES = {
	network:
		'Could not reach the server, so the flights may already have been saved. Reload the page and choose the file again: a flight that was saved shows as a duplicate. If the connection is fine, reloading also signs you in again.',
	tooLarge: `The import is too large for the server to accept, so nothing was saved. An import holds at most ${MAX_IMPORT_FLIGHTS} flights.`,
	invalid: (list: string) => `The server refused some flights, so nothing was saved. ${list}`,
	duplicates: (list: string) =>
		`Some flights are already saved, so nothing was saved. ${list} Reload the page and choose the file again to see the current preview.`,
	saved:
		'The flights were saved, but the flight list did not open. Open the flight list from the link on this page.'
} as const;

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

/** The line in the file of an index of the body, or null for an index the body does not have. */
function lineOf(flights: readonly PreviewFlight[], index: unknown): number | null {
	if (typeof index === 'number' && Number.isInteger(index) && flights[index] !== undefined) {
		return flights[index].line;
	}
	return null;
}

/** Names an index of the body by its line in the file. */
function lineName(flights: readonly PreviewFlight[], index: unknown): string {
	const line = lineOf(flights, index);
	return line === null ? 'A flight' : `Line ${line}`;
}

/** Joins sentences, naming at most `MAX_NAMED_LINES` of them and counting the rest. */
function joinNamed(sentences: string[]): string {
	const named = sentences.slice(0, MAX_NAMED_LINES);
	const rest = sentences.length - named.length;
	if (rest > 0) named.push(`And ${rest} more.`);
	return named.join(' ');
}

/** The 400 that lists the flights a rule refused, each by its line and its fields' messages. */
function invalidMessage(flights: readonly PreviewFlight[], invalid: Record<string, unknown>[]) {
	const sentences = invalid.map((entry) => {
		const errors =
			typeof entry.errors === 'object' && entry.errors !== null && !Array.isArray(entry.errors)
				? Object.entries(entry.errors as Record<string, unknown>)
						.filter(([, message]) => typeof message === 'string')
						.map(([field, message]) => {
							const label = Object.hasOwn(FIELD_LABELS, field)
								? FIELD_LABELS[field as FlightField]
								: field;
							return `${label}: ${message as string}`;
						})
				: [];
		const detail = typeof entry.detail === 'string' ? entry.detail : '';
		const why = errors.length > 0 ? errors.join(' ') : detail || 'It is not valid.';
		return `${lineName(flights, entry.index)}: ${why}`;
	});
	return IMPORT_CLIENT_MESSAGES.invalid(joinNamed(sentences));
}

/** The 409 that lists the duplicates, each by its line and what it repeats. */
function duplicatesMessage(
	flights: readonly PreviewFlight[],
	duplicates: Record<string, unknown>[]
) {
	const sentences = duplicates.map((entry) => {
		const name = lineName(flights, entry.index);
		if (typeof entry.savedId === 'string') return `${name} is already saved.`;
		const earlier = lineOf(flights, entry.duplicateOf);
		return earlier === null
			? `${name} repeats another flight of the file.`
			: `${name} repeats line ${earlier}.`;
	});
	return IMPORT_CLIENT_MESSAGES.duplicates(joinNamed(sentences));
}

/** True when the answer's `Content-Type` is `application/json`, with or without parameters. */
function isJson(response: Response): boolean {
	const type = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
	return type === 'application/json';
}

/** Turns the import's answer into a result. Only a 201 of JSON that followed no redirect is ok. */
async function resultOf(
	response: Response,
	flights: readonly PreviewFlight[]
): Promise<ImportResult> {
	const { status } = response;
	if (response.type === 'opaqueredirect')
		return { status: 'failed', message: CLIENT_MESSAGES.refused };
	if (status === 201) {
		return !response.redirected && isJson(response)
			? { status: 'ok' }
			: { status: 'failed', message: CLIENT_MESSAGES.unexpected(status) };
	}
	if (status === 400 || status === 409) {
		const problem = await readProblem(response);
		const invalid = entriesOf(problem?.invalid);
		const duplicates = entriesOf(problem?.duplicates);
		if (status === 400 && invalid.length > 0) {
			return { status: 'failed', message: invalidMessage(flights, invalid) };
		}
		if (status === 409 && duplicates.length > 0) {
			return { status: 'failed', message: duplicatesMessage(flights, duplicates) };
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

/** Sends every new flight in one `POST` to the bulk import, which answers 201. */
export async function saveImport(
	fetchFn: FlightFetch,
	flights: readonly PreviewFlight[]
): Promise<ImportResult> {
	const init = {
		method: 'POST',
		headers: { 'content-type': 'application/json', accept: 'application/json' },
		redirect: 'manual',
		body: JSON.stringify({ flights: flights.map((entry) => entry.flight) })
	} satisfies RequestInit;
	let response: Response;
	try {
		response = await fetchFn(importsPath(), init);
	} catch {
		return { status: 'failed', message: IMPORT_CLIENT_MESSAGES.network };
	}
	return resultOf(response, flights);
}

/** What a click on Save came to. */
export type ImportOutcome =
	/** A Save was already in flight, or there was nothing to save, so nothing was done. */
	| { status: 'ignored' }
	/** Nothing was saved, with a message to show. Save MAY be tried again. */
	| { status: 'message'; message: string }
	/** The flights were saved, but the list did not open. Save MUST NOT be offered again. */
	| { status: 'saved'; message: string }
	/** The flights were saved and the page has moved on. */
	| { status: 'done' };

export interface ImportSubmitterOptions {
	/** Sends the flights, with the page's `fetch`: `saveImport`. */
	save: (flights: readonly PreviewFlight[]) => Promise<ImportResult>;
	/** Goes on to the flight list after a save. It is awaited while the guard is still set. */
	onSaved: () => Promise<void>;
	/** Called with the guard's flag, for the button's `disabled`. */
	onBusyChange?: (busy: boolean) => void;
}

/**
 * The import page's Save, with the guard that keeps a second click from sending it twice. Once a
 * Save has gone through, `saved` stays true and every later Save is ignored, so that flights saved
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
		async submit(flights: readonly PreviewFlight[]): Promise<ImportOutcome> {
			if (flights.length === 0 || saved) return { status: 'ignored' };
			const ran = await guard.run(async (): Promise<ImportOutcome> => {
				const result = await options.save(flights);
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
