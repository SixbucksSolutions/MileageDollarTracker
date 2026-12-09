// The browser's side of the flight API: the three writes the pages make, and the guard that keeps
// a second click from sending a write twice.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - Every write goes through the API, at the path `api.ts` builds from `API_VERSION`. This file
//   MUST NOT spell out the date.
// - `POST` and `PUT` MUST send `Content-Type: application/json`. The body holds the ten editable
//   fields and nothing else, so the API never refuses it for its shape.
// - A function here takes the `fetch` to use and never throws: a network failure, an error
//   answer and an answer the app does not understand are each a result with a message to show.
//   The result MUST be shown, so that nothing fails silently.
// - The server stays authoritative. A 400 gives the server's message for each field it refused,
//   and the page shows it beside the field and keeps what the person typed.
// - A submit MUST be ignored while an earlier one is in flight, and the flag MUST stay set
//   until the page has gone on to the flight list, because a click between the answer and the
//   navigation would send the write a second time.
// - This file MUST stay usable from both the client and the server, so it MUST NOT import anything
//   from `src/lib/server/`.
import { flightPath, flightsPath } from './api.ts';
import { EDITABLE_FIELDS } from './flight-format.ts';
import type {
	FlightFormErrors,
	FlightFormField,
	FlightFormResult,
	FlightFormValue
} from './flight-form.ts';

/** The part of `fetch` this file uses, so that a test can pass a fake one. */
export type FlightFetch = (input: string, init?: RequestInit) => Promise<Response>;

/** The messages for an answer that has no field to blame. */
export const CLIENT_MESSAGES = {
	network:
		'Could not reach the server, so the change may not have been made. Check the connection and try again. If the connection is fine, reload the page to sign in again.',
	// The message tells the person to check the flight list before adding the flight again.
	networkOnAdd:
		'Could not reach the server, so the flight may already have been saved. Check the flight list before adding it again. If the connection is fine, reload the page to sign in again.',
	refused: 'The server refused the request. Reload the page to sign in again.',
	gone: 'This flight no longer exists. Go back to the flight list.',
	goneOnDelete:
		'This flight no longer exists. Close this dialog and reload the page to see the current list.',
	notServed: 'The server has no service for this request. Reload the page and try again.',
	tooLarge: 'The flight is too large for the server to accept.',
	notAccepted: 'The server did not accept the format the app sent. Reload the page and try again.',
	serverError: 'The server had a problem. Try again in a moment.',
	// The status is in the message, because it says more than "an unexpected answer" does.
	unexpected: (status: number) =>
		`The server answered in a way the app did not expect (status ${status}). Reload the page and try again.`,
	badRequest: (detail: string | undefined) =>
		detail === undefined || detail === ''
			? 'The server refused the request.'
			: `The server refused the request: ${detail}`,
	saved:
		'The flight was saved, but the flight list did not open. Open the flight list from the link on this page.',
	deletedButStale:
		'The flight was deleted, but the list could not be refreshed. Reload the page to see the current list.'
} as const;

/** What a write came to. */
export type WriteResult =
	| { status: 'ok' }
	/** The server's message for each field it refused, keyed by the form's field name. */
	| { status: 'fieldErrors'; errors: FlightFormErrors }
	/** The flight is not there, so there is nothing to change. */
	| { status: 'notFound'; message: string }
	/** The write failed for a reason with no field to blame. */
	| { status: 'failed'; message: string };

/** The body of a `POST` or `PUT`: the ten editable fields, in the API's order. */
export type FlightRequestBody = FlightFormValue;

/**
 * Builds the JSON body from a flight that has passed `parseFlightForm`. Each key is one of the
 * API's editable fields, so the API accepts the body, and a key that is not one is left out.
 */
export function toRequestBody(value: FlightFormValue): FlightRequestBody {
	return {
		departureDate: value.departureDate,
		origin: value.origin,
		destination: value.destination,
		flightNumber: value.flightNumber,
		cabin: value.cabin,
		fareClass: value.fareClass,
		priceCents: value.priceCents,
		pqp: value.pqp,
		pqf: value.pqf,
		flownMiles: value.flownMiles
	};
}

const FORM_FIELDS: ReadonlySet<string> = new Set(EDITABLE_FIELDS);

