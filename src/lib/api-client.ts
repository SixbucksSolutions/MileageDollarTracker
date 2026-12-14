// What the browser's clients share about the API's answers: sending a request, telling what an
// answer means, and the messages for the answers that every resource treats alike. The flight,
// activity and import clients each keep only what is particular to their resource. The pages' loads
// read through `readJson`, which classifies answers exactly as the writes do.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - Every answer MUST be classified here, by `classifyAnswer`, and nowhere else, so that a rule
//   about an answer, such as how a 404 is read, is changed in one place.
// - A function here takes the `fetch` to use. Every one but `readJson` never throws: a network
//   failure is a result. `readJson` throws only SvelteKit's `error`, which a `load` MUST let
//   through, so that SvelteKit shows the message on the error page. The one exception is the root
//   layout's load in `src/routes/+layout.ts`, which reads the footer (card #98) and MUST catch it,
//   so that a failed status read leaves the footer unavailable and the page still draws.
// - This file MUST stay usable from both the client and the server, so it MUST NOT import anything
//   from `src/lib/server/`.
import { error, isHttpError, isRedirect } from '@sveltejs/kit';
import { UNSERVED_VERSION_TYPE } from './api.ts';

/** The part of `fetch` the clients use, so that a test can pass a fake one. */
export type ApiFetch = (input: string, init?: RequestInit) => Promise<Response>;

/** The headers of a write that has a JSON body. */
export const JSON_HEADERS = { 'content-type': 'application/json', accept: 'application/json' };

// A redirect is not followed, so that an expired Access session, which redirects to a login page
// on another origin, is seen as a redirect and not as a failed `fetch` or a page of HTML.
export const REDIRECT = 'manual';

/** The messages for the answers that have no field to blame and that no resource words its own way. */
export const API_MESSAGES = {
	network:
		'Could not reach the server, so the change may not have been made. Check the connection and try again. If the connection is fine, reload the page to sign in again.',
	refused: 'The server refused the request. Reload the page to sign in again.',
	// A 404 whose problem `type` is `UNSERVED_VERSION_TYPE`: this tab's code wrote to an API date
	// the server does not serve, such as one a later deploy retired.
	updated: 'This app was updated. Reload the page and try again.',
	notServed: 'The server has no service for this request. Reload the page and try again.',
	notAccepted: 'The server did not accept the format the app sent. Reload the page and try again.',
	serverError: 'The server had a problem. Try again in a moment.',
	// The status is in the message, because it says more than "an unexpected answer" does.
	unexpected: (status: number) =>
		`The server answered in a way the app did not expect (status ${status}). Reload the page and try again.`,
	badRequest: (detail: string | undefined) =>
		detail === undefined || detail === ''
			? 'The server refused the request.'
			: `The server refused the request: ${detail}`
} as const;

/** The media type of an answer, in lower case and without parameters. */
export function mediaType(response: Response): string | undefined {
	return response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
}

/** The part of an `application/problem+json` answer the clients read. */
export interface Problem {
	/** The problem's `type`, when it is a string. */
	type?: string;
	detail?: string;
	/** The server's message for each field it refused, as the body gave them. */
	errors?: Record<string, string>;
	/** The whole body, for the import's lists of refused items. */
	body: Record<string, unknown>;
}

/** Reads an answer's problem JSON, or returns null for an answer that is not one. */
export async function readProblem(response: Response): Promise<Problem | null> {
	if (mediaType(response) !== 'application/problem+json') return null;
	try {
		const body: unknown = await response.json();
		if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
		const { type, detail, errors } = body as Record<string, unknown>;
		const result: Problem = { body: body as Record<string, unknown> };
		if (typeof type === 'string') result.type = type;
		if (typeof detail === 'string') result.detail = detail;
		if (typeof errors === 'object' && errors !== null && !Array.isArray(errors)) {
			result.errors = errors as Record<string, string>;
		}
		return result;
	} catch {
		return null;
	}
}

/** What an answer means. A client maps each kind to its own result. */
export type Answer =
	/** The one status that means the write was made, and the answer looks like the API's. */
	| { kind: 'success' }
	/** A redirect the browser did not follow, a 401 or a 403: the sign-in has ended. */
	| { kind: 'signedOut' }
	/** A 400, with its problem JSON when it has one. */
	| { kind: 'badRequest'; problem: Problem | null }
	/** A 404 whose problem `type` is `UNSERVED_VERSION_TYPE`: this tab's API date is retired. */
	| { kind: 'unservedVersion' }
	/** Any other 404, with its problem JSON when it has one. */
	| { kind: 'notFound'; problem: Problem | null }
	/** A 409, with its problem JSON when it has one. */
	| { kind: 'conflict'; problem: Problem | null }
	| { kind: 'tooLarge' }
	| { kind: 'notAccepted' }
	| { kind: 'serverError' }
	/** Any other answer, including a success status that does not look like the API's. */
	| { kind: 'unexpected'; status: number };

