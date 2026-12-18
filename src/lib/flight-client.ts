// The browser's side of the flight API: the three writes the pages make, and the guard that keeps
// a second click from sending a write twice.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - Every write goes through the API, at the path `api.ts` builds from `API_VERSION`. This file
//   MUST NOT spell out the date.
// - `POST` and `PUT` MUST send `Content-Type: application/json`. The body holds the nine editable
//   fields and nothing else, so the API never refuses it for its shape. Flown miles are not sent,
//   because the API works them out from the airports (card #181).
// - A save of a flight on a ticket MUST NOT send `priceCents`, because the ticket sets that flight's
//   price and the API refuses one (card #185). `updateFlight` leaves the key out for it, whatever the
//   value holds, so that a share shown in the disabled field is never sent back as a typed price.
// - A function here takes the `fetch` to use and never throws: a network failure, an error
//   answer and an answer the app does not understand are each a result with a message to show.
//   The result MUST be shown, so that nothing fails silently.
// - The server stays authoritative. A 400 gives the server's message for each field it refused,
//   and the page shows it beside the field and keeps what the person typed.
// - A submit MUST be ignored while an earlier one is in flight, and the flag MUST stay set
//   until the page has gone on to the flight list, because a click between the answer and the
//   navigation would send the write a second time.
// - The add form MUST make one `Idempotency-Key` when it opens, with `flightAdder`, and send it on
//   every attempt from that form, so that adding again after a lost answer cannot save the flight
//   twice. A save of an edit and a delete send none.
// - This file MUST stay usable from both the client and the server, so it MUST NOT import anything
//   from `src/lib/server/`.
import { flightPath, flightsPath } from './api.ts';
import {
	API_MESSAGES,
	JSON_HEADERS,
	REDIRECT,
	mediaType,
	write,
	type ApiFetch
} from './api-client.ts';
import { EDITABLE_FIELDS } from './flight-format.ts';
import type { FlightFormErrors, FlightFormResult, FlightFormValue } from './flight-form.ts';
import {
	IDEMPOTENCY_KEY_HEADER,
	idempotencyKeyHeaderValue,
	newIdempotencyKey
} from './idempotency-key.ts';

/** The part of `fetch` this file uses, so that a test can pass a fake one. */
export type FlightFetch = ApiFetch;

