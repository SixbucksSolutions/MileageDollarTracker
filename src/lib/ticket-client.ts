// The browser's side of the ticket API: the three writes the ticket pages make, and the guard that keeps
// a second click from sending a write twice (card #184, epic v1.07).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - Every write goes through the API, at the path `api.ts` builds from `API_VERSION`. This file
//   MUST NOT spell out the date.
// - `POST` and `PUT` MUST send `Content-Type: application/json`, with the body `{ airfareCents,
//   flightIds }` and nothing else, so the API never refuses it for its shape.
// - A function here takes the `fetch` to use and never throws: a network failure, an error answer and
//   an answer the app does not understand are each a result with a message to show. The result MUST be
//   shown, so that nothing fails silently.
// - The server stays authoritative. A 400 gives the server's message for the airfare and for the
//   flights, and the page shows each beside its field and keeps what the person typed. A 409 with
//   `flightConflicts` names the flights that are missing or on another ticket, and nothing was saved.
// - A submit MUST be ignored while an earlier one is in flight, and the flag MUST stay set until the
//   page has gone on to the flight list, because a click between the answer and the navigation would
//   send the write a second time.
// - The new ticket page MUST make one `Idempotency-Key` when it opens, with `ticketAdder`, and send it
//   on every attempt from that page, so that saving again after a lost answer cannot make the ticket
//   twice. A save of a change and a delete send none.
// - This file MUST stay usable from both the client and the server, so it MUST NOT import anything
//   from `src/lib/server/`.
import { ticketPath, ticketsPath } from './api.ts';
import {
	API_MESSAGES,
	JSON_HEADERS,
	REDIRECT,
	classifyAnswer,
	failureMessage,
	fieldErrorsOf,
	mediaType,
	sendRequest,
	type ApiFetch
} from './api-client.ts';
import { createGuard, type SubmitEventLike } from './flight-client.ts';
import {
	IDEMPOTENCY_KEY_HEADER,
	idempotencyKeyHeaderValue,
	newIdempotencyKey
} from './idempotency-key.ts';
import type { TicketFormErrors, TicketFormResult } from './ticket-form.ts';
import type { TicketInput } from './ticket-json.ts';

/** The part of `fetch` this file uses, so that a test can pass a fake one. */
export type TicketFetch = ApiFetch;

/** The messages for an answer that has no field to blame. */
export const TICKET_CLIENT_MESSAGES = {
	...API_MESSAGES,
	// The new ticket page sends one `Idempotency-Key` on every attempt, so saving again from the same
	// page is safe. A reload makes a new key, so the message asks for the flight list to be checked first.
	networkOnAdd:
		'Could not reach the server, so the ticket may not have been saved. You can safely save it again from this page, which cannot make it twice. If the connection is fine and it still fails, check the flight list before you reload the page to sign in again.',
	// A 422 to an add with a key: an earlier attempt from this page saved a ticket with other values.
	keyReused:
		'An earlier attempt from this page saved a ticket with another airfare or other flights, so this one was not saved. Check the flight list, and reload this page to make another ticket.',
	// A 409 with no flights named, to an add with a key: an earlier attempt saved the ticket, which was then deleted.
	addedThenDeleted:
		'An earlier attempt from this page saved the ticket, and it has since been deleted, so it was not saved again. Reload this page to make it again.',
	conflict:
		'A flight of this ticket is no longer free to be on it, so nothing was saved. Reload the page to see the flights as they are now.',
	gone: 'This ticket no longer exists. Go back to the flight list.',
	goneOnDelete:
		'This ticket no longer exists. Close this dialog and go back to the flight list to see the flights as they are.',
	tooLarge: 'The ticket is too large for the server to accept.',
	saved:
		'The ticket was saved, but the flight list did not open. Open the flight list from the link on this page.',
	deletedButStale:
		'The ticket was deleted, but the flight list did not open. Open the flight list from the link on this page.'
} as const;

/** Why a flight cannot be on the ticket, as the API's `flightConflicts` gives it. */
export type FlightConflictReason = 'not-found' | 'on-another-ticket';

/** One flight that stopped a save. */
export interface FlightConflict {
	id: string;
	reason: FlightConflictReason;
}

