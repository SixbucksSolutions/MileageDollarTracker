// The browser's side of the PQP activity API: the three writes the pages make, and the submitters
// that wrap them. It follows `flight-client.ts`, and each of its rules holds here.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - Every write goes through the API, at the path `api.ts` builds from `API_VERSION`. This file
//   MUST NOT spell out the date.
// - `POST` and `PUT` MUST send `Content-Type: application/json`. The body holds the five editable
//   fields and nothing else, so the API never refuses it for its shape.
// - A function here takes the `fetch` to use and never throws: a network failure, an error answer
//   and an answer the app does not understand are each a result with a message to show. The result
//   MUST be shown, so that nothing fails silently.
// - The server stays authoritative. A 400 gives the server's message for each field it refused, and
//   the page shows it beside the field and keeps what the person typed.
// - A submit MUST be ignored while an earlier one is in flight, and the flag MUST stay set until the
//   page has gone on to the activity list, because a click between the answer and the navigation
//   would send the write a second time. The guard is the flight pages' own, `createGuard`.
// - The add form MUST make one `Idempotency-Key` when it opens, with `activityAdder`, and send it
//   on every attempt from that form, as the flight's add form does.
// - This file MUST stay usable from both the client and the server, so it MUST NOT import anything
//   from `src/lib/server/`, and it MUST NOT reach `airports.ts`.
import type { ActivityFormErrors, ActivityFormResult, ActivityFormValue } from './activity-form.ts';
import { pqpActivityItemPath, pqpActivityPath } from './api.ts';
import { API_MESSAGES, JSON_HEADERS, REDIRECT, write, type ApiFetch } from './api-client.ts';
import { createGuard, keyFailure } from './flight-client.ts';
import {
	IDEMPOTENCY_KEY_HEADER,
	idempotencyKeyHeaderValue,
	newIdempotencyKey
} from './idempotency-key.ts';
import { PQP_ACTIVITY_EDITABLE_FIELDS } from './pqp-activity-json.ts';

/** The part of `fetch` this file uses, so that a test can pass a fake one. */
export type ActivityFetch = ApiFetch;

/** The messages for an answer that has no field to blame. */
export const ACTIVITY_CLIENT_MESSAGES = {
	...API_MESSAGES,
	// The add form sends one `Idempotency-Key` on every attempt, so adding again from the same form
	// is safe. A reload makes a new key, so the message asks for the list to be checked first.
	networkOnAdd:
		'Could not reach the server, so the PQP activity may not have been saved. You can safely add it again from this form, which cannot save it twice. If the connection is fine and it still fails, check the activity list before you reload the page to sign in again.',
	// A 422 to an add with a key: an earlier attempt from this form saved the row with other values.
	keyReused:
		'An earlier attempt from this form saved the PQP activity with other values, so this one was not saved. Check the activity list, and reload this page to add other PQP activity.',
	// A 409 to an add with a key: an earlier attempt saved the row, which was then deleted.
	addedThenDeleted:
		'An earlier attempt from this form saved the PQP activity, and it has since been deleted, so it was not saved again. Reload this page to add it again.',
	gone: 'This PQP activity no longer exists. Go back to the activity list.',
	goneOnDelete:
		'This PQP activity no longer exists. Close this dialog and reload the page to see the current list.',
	tooLarge: 'The PQP activity is too large for the server to accept.',
	saved:
		'The PQP activity was saved, but the activity list did not open. Open the activity list from the link on this page.',
	deletedButStale:
		'The PQP activity was deleted, but the list could not be refreshed. Reload the page to see the current list.'
} as const;

/** What a write came to. */
export type ActivityWriteResult =
	| { status: 'ok' }
	/** The server's message for each field it refused, keyed by the form's field name. */
	| { status: 'fieldErrors'; errors: ActivityFormErrors }
	/** The row is not there, so there is nothing to change. */
	| { status: 'notFound'; message: string }
	/** The write failed for a reason with no field to blame. */
	| { status: 'failed'; message: string };

/** The body of a `POST` or `PUT`: the five editable fields, in the API's order. */
export type ActivityRequestBody = ActivityFormValue;

/**
 * Builds the JSON body from a row that has passed `parseActivityForm`. Each key is one of the API's
 * editable fields, so the API accepts the body, and a key that is not one is left out.
 */
export function toActivityRequestBody(value: ActivityFormValue): ActivityRequestBody {
	return {
		activityDate: value.activityDate,
		description: value.description,
		pqp: value.pqp,
		pqf: value.pqf,
		annualRecurring: value.annualRecurring
	};
}

const FORM_FIELDS = new Set(PQP_ACTIVITY_EDITABLE_FIELDS);