/**
 * Tells what an answer means. `success` is the one status that means the write was made, and only
 * an answer that looks like the API's counts: a 200 or 201 MUST be `application/json`, and none
 * MUST have followed a redirect. A page of another kind, such as an Access login page that a
 * redirect led to, is `unexpected`, however its status reads. An answer that is a redirect the
 * browser did not follow means the sign-in has ended.
 */
export async function classifyAnswer(response: Response, success: number): Promise<Answer> {
	const { status } = response;
	if (response.type === 'opaqueredirect') return { kind: 'signedOut' };
	if (status === success) {
		const looksLikeTheApi =
			!response.redirected && (success === 204 || mediaType(response) === 'application/json');
		return looksLikeTheApi ? { kind: 'success' } : { kind: 'unexpected', status };
	}
	if (status === 400) return { kind: 'badRequest', problem: await readProblem(response) };
	if (status === 401 || status === 403) return { kind: 'signedOut' };
	if (status === 404) {
		const problem = await readProblem(response);
		if (problem?.type === UNSERVED_VERSION_TYPE) return { kind: 'unservedVersion' };
		return { kind: 'notFound', problem };
	}
	if (status === 409) return { kind: 'conflict', problem: await readProblem(response) };
	if (status === 413) return { kind: 'tooLarge' };
	if (status === 415) return { kind: 'notAccepted' };
	if (status >= 500) return { kind: 'serverError' };
	return { kind: 'unexpected', status };
}

/** The answers that `failureMessage` words: every one but `success` and `badRequest`. */
export type Failure = Exclude<Answer, { kind: 'success' | 'badRequest' }>;

/**
 * The message for an answer that has no field to blame, for the kinds every resource words alike.
 * `tooLarge` is the resource's own sentence. An `unservedVersion` is the same for every resource,
 * so a write of any kind, an add, an edit, a delete or an import, tells the person to reload. A 404
 * here means the app has the wrong address, and a resource that has a row to be missing handles
 * `notFound` before it calls this. A 409 that the resource does not read is unexpected. `success`
 * and `badRequest` are not accepted, because a client reads them itself.
 */
export function failureMessage(answer: Failure, status: number, tooLarge: string): string {
	switch (answer.kind) {
		case 'signedOut':
			return API_MESSAGES.refused;
		case 'unservedVersion':
			return API_MESSAGES.updated;
		case 'notFound':
			return API_MESSAGES.notServed;
		case 'conflict':
			return API_MESSAGES.unexpected(status);
		case 'tooLarge':
			return tooLarge;
		case 'notAccepted':
			return API_MESSAGES.notAccepted;
		case 'serverError':
			return API_MESSAGES.serverError;
		case 'unexpected':
			return API_MESSAGES.unexpected(answer.status);
	}
}

/** Sends one request, and returns its answer or null when `fetch` threw. */
export async function sendRequest(
	fetchFn: ApiFetch,
	path: string,
	init: RequestInit
): Promise<Response | null> {
	try {
		return await fetchFn(path, init);
	} catch {
		return null;
	}
}

/** Keeps the messages that belong to a field of the form, so that no other key reaches the page. */
export function fieldErrorsOf<F extends string>(
	errors: Record<string, string> | undefined,
	fields: ReadonlySet<F>
): Partial<Record<F, string>> {
	const kept: Partial<Record<F, string>> = {};
	for (const [name, message] of Object.entries(errors ?? {})) {
		if (
			(fields as ReadonlySet<string>).has(name) &&
			typeof message === 'string' &&
			message !== ''
		) {
			kept[name as F] = message;
		}
	}
	return kept;
}

/** The messages a write to a resource with rows needs from the resource. */
export interface WriteMessages {
	/** The message for a network failure. */
	network: string;
	/** The resource's sentence for a 413. */
	tooLarge: string;
}

/** What a write to a resource with rows came to; `E` is the form's field errors. */
export type WriteOutcome<E> =
	| { status: 'ok' }
	| { status: 'fieldErrors'; errors: E }
	| { status: 'notFound'; message: string }
	| { status: 'failed'; message: string };

/**
 * Sends a write and turns its answer into a result, for a resource whose 400 names form fields.
 * `gone` says whether a 404 means the row is missing, or that the app has the wrong address.
 */