/** What a write came to. */
export type TicketWriteResult =
	| { status: 'ok' }
	/** The server's message for the airfare and the flights it refused, keyed by the form's field. */
	| { status: 'fieldErrors'; errors: TicketFormErrors }
	/** Flights of the body that are missing or on another ticket. Nothing was saved. */
	| { status: 'conflict'; conflicts: FlightConflict[]; message: string }
	/** The ticket is not there, so there is nothing to change. */
	| { status: 'notFound'; message: string }
	/** The write failed for a reason with no field to blame. */
	| { status: 'failed'; message: string };

/** The API's names for the form's fields. */
const API_FIELDS = { airfareCents: 'airfare', flightIds: 'flights' } as const;
const FORM_FIELDS: ReadonlySet<keyof typeof API_FIELDS> = new Set(Object.keys(API_FIELDS) as never);

/** The flights named by a 409's `flightConflicts`, leaving out an entry that is not an id and a reason. */
export function readFlightConflicts(body: unknown): FlightConflict[] {
	if (!Array.isArray(body)) return [];
	const conflicts: FlightConflict[] = [];
	for (const entry of body as unknown[]) {
		if (typeof entry !== 'object' || entry === null) continue;
		const { id, reason } = entry as Record<string, unknown>;
		if (typeof id !== 'string') continue;
		if (reason === 'not-found' || reason === 'on-another-ticket') conflicts.push({ id, reason });
	}
	return conflicts;
}

interface SendOptions {
	success: number;
	/** The message for a 404 that means the ticket is missing, or null when it means a wrong address. */
	gone: string | null;
	network: string;
	/** True for an add that sent an `Idempotency-Key`, whose 422 and bare 409 have their own words. */
	keyed: boolean;
}

/** Sends a write and turns its answer into a result, with the ticket's own messages. */
async function send(
	fetchFn: TicketFetch,
	path: string,
	init: RequestInit,
	options: SendOptions
): Promise<TicketWriteResult> {
	const response = await sendRequest(fetchFn, path, init);
	if (response === null) return { status: 'failed', message: options.network };
	const answer = await classifyAnswer(response, options.success);
	if (answer.kind === 'success') return { status: 'ok' };
	if (answer.kind === 'badRequest') {
		const named = fieldErrorsOf(answer.problem?.errors, FORM_FIELDS);
		const errors: TicketFormErrors = {};
		for (const [name, message] of Object.entries(named)) {
			errors[API_FIELDS[name as keyof typeof API_FIELDS]] = message;
		}
		if (Object.keys(errors).length > 0) return { status: 'fieldErrors', errors };
		return { status: 'failed', message: API_MESSAGES.badRequest(answer.problem?.detail) };
	}
	if (answer.kind === 'notFound' && options.gone !== null) {
		return { status: 'notFound', message: options.gone };
	}
	if (answer.kind === 'conflict') {
		const conflicts = readFlightConflicts(answer.problem?.body.flightConflicts);
		if (conflicts.length > 0) {
			return { status: 'conflict', conflicts, message: TICKET_CLIENT_MESSAGES.conflict };
		}
		if (options.keyed && answer.problem !== null) {
			return { status: 'failed', message: TICKET_CLIENT_MESSAGES.addedThenDeleted };
		}
	}
	if (
		options.keyed &&
		answer.kind === 'unexpected' &&
		answer.status === 422 &&
		mediaType(response) === 'application/problem+json'
	) {
		return { status: 'failed', message: TICKET_CLIENT_MESSAGES.keyReused };
	}
	return {
		status: 'failed',
		message: failureMessage(answer, response.status, TICKET_CLIENT_MESSAGES.tooLarge)
	};
}

/** The JSON body of a `POST` or `PUT`: the airfare and the flights, and nothing else. */
export function toRequestBody(value: TicketInput): string {
	return JSON.stringify({ airfareCents: value.airfareCents, flightIds: value.flightIds });
}

/**
 * Makes a ticket: `POST` to the collection, which answers 201. With `idempotencyKey`, it sends the key in
 * the `Idempotency-Key` header, and words the API's 422 and its bare 409 for a key.
 */