/** The part of an `application/problem+json` answer this file reads. */
interface ProblemBody {
	detail?: string;
	errors?: Record<string, string>;
}

/** Reads an answer's problem JSON, or returns null for an answer that is not one. */
async function readProblem(response: Response): Promise<ProblemBody | null> {
	const type = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
	if (type !== 'application/problem+json') return null;
	try {
		const body: unknown = await response.json();
		if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
		const { detail, errors } = body as Record<string, unknown>;
		const result: ProblemBody = {};
		if (typeof detail === 'string') result.detail = detail;
		if (typeof errors === 'object' && errors !== null && !Array.isArray(errors)) {
			result.errors = errors as Record<string, string>;
		}
		return result;
	} catch {
		return null;
	}
}

/** Keeps the messages that belong to a field of the form, so that no other key reaches the page. */
function fieldErrorsOf(errors: Record<string, string> | undefined): FlightFormErrors {
	const kept: FlightFormErrors = {};
	for (const [name, message] of Object.entries(errors ?? {})) {
		if (FORM_FIELDS.has(name) && typeof message === 'string' && message !== '') {
			kept[name as FlightFormField] = message;
		}
	}
	return kept;
}

/** True when the answer's `Content-Type` is `application/json`, with or without parameters. */
function isJson(response: Response): boolean {
	const type = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
	return type === 'application/json';
}

/**
 * Turns an answer into a result. `success` is the one status that means the write was made, and
 * only an answer that looks like the API's counts: a 200 or 201 MUST be `application/json`, and
 * none MUST have followed a redirect. A page of another kind, such as an Access login page that a
 * redirect led to, is shown as unexpected, however its status reads. An answer that is a redirect
 * the browser did not follow means the sign-in has ended.
 * `gone` says whether a 404 means the flight is missing, or that the app has the wrong address.
 */
async function resultOf(
	response: Response,
	success: number,
	gone: string | null
): Promise<WriteResult> {
	const { status } = response;
	if (response.type === 'opaqueredirect')
		return { status: 'failed', message: CLIENT_MESSAGES.refused };
	if (status === success) {
		const looksLikeTheApi = !response.redirected && (success === 204 || isJson(response));
		return looksLikeTheApi
			? { status: 'ok' }
			: { status: 'failed', message: CLIENT_MESSAGES.unexpected(status) };
	}
	if (status === 400) {
		const problem = await readProblem(response);
		const errors = fieldErrorsOf(problem?.errors);
		if (Object.keys(errors).length > 0) return { status: 'fieldErrors', errors };
		return { status: 'failed', message: CLIENT_MESSAGES.badRequest(problem?.detail) };
	}
	if (status === 401 || status === 403)
		return { status: 'failed', message: CLIENT_MESSAGES.refused };
	if (status === 404) {
		return gone === null
			? { status: 'failed', message: CLIENT_MESSAGES.notServed }
			: { status: 'notFound', message: gone };
	}
	if (status === 413) return { status: 'failed', message: CLIENT_MESSAGES.tooLarge };
	if (status === 415) return { status: 'failed', message: CLIENT_MESSAGES.notAccepted };
	if (status >= 500) return { status: 'failed', message: CLIENT_MESSAGES.serverError };
	return { status: 'failed', message: CLIENT_MESSAGES.unexpected(status) };
}

/** Sends one request and reads its answer, and turns a thrown `fetch` into a result. */
async function send(
	fetchFn: FlightFetch,
	path: string,
	init: RequestInit,
	success: number,
	gone: string | null,
	networkMessage: string = CLIENT_MESSAGES.network
): Promise<WriteResult> {
	let response: Response;
	try {
		response = await fetchFn(path, init);
	} catch {
		return { status: 'failed', message: networkMessage };
	}
	return resultOf(response, success, gone);
}

const JSON_HEADERS = { 'content-type': 'application/json', accept: 'application/json' };

// A redirect is not followed, so that an expired Access session, which redirects to a login page
// on another origin, is seen as a redirect and not as a failed `fetch` or a page of HTML.
const REDIRECT = 'manual';