/** The messages for an answer that has no field to blame. */
export const CLIENT_MESSAGES = {
	...API_MESSAGES,
	// The add form sends one `Idempotency-Key` on every attempt, so adding again from the same form
	// is safe. A reload makes a new key, so the message asks for the list to be checked first.
	networkOnAdd:
		'Could not reach the server, so the flight may not have been saved. You can safely add it again from this form, which cannot save it twice. If the connection is fine and it still fails, check the flight list before you reload the page to sign in again.',
	// A 422 to an add with a key: an earlier attempt from this form saved the flight with other values.
	keyReused:
		'An earlier attempt from this form saved the flight with other values, so this one was not saved. Check the flight list, and reload this page to add another flight.',
	// A 409 to an add with a key: an earlier attempt saved the flight, which was then deleted.
	addedThenDeleted:
		'An earlier attempt from this form saved the flight, and it has since been deleted, so it was not saved again. Reload this page to add it again.',
	gone: 'This flight no longer exists. Go back to the flight list.',
	goneOnDelete:
		'This flight no longer exists. Close this dialog and reload the page to see the current list.',
	tooLarge: 'The flight is too large for the server to accept.',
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

/**
 * The body of a `POST` or `PUT`: the nine editable fields, in the API's order, except that
 * `priceCents` is left out of the body of a flight on a ticket.
 */
export type FlightRequestBody = Omit<FlightFormValue, 'flownMiles' | 'priceCents'> & {
	priceCents?: number | null;
};

/**
 * Builds the JSON body from a flight that has passed `parseFlightForm`. Each key is one of the
 * API's editable fields, so the API accepts the body, and a key that is not one is left out. With
 * `onTicket`, the flight's price is the ticket's, so `priceCents` is left out and never sent.
 */
export function toRequestBody(value: FlightFormValue, onTicket = false): FlightRequestBody {
	const body: FlightRequestBody = {
		departureDate: value.departureDate,
		origin: value.origin,
		destination: value.destination,
		flightNumber: value.flightNumber,
		cabin: value.cabin,
		fareClass: value.fareClass,
		priceCents: value.priceCents,
		pqp: value.pqp,
		pqf: value.pqf
	};
	if (onTicket) delete body.priceCents;
	return body;
}

const FORM_FIELDS = new Set(EDITABLE_FIELDS);

/** Sends a write and turns its answer into a result, with the flight's own messages. */
function send(
	fetchFn: FlightFetch,
	path: string,
	init: RequestInit,
	success: number,
	gone: string | null,
	network: string = CLIENT_MESSAGES.network
): Promise<WriteResult> {
	return write(fetchFn, path, init, {
		success,
		gone,
		messages: { network, tooLarge: CLIENT_MESSAGES.tooLarge },
		fields: FORM_FIELDS
	});
}

/**
 * Adds a flight: `POST` to the collection, which answers 201. With `idempotencyKey`, it sends the
 * key in the `Idempotency-Key` header, and words the API's 422 and 409 for a key.
 */
export async function createFlight(
	fetchFn: FlightFetch,
	value: FlightFormValue,
	idempotencyKey?: string
): Promise<WriteResult> {
	const headers: Record<string, string> = { ...JSON_HEADERS };
	if (idempotencyKey !== undefined) {
		headers[IDEMPOTENCY_KEY_HEADER] = idempotencyKeyHeaderValue(idempotencyKey);
	}
	const init = {
		method: 'POST',
		headers,
		redirect: REDIRECT,
		body: JSON.stringify(toRequestBody(value))
	} satisfies RequestInit;
	let answered: Response | undefined;
	const result = await send(
		async (path, request) => (answered = await fetchFn(path, request)),
		flightsPath(),
		init,
		201,
		null,
		CLIENT_MESSAGES.networkOnAdd
	);
	if (result.status !== 'failed' || idempotencyKey === undefined) return result;
	return keyFailure(answered, CLIENT_MESSAGES) ?? result;
}

/**
 * The message for the API's answer to an add with a key that an earlier attempt saved: a 422 when
 * it saved other values, a 409 when its row has since been deleted. Null for any other answer.
 */
export function keyFailure(
	answered: Response | undefined,
	messages: { keyReused: string; addedThenDeleted: string }
): { status: 'failed'; message: string } | null {
	if (answered === undefined || mediaType(answered) !== 'application/problem+json') return null;
	if (answered.status === 422) return { status: 'failed', message: messages.keyReused };
	if (answered.status === 409) return { status: 'failed', message: messages.addedThenDeleted };
	return null;
}

/**
 * The add form's save: it makes one `Idempotency-Key`, unless one is given, and sends it with every
 * flight it adds. The page calls it once, when the form opens.
 */
export function flightAdder(
	fetchFn: FlightFetch,
	idempotencyKey: string = newIdempotencyKey()
): (value: FlightFormValue) => Promise<WriteResult> {
	return (value) => createFlight(fetchFn, value, idempotencyKey);
}

/**
 * Replaces a flight's fields: `PUT` to the flight, which answers 200. `onTicket` is true for a flight
 * on a ticket, whose body then carries no price.
 */
export function updateFlight(
	fetchFn: FlightFetch,
	id: string,
	value: FlightFormValue,
	onTicket = false
): Promise<WriteResult> {
	const init = {
		method: 'PUT',
		headers: JSON_HEADERS,
		redirect: REDIRECT,
		body: JSON.stringify(toRequestBody(value, onTicket))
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