export function createTicket(
	fetchFn: TicketFetch,
	value: TicketInput,
	idempotencyKey?: string
): Promise<TicketWriteResult> {
	const headers: Record<string, string> = { ...JSON_HEADERS };
	if (idempotencyKey !== undefined) {
		headers[IDEMPOTENCY_KEY_HEADER] = idempotencyKeyHeaderValue(idempotencyKey);
	}
	const init = {
		method: 'POST',
		headers,
		redirect: REDIRECT,
		body: toRequestBody(value)
	} satisfies RequestInit;
	return send(fetchFn, ticketsPath(), init, {
		success: 201,
		gone: null,
		network: TICKET_CLIENT_MESSAGES.networkOnAdd,
		keyed: idempotencyKey !== undefined
	});
}

/**
 * The new ticket page's save: it makes one `Idempotency-Key`, unless one is given, and sends it with
 * every ticket it makes. The page calls it once, when it opens.
 */
export function ticketAdder(
	fetchFn: TicketFetch,
	idempotencyKey: string = newIdempotencyKey()
): (value: TicketInput) => Promise<TicketWriteResult> {
	return (value) => createTicket(fetchFn, value, idempotencyKey);
}

/** Replaces a ticket's airfare and flights: `PUT` to the ticket, which answers 200. */
export function updateTicket(
	fetchFn: TicketFetch,
	id: string,
	value: TicketInput
): Promise<TicketWriteResult> {
	const init = {
		method: 'PUT',
		headers: JSON_HEADERS,
		redirect: REDIRECT,
		body: toRequestBody(value)
	} satisfies RequestInit;
	return send(fetchFn, ticketPath(id), init, {
		success: 200,
		gone: TICKET_CLIENT_MESSAGES.gone,
		network: TICKET_CLIENT_MESSAGES.network,
		keyed: false
	});
}

/** Deletes a ticket, which takes its flights off it: `DELETE` to the ticket, which answers 204. */
export function deleteTicket(fetchFn: TicketFetch, id: string): Promise<TicketWriteResult> {
	const init = {
		method: 'DELETE',
		headers: { accept: 'application/json' },
		redirect: REDIRECT
	} satisfies RequestInit;
	return send(fetchFn, ticketPath(id), init, {
		success: 204,
		gone: TICKET_CLIENT_MESSAGES.goneOnDelete,
		network: TICKET_CLIENT_MESSAGES.network,
		keyed: false
	});
}

/** What a submit of the ticket form came to. */
export type TicketSubmitOutcome =
	/** A request was already in flight, so nothing was done. */
	| { status: 'ignored' }
	/** The browser-side check refused the form, so nothing was sent. */
	| { status: 'invalid'; errors: TicketFormErrors }
	/** The server refused the airfare or the flights; the errors are its own messages. */
	| { status: 'fieldErrors'; errors: TicketFormErrors }
	/** Flights stopped the save, and nothing was saved. */
	| { status: 'conflict'; conflicts: FlightConflict[]; message: string }
	/** The write failed with a message to show on the page. */
	| { status: 'message'; message: string }
	/** The write was made and the page has moved on. */
	| { status: 'done' };

export interface TicketSubmitterOptions {
	/** Reads and checks the form's state: `parseTicketForm` over what the page holds. */
	parse: () => TicketFormResult;
	/** Sends the ticket, with the page's `fetch`: `ticketAdder` or `updateTicket`. */
	save: (value: TicketInput) => Promise<TicketWriteResult>;
	/** Goes on to the flight list after a save. It is awaited while the guard is still set. */
	onSaved: () => Promise<void>;
	/** Called with the guard's flag, for the button's `disabled`. */
	onBusyChange?: (busy: boolean) => void;
}

/**
 * The ticket form's submit: it checks the form in the browser, sends the ticket, and goes on to the
 * flight list when the write is made. A second submit while one runs does nothing.
 */
export function createTicketSubmitter(options: TicketSubmitterOptions) {
	const guard = createGuard(options.onBusyChange);
	return {
		get busy() {
			return guard.busy;
		},
		async submit(): Promise<TicketSubmitOutcome> {
			const ran = await guard.run(async (): Promise<TicketSubmitOutcome> => {
				const parsed = options.parse();
				if (!parsed.ok) return { status: 'invalid', errors: parsed.errors };
				const result = await options.save(parsed.value);
				if (result.status === 'fieldErrors' || result.status === 'conflict') return result;
				if (result.status !== 'ok') return { status: 'message', message: result.message };
				try {
					await options.onSaved();
				} catch {
					return { status: 'message', message: TICKET_CLIENT_MESSAGES.saved };
				}
				return { status: 'done' };
			});
			return ran.ran ? ran.value : { status: 'ignored' };
		}
	};
}

