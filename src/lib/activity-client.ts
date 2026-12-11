// The browser's side of the PQP activity API: the three writes the pages make, and the submitters
// that wrap them. It follows `flight-client.ts`, and each of its rules holds here.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - Every write goes through the API, at the path `api.ts` builds from `API_VERSION`. This file
//   MUST NOT spell out the date.
// - `POST` and `PUT` MUST send `Content-Type: application/json`. The body holds the four editable
//   fields and nothing else, so the API never refuses it for its shape.
// - A function here takes the `fetch` to use and never throws: a network failure, an error answer
//   and an answer the app does not understand are each a result with a message to show. The result
//   MUST be shown, so that nothing fails silently.
// - The server stays authoritative. A 400 gives the server's message for each field it refused, and
//   the page shows it beside the field and keeps what the person typed.
// - A submit MUST be ignored while an earlier one is in flight, and the flag MUST stay set until the
//   page has gone on to the activity list, because a click between the answer and the navigation
//   would send the write a second time. The guard is the flight pages' own, `createGuard`.
// - This file MUST stay usable from both the client and the server, so it MUST NOT import anything
//   from `src/lib/server/`, and it MUST NOT reach `airports.ts`.
import type { ActivityFormErrors, ActivityFormResult, ActivityFormValue } from './activity-form.ts';
import { pqpActivityItemPath, pqpActivityPath } from './api.ts';
import { API_MESSAGES, JSON_HEADERS, REDIRECT, write, type ApiFetch } from './api-client.ts';
import { createGuard } from './flight-client.ts';
import { PQP_ACTIVITY_EDITABLE_FIELDS } from './pqp-activity-json.ts';

/** The part of `fetch` this file uses, so that a test can pass a fake one. */
export type ActivityFetch = ApiFetch;

/** The messages for an answer that has no field to blame. */
export const ACTIVITY_CLIENT_MESSAGES = {
	...API_MESSAGES,
	// The message tells the person to check the activity list before adding the row again.
	networkOnAdd:
		'Could not reach the server, so the PQP activity may already have been saved. Check the activity list before adding it again. If the connection is fine, reload the page to sign in again.',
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

/** The body of a `POST` or `PUT`: the four editable fields, in the API's order. */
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
		pqf: value.pqf
	};
}

const FORM_FIELDS: ReadonlySet<string> = new Set(PQP_ACTIVITY_EDITABLE_FIELDS);

/** Sends a write and turns its answer into a result, with the activity's own messages. */
function send(
	fetchFn: ActivityFetch,
	path: string,
	init: RequestInit,
	success: number,
	gone: string | null,
	network: string = ACTIVITY_CLIENT_MESSAGES.network
): Promise<ActivityWriteResult> {
	return write<ActivityFormErrors>(fetchFn, path, init, {
		success,
		gone,
		messages: { network, tooLarge: ACTIVITY_CLIENT_MESSAGES.tooLarge },
		fields: FORM_FIELDS
	});
}

/** Adds a PQP activity row: `POST` to the collection, which answers 201. */
export function createActivity(
	fetchFn: ActivityFetch,
	value: ActivityFormValue
): Promise<ActivityWriteResult> {
	const init = {
		method: 'POST',
		headers: JSON_HEADERS,
		redirect: REDIRECT,
		body: JSON.stringify(toActivityRequestBody(value))
	} satisfies RequestInit;
	return send(fetchFn, pqpActivityPath(), init, 201, null, ACTIVITY_CLIENT_MESSAGES.networkOnAdd);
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