/** Adds a flight: `POST` to the collection, which answers 201. */
export function createFlight(fetchFn: FlightFetch, value: FlightFormValue): Promise<WriteResult> {
	const init = {
		method: 'POST',
		headers: JSON_HEADERS,
		redirect: REDIRECT,
		body: JSON.stringify(toRequestBody(value))
	} satisfies RequestInit;
	return send(fetchFn, flightsPath(), init, 201, null, CLIENT_MESSAGES.networkOnAdd);
}

/** Replaces a flight's fields: `PUT` to the flight, which answers 200. */
export function updateFlight(
	fetchFn: FlightFetch,
	id: string,
	value: FlightFormValue
): Promise<WriteResult> {
	const init = {
		method: 'PUT',
		headers: JSON_HEADERS,
		redirect: REDIRECT,
		body: JSON.stringify(toRequestBody(value))
	} satisfies RequestInit;
	return send(fetchFn, flightPath(id), init, 200, CLIENT_MESSAGES.gone);
}

/** Deletes a flight: `DELETE` to the flight, which answers 204 with no body. */
export function deleteFlight(fetchFn: FlightFetch, id: string): Promise<WriteResult> {
	const init = {
		method: 'DELETE',
		headers: { accept: 'application/json' },
		redirect: REDIRECT
	} satisfies RequestInit;
	return send(fetchFn, flightPath(id), init, 204, CLIENT_MESSAGES.goneOnDelete);
}

/** Runs one task at a time and ignores a request to start another while one runs. */
export interface Guard {
	readonly busy: boolean;
	/** Runs `task`, or returns `ran: false` without calling it when a task is already running. */
	run<T>(task: () => Promise<T>): Promise<{ ran: true; value: T } | { ran: false }>;
}

/**
 * Makes a guard. `onChange` is called with true when a task starts and with false when it has
 * finished, whether it returned or threw, so that a page can disable its button.
 */
export function createGuard(onChange?: (busy: boolean) => void): Guard {
	let busy = false;
	return {
		get busy() {
			return busy;
		},
		async run(task) {
			if (busy) return { ran: false };
			busy = true;
			onChange?.(true);
			try {
				return { ran: true, value: await task() };
			} finally {
				busy = false;
				onChange?.(false);
			}
		}
	};
}

/** What a submit of the flight form came to. */
export type SubmitOutcome =
	/** A request was already in flight, so nothing was done. */
	| { status: 'ignored' }
	/** The browser-side check refused the form, so nothing was sent. */
	| { status: 'invalid'; errors: FlightFormErrors }
	/** The server refused fields; the errors are its own messages. */
	| { status: 'fieldErrors'; errors: FlightFormErrors }
	/** The write failed with a message to show on the page. */
	| { status: 'message'; message: string }
	/** The write was made and the page has moved on. */
	| { status: 'done' };

export interface FlightSubmitterOptions {
	/**
	 * Reads and checks the form: `parseFlightForm`. The page passes it, so that this file does not
	 * import the form's rules, which carry the airport table, and the flight list stays free of it.
	 */
	parse: (form: FormData) => FlightFormResult;
	/** Sends the flight, with the page's `fetch`: `createFlight` or `updateFlight`. */
	save: (value: FlightFormValue) => Promise<WriteResult>;
	/** Goes on to the flight list after a save. It is awaited while the guard is still set. */
	onSaved: () => Promise<void>;
	/** Called with the guard's flag, for the button's `disabled`. */
	onBusyChange?: (busy: boolean) => void;
}

/**
 * The flight form's submit: it checks the form in the browser, sends the flight, and goes on to
 * the list when the write is made. A second submit while one runs does nothing.
 */
export function createFlightSubmitter(options: FlightSubmitterOptions) {
	const guard = createGuard(options.onBusyChange);
	return {
		get busy() {
			return guard.busy;
		},
		async submit(form: FormData): Promise<SubmitOutcome> {
			const ran = await guard.run(async (): Promise<SubmitOutcome> => {
				const parsed = options.parse(form);
				if (!parsed.ok) return { status: 'invalid', errors: parsed.errors };
				const result = await options.save(parsed.value);
				if (result.status === 'fieldErrors') return result;
				if (result.status !== 'ok') return { status: 'message', message: result.message };
				try {
					await options.onSaved();
				} catch {
					return { status: 'message', message: CLIENT_MESSAGES.saved };
				}
				return { status: 'done' };
			});
			return ran.ran ? ran.value : { status: 'ignored' };
		}
	};
}