export interface TicketSubmitHandling {
	/** The ticket form's submitter, from `createTicketSubmitter`. */
	submitter: { readonly busy: boolean; submit(): Promise<TicketSubmitOutcome> };
	/** Sets the errors shown beside the fields. */
	setErrors: (errors: TicketFormErrors) => void;
	/** Sets the message shown by the submit button, and an empty one clears it. */
	setMessage: (message: string) => void;
	/** Sets the flights that stopped the last save, and an empty list clears them. */
	setConflicts: (conflicts: FlightConflict[]) => void;
}

/**
 * What the ticket form does when it is submitted. It MUST stop the browser's own submit on every path,
 * so that nothing is ever posted natively. It clears the last attempt's errors, message and conflicts
 * unless a request is already in flight, and then shows what the outcome says. It returns the outcome,
 * so that the form can move focus.
 */
export async function handleTicketSubmit(
	event: SubmitEventLike,
	handling: TicketSubmitHandling
): Promise<TicketSubmitOutcome> {
	event.preventDefault();
	// A second submit while one runs is ignored by the submitter, and it MUST NOT clear what the first
	// one has shown.
	if (!handling.submitter.busy) {
		handling.setErrors({});
		handling.setMessage('');
		handling.setConflicts([]);
	}
	const outcome = await handling.submitter.submit();
	if (outcome.status === 'invalid' || outcome.status === 'fieldErrors') {
		handling.setErrors(outcome.errors);
	} else if (outcome.status === 'conflict') {
		handling.setConflicts(outcome.conflicts);
		handling.setMessage(outcome.message);
	} else if (outcome.status === 'message') {
		handling.setMessage(outcome.message);
	}
	return outcome;
}

/** What a delete came to. */
export type TicketDeleteOutcome =
	{ status: 'ignored' } | { status: 'message'; message: string } | { status: 'done' };

export interface TicketDeleteSubmitterOptions {
	/** Sends the delete, with the page's `fetch`. */
	remove: () => Promise<TicketWriteResult>;
	/** Goes on to the flight list and closes the dialog. It is awaited while the guard is still set. */
	onDeleted: () => Promise<void>;
	onBusyChange?: (busy: boolean) => void;
}

/** The delete dialog's submit, with the same guard as the form's. */
export function createTicketDeleteSubmitter(options: TicketDeleteSubmitterOptions) {
	const guard = createGuard(options.onBusyChange);
	return {
		get busy() {
			return guard.busy;
		},
		async submit(): Promise<TicketDeleteOutcome> {
			const ran = await guard.run(async (): Promise<TicketDeleteOutcome> => {
				const result = await options.remove();
				if (result.status === 'fieldErrors') {
					return { status: 'message', message: TICKET_CLIENT_MESSAGES.badRequest(undefined) };
				}
				if (result.status !== 'ok') return { status: 'message', message: result.message };
				try {
					await options.onDeleted();
				} catch {
					return { status: 'message', message: TICKET_CLIENT_MESSAGES.deletedButStale };
				}
				return { status: 'done' };
			});
			return ran.ran ? ran.value : { status: 'ignored' };
		}
	};
}

export interface TicketDeleteHandling {
	/** The delete dialog's submitter, from `createTicketDeleteSubmitter`. */
	submitter: { readonly busy: boolean; submit(): Promise<TicketDeleteOutcome> };
	/** Sets the message shown in the dialog, and an empty one clears it. */
	setMessage: (message: string) => void;
}

/**
 * What the delete dialog does when Delete is clicked: it clears the last message unless a request is
 * already in flight, sends the delete, and shows a message if the delete did not go through. It returns
 * the outcome, so that the dialog can move focus.
 */
export async function handleTicketDelete(
	handling: TicketDeleteHandling
): Promise<TicketDeleteOutcome> {
	if (!handling.submitter.busy) handling.setMessage('');
	const outcome = await handling.submitter.submit();
	if (outcome.status === 'message') handling.setMessage(outcome.message);
	return outcome;
}