/** Sends a write and turns its answer into a result, with the activity's own messages. */
function send(
	fetchFn: ActivityFetch,
	path: string,
	init: RequestInit,
	success: number,
	gone: string | null,
	network: string = ACTIVITY_CLIENT_MESSAGES.network
): Promise<ActivityWriteResult> {
	return write(fetchFn, path, init, {
		success,
		gone,
		messages: { network, tooLarge: ACTIVITY_CLIENT_MESSAGES.tooLarge },
		fields: FORM_FIELDS
	});
}

/**
 * Adds a PQP activity row: `POST` to the collection, which answers 201. With `idempotencyKey`, it
 * sends the key in the `Idempotency-Key` header, and words the API's 422 and 409 for a key.
 */
export async function createActivity(
	fetchFn: ActivityFetch,
	value: ActivityFormValue,
	idempotencyKey?: string
): Promise<ActivityWriteResult> {
	const headers: Record<string, string> = { ...JSON_HEADERS };
	if (idempotencyKey !== undefined) {
		headers[IDEMPOTENCY_KEY_HEADER] = idempotencyKeyHeaderValue(idempotencyKey);
	}
	const init = {
		method: 'POST',
		headers,
		redirect: REDIRECT,
		body: JSON.stringify(toActivityRequestBody(value))
	} satisfies RequestInit;
	let answered: Response | undefined;
	const result = await send(
		async (path, request) => (answered = await fetchFn(path, request)),
		pqpActivityPath(),
		init,
		201,
		null,
		ACTIVITY_CLIENT_MESSAGES.networkOnAdd
	);
	if (result.status !== 'failed' || idempotencyKey === undefined) return result;
	return keyFailure(answered, ACTIVITY_CLIENT_MESSAGES) ?? result;
}

/**
 * The add form's save: it makes one `Idempotency-Key`, unless one is given, and sends it with every
 * row it adds. The page calls it once, when the form opens.
 */
export function activityAdder(
	fetchFn: ActivityFetch,
	idempotencyKey: string = newIdempotencyKey()
): (value: ActivityFormValue) => Promise<ActivityWriteResult> {
	return (value) => createActivity(fetchFn, value, idempotencyKey);
}

/** Replaces a row's fields: `PUT` to the row, which answers 200. */
export function updateActivity(
	fetchFn: ActivityFetch,
	id: string,
	value: ActivityFormValue
): Promise<ActivityWriteResult> {
	const init = {
		method: 'PUT',
		headers: JSON_HEADERS,
		redirect: REDIRECT,
		body: JSON.stringify(toActivityRequestBody(value))
	} satisfies RequestInit;
	return send(fetchFn, pqpActivityItemPath(id), init, 200, ACTIVITY_CLIENT_MESSAGES.gone);
}

/** Deletes a row: `DELETE` to the row, which answers 204 with no body. */
export function deleteActivity(fetchFn: ActivityFetch, id: string): Promise<ActivityWriteResult> {
	const init = {
		method: 'DELETE',
		headers: { accept: 'application/json' },
		redirect: REDIRECT
	} satisfies RequestInit;
	return send(fetchFn, pqpActivityItemPath(id), init, 204, ACTIVITY_CLIENT_MESSAGES.goneOnDelete);
}

/** What a submit of the activity form came to. */
export type ActivitySubmitOutcome =
	/** A request was already in flight, so nothing was done. */
	| { status: 'ignored' }
	/** The browser-side check refused the form, so nothing was sent. */
	| { status: 'invalid'; errors: ActivityFormErrors }
	/** The server refused fields; the errors are its own messages. */
	| { status: 'fieldErrors'; errors: ActivityFormErrors }
	/** The write failed with a message to show on the page. */
	| { status: 'message'; message: string }
	/** The write was made and the page has moved on. */
	| { status: 'done' };

export interface ActivitySubmitterOptions {
	/** Reads and checks the form: `parseActivityForm`. */
	parse: (form: FormData) => ActivityFormResult;
	/** Sends the row, with the page's `fetch`: `createActivity` or `updateActivity`. */
	save: (value: ActivityFormValue) => Promise<ActivityWriteResult>;
	/** Goes on to the activity list after a save. It is awaited while the guard is still set. */
	onSaved: () => Promise<void>;
	/** Called with the guard's flag, for the button's `disabled`. */
	onBusyChange?: (busy: boolean) => void;
}

/**
 * The activity form's submit: it checks the form in the browser, sends the row, and goes on to the
 * list when the write is made. A second submit while one runs does nothing.
 */