/** What a delete came to. */
export type DeleteOutcome =
	{ status: 'ignored' } | { status: 'message'; message: string } | { status: 'done' };

export interface DeleteSubmitterOptions {
	/** Sends the delete, with the page's `fetch`. */
	remove: (id: string) => Promise<WriteResult>;
	/** Refreshes the list and closes the dialog. It is awaited while the guard is still set. */
	onDeleted: () => Promise<void>;
	onBusyChange?: (busy: boolean) => void;
}

/** The delete dialog's submit, with the same guard as the form's. */
export function createDeleteSubmitter(options: DeleteSubmitterOptions) {
	const guard = createGuard(options.onBusyChange);
	return {
		get busy() {
			return guard.busy;
		},
		async submit(id: string): Promise<DeleteOutcome> {
			const ran = await guard.run(async (): Promise<DeleteOutcome> => {
				const result = await options.remove(id);
				if (result.status === 'fieldErrors') {
					return { status: 'message', message: CLIENT_MESSAGES.badRequest(undefined) };
				}
				if (result.status !== 'ok') return { status: 'message', message: result.message };
				try {
					await options.onDeleted();
				} catch {
					return { status: 'message', message: CLIENT_MESSAGES.deletedButStale };
				}
				return { status: 'done' };
			});
			return ran.ran ? ran.value : { status: 'ignored' };
		}
	};
}

/** The part of a `submit` event that `handleFlightSubmit` uses, so that a test can pass a fake. */
export interface SubmitEventLike {
	preventDefault(): void;
}

export interface FlightSubmitHandling {
	/** The flight form's submitter, from `createFlightSubmitter`. */
	submitter: { readonly busy: boolean; submit(form: FormData): Promise<SubmitOutcome> };
	/** Reads the form's fields, or returns null when the form is not there. */
	read: () => FormData | null;
	/** Sets the errors shown beside the fields. */
	setErrors: (errors: FlightFormErrors) => void;
	/** Sets the message shown by the submit button, and an empty one clears it. */
	setMessage: (message: string) => void;
}

/**
 * What the flight form does when it is submitted. It MUST stop the browser's own submit on every
 * path, so that nothing is ever posted natively. It clears the last attempt's errors and message
 * unless a request is already in flight, and then shows what the outcome says: the errors beside
 * their fields, or a message. It returns the outcome, so that the form can move focus.
 */
export async function handleFlightSubmit(
	event: SubmitEventLike,
	handling: FlightSubmitHandling
): Promise<SubmitOutcome> {
	event.preventDefault();
	const form = handling.read();
	if (form === null) return { status: 'ignored' };
	// A second submit while one runs is ignored by the submitter, and it MUST NOT clear what the
	// first one has shown.
	if (!handling.submitter.busy) {
		handling.setErrors({});
		handling.setMessage('');
	}
	const outcome = await handling.submitter.submit(form);
	if (outcome.status === 'invalid' || outcome.status === 'fieldErrors') {
		handling.setErrors(outcome.errors);
	} else if (outcome.status === 'message') {
		handling.setMessage(outcome.message);
	}
	return outcome;
}

export interface DeleteHandling {
	/** The flight the dialog shows, or undefined when it shows none. */
	flightId: string | undefined;
	/** The delete dialog's submitter, from `createDeleteSubmitter`. */
	submitter: { readonly busy: boolean; submit(id: string): Promise<DeleteOutcome> };
	/** Sets the message shown in the dialog, and an empty one clears it. */
	setMessage: (message: string) => void;
}

/**
 * What the delete dialog does when Delete is clicked: it clears the last message unless a request
 * is already in flight, sends the delete for the flight it shows, and shows a message if the
 * delete did not go through. It returns the outcome, so that the dialog can move focus.
 */
export async function handleDeleteClick(handling: DeleteHandling): Promise<DeleteOutcome> {
	if (handling.flightId === undefined) return { status: 'ignored' };
	if (!handling.submitter.busy) handling.setMessage('');
	const outcome = await handling.submitter.submit(handling.flightId);
	if (outcome.status === 'message') handling.setMessage(outcome.message);
	return outcome;
}