export async function write<F extends string>(
	fetchFn: ApiFetch,
	path: string,
	init: RequestInit,
	options: {
		success: number;
		gone: string | null;
		messages: WriteMessages;
		fields: ReadonlySet<F>;
	}
): Promise<WriteOutcome<Partial<Record<F, string>>>> {
	const response = await sendRequest(fetchFn, path, init);
	if (response === null) return { status: 'failed', message: options.messages.network };
	const answer = await classifyAnswer(response, options.success);
	if (answer.kind === 'success') return { status: 'ok' };
	if (answer.kind === 'badRequest') {
		const errors = fieldErrorsOf<F>(answer.problem?.errors, options.fields);
		if (Object.keys(errors).length > 0) return { status: 'fieldErrors', errors };
		return { status: 'failed', message: API_MESSAGES.badRequest(answer.problem?.detail) };
	}
	if (answer.kind === 'notFound' && options.gone !== null) {
		return { status: 'notFound', message: options.gone };
	}
	const message = failureMessage(answer, response.status, options.messages.tooLarge);
	return { status: 'failed', message };
}

/** The messages of a read that the writes do not share, because a read changes nothing. */
export const READ_MESSAGES = {
	network:
		'Could not reach the server. Check the connection, then reload the page, which also signs you in again if the sign-in has ended.',
	signedOut: 'The sign-in has ended. Reload the page to sign in again.'
} as const;

/** What `readJson` needs from its caller besides the path. */
export interface ReadOptions<T> {
	/**
	 * The message for a 404 that is not the unserved-version problem, such as "Flight not found."
	 * for a read of one row. Leave it out for a path that always exists, such as a collection, and a
	 * 404 then means the app has the wrong address.
	 */
	notFound?: string;
	/**
	 * Checks the parsed body and returns it as the type the page needs. It MAY throw when the body
	 * is not that type, and the read then fails with the unexpected-answer message. A SvelteKit
	 * `error` or `redirect` that it throws passes through unchanged, so that it can choose its own.
	 * Without it, the body is returned as `T` unchecked.
	 */
	parse?: (body: unknown) => T;
}

/**
 * The status the error page gets for a read that got an answer and failed, from what
 * `classifyAnswer` made of it: the answer's own when it is an error status, 401 for a sign-in that
 * has ended without one, which is a redirect the browser did not follow, and 502 for any other
 * answer, such as a 200 that is not JSON. A read that got no answer gets 503.
 */
function readErrorStatus(answer: Answer, response: Response): number {
	if (response.status >= 400 && response.status <= 599) return response.status;
	if (answer.kind === 'signedOut') return 401;
	return 502;
}

/**
 * Reads one resource of the API for a page's universal `load`, and returns its body.
 *
 * Call it with the `fetch` that SvelteKit gives the `load`, and a path built by a function in
 * `api.ts`, such as `readJson(fetch, flightsPath())`. It sends a `GET` that follows no redirect, as
 * the writes do. A 200 of `application/json` that parses is the data, run through `parse` when one
 * is given. Every other outcome throws SvelteKit's `error`, which the root `+error.svelte` shows:
 *
 * - A 404 whose problem `type` is `UNSERVED_VERSION_TYPE` gives "This app was updated. Reload the
 *   page and try again."
 * - Any other 404 gives `options.notFound`, so a load of one row turns a missing row into its own
 *   message, such as `readJson(fetch, flightPath(id), { notFound: 'Flight not found.' })`. Without
 *   it, a 404 means the app has the wrong address.
 * - A redirect, which is how an expired Access sign-in answers, a 401 and a 403 say to reload the
 *   page to sign in again.
 * - A network failure, a 5xx, a 200 that is not JSON or does not parse, and any other answer each
 *   give their message, worded as `failureMessage` words it for a write.
 *
 * A caller MUST NOT catch what it throws, or the failure would not reach the page. The one
 * sanctioned catch is the root layout's load in `src/routes/+layout.ts`, which reads the footer
 * (card #98): an error there would replace the whole page, so it gives the footer's unavailable
 * values instead.
 */
export async function readJson<T = unknown>(
	fetchFn: ApiFetch,
	path: string,
	options: ReadOptions<T> = {}
): Promise<T> {
	const response = await sendRequest(fetchFn, path, {
		method: 'GET',
		headers: { accept: 'application/json' },
		redirect: REDIRECT
	});
	if (response === null) error(503, READ_MESSAGES.network);
	const answer = await classifyAnswer(response, 200);
	const status = readErrorStatus(answer, response);
	if (answer.kind === 'success') {
		let body: unknown;
		try {
			body = await response.json();
		} catch {
			error(502, API_MESSAGES.unexpected(response.status));
		}
		if (options.parse === undefined) return body as T;
		try {
			return options.parse(body);
		} catch (thrown) {
			if (isHttpError(thrown) || isRedirect(thrown)) throw thrown;
			error(502, API_MESSAGES.unexpected(response.status));
		}
	}
	if (answer.kind === 'signedOut') error(status, READ_MESSAGES.signedOut);
	if (answer.kind === 'badRequest') error(status, API_MESSAGES.badRequest(answer.problem?.detail));
	if (answer.kind === 'notFound') error(status, options.notFound ?? API_MESSAGES.notServed);
	error(status, failureMessage(answer, response.status, API_MESSAGES.unexpected(413)));
}