export function createActivitySubmitter(options: ActivitySubmitterOptions) {
	const guard = createGuard(options.onBusyChange);
	return {
		get busy() {
			return guard.busy;
		},
		async submit(form: FormData): Promise<ActivitySubmitOutcome> {
			const ran = await guard.run(async (): Promise<ActivitySubmitOutcome> => {
				const parsed = options.parse(form);
				if (!parsed.ok) return { status: 'invalid', errors: parsed.errors };
				const result = await options.save(parsed.value);
				if (result.status === 'fieldErrors') return result;
				if (result.status !== 'ok') return { status: 'message', message: result.message };
				try {
					await options.onSaved();
				} catch {
					return { status: 'message', message: ACTIVITY_CLIENT_MESSAGES.saved };
				}
				return { status: 'done' };
			});
			return ran.ran ? ran.value : { status: 'ignored' };
		}
	};
}

/** What a delete came to. */
export type ActivityDeleteOutcome =
	{ status: 'ignored' } | { status: 'message'; message: string } | { status: 'done' };

export interface ActivityDeleteSubmitterOptions {
	/** Sends the delete, with the page's `fetch`. */
	remove: (id: string) => Promise<ActivityWriteResult>;
	/** Refreshes the list and closes the dialog. It is awaited while the guard is still set. */
	onDeleted: () => Promise<void>;
	onBusyChange?: (busy: boolean) => void;
}

/** The delete dialog's submit, with the same guard as the form's. */
export function createActivityDeleteSubmitter(options: ActivityDeleteSubmitterOptions) {
	const guard = createGuard(options.onBusyChange);
	return {
		get busy() {
			return guard.busy;
		},
		async submit(id: string): Promise<ActivityDeleteOutcome> {
			const ran = await guard.run(async (): Promise<ActivityDeleteOutcome> => {
				const result = await options.remove(id);
				if (result.status === 'fieldErrors') {
					return { status: 'message', message: ACTIVITY_CLIENT_MESSAGES.badRequest(undefined) };
				}
				if (result.status !== 'ok') return { status: 'message', message: result.message };
				try {
					await options.onDeleted();
				} catch {
					return { status: 'message', message: ACTIVITY_CLIENT_MESSAGES.deletedButStale };
				}
				return { status: 'done' };
			});
			return ran.ran ? ran.value : { status: 'ignored' };
		}
	};
}

/** The part of a `submit` event that `handleActivitySubmit` uses, so that a test can pass a fake. */
export interface ActivitySubmitEventLike {
	preventDefault(): void;
}

export interface ActivitySubmitHandling {
	/** The activity form's submitter, from `createActivitySubmitter`. */
	submitter: {
		readonly busy: boolean;
		submit(form: FormData): Promise<ActivitySubmitOutcome>;
	};
	/** Reads the form's fields, or returns null when the form is not there. */
	read: () => FormData | null;
	/** Sets the errors shown beside the fields. */
	setErrors: (errors: ActivityFormErrors) => void;
	/** Sets the message shown by the submit button, and an empty one clears it. */
	setMessage: (message: string) => void;
}

/**
 * What the activity form does when it is submitted. It MUST stop the browser's own submit on every
 * path, so that nothing is ever posted natively. It clears the last attempt's errors and message
 * unless a request is already in flight, and then shows what the outcome says: the errors beside
 * their fields, or a message. It returns the outcome, so that the form can move focus.
 */
export async function handleActivitySubmit(
	event: ActivitySubmitEventLike,
	handling: ActivitySubmitHandling
): Promise<ActivitySubmitOutcome> {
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

export interface ActivityDeleteHandling {
	/** The row the dialog shows, or undefined when it shows none. */
	activityId: string | undefined;
	/** The delete dialog's submitter, from `createActivityDeleteSubmitter`. */
	submitter: {
		readonly busy: boolean;
		submit(id: string): Promise<ActivityDeleteOutcome>;
	};
	/** Sets the message shown in the dialog, and an empty one clears it. */
	setMessage: (message: string) => void;
}

/**
 * What the delete dialog does when Delete is clicked: it clears the last message unless a request
 * is already in flight, sends the delete for the row it shows, and shows a message if the delete did
 * not go through. It returns the outcome, so that the dialog can move focus.
 */
export async function handleActivityDeleteClick(
	handling: ActivityDeleteHandling
): Promise<ActivityDeleteOutcome> {
	if (handling.activityId === undefined) return { status: 'ignored' };
	if (!handling.submitter.busy) handling.setMessage('');
	const outcome = await handling.submitter.submit(handling.activityId);
	if (outcome.status === 'message') handling.setMessage(outcome.message);
	return outcome;
}
