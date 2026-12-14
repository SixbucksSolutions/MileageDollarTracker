import { describe, expect, it } from 'vitest';
import { error, isHttpError, isRedirect, redirect } from '@sveltejs/kit';
import {
	API_MESSAGES,
	READ_MESSAGES,
	classifyAnswer,
	failureMessage,
	fieldErrorsOf,
	readJson,
	readProblem,
	sendRequest,
	write
} from './api-client.ts';
import { UNSERVED_VERSION_TYPE } from './api.ts';

function problem(status: number, body: unknown): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'content-type': 'application/problem+json; charset=utf-8' }
	});
}

function json(status: number, body: unknown = {}): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'content-type': 'application/json' }
	});
}

describe('readProblem', () => {
	it('reads the type, detail and errors of a problem answer', async () => {
		const read = await readProblem(
			problem(400, {
				type: 'urn:fictional:example',
				detail: 'Fictional detail',
				errors: { a: 'b' }
			})
		);
		expect(read?.type).toBe('urn:fictional:example');
		expect(read?.detail).toBe('Fictional detail');
		expect(read?.errors).toEqual({ a: 'b' });
		expect(read?.body.detail).toBe('Fictional detail');
	});

	it('ignores a field of the wrong kind', async () => {
		const read = await readProblem(problem(400, { type: 7, detail: 7, errors: [] }));
		expect(read).not.toBeNull();
		expect(read?.type).toBeUndefined();
		expect(read?.detail).toBeUndefined();
		expect(read?.errors).toBeUndefined();
	});

	it('returns null for an answer that is not problem JSON, or whose body is not an object', async () => {
		expect(await readProblem(json(400, { detail: 'x' }))).toBeNull();
		expect(await readProblem(problem(400, [1]))).toBeNull();
		const broken = new Response('{', {
			status: 400,
			headers: { 'content-type': 'application/problem+json' }
		});
		expect(await readProblem(broken)).toBeNull();
	});
});

describe('classifyAnswer', () => {
	it('is a success only for the success status that looks like the API', async () => {
		expect(await classifyAnswer(json(201), 201)).toEqual({ kind: 'success' });
		expect(await classifyAnswer(new Response(null, { status: 204 }), 204)).toEqual({
			kind: 'success'
		});
		const html = new Response('<html>', { status: 200, headers: { 'content-type': 'text/html' } });
		expect(await classifyAnswer(html, 200)).toEqual({ kind: 'unexpected', status: 200 });
		const redirected = json(200);
		Object.defineProperty(redirected, 'redirected', { value: true });
		expect(await classifyAnswer(redirected, 200)).toEqual({ kind: 'unexpected', status: 200 });
	});

	it('reads an unfollowed redirect, a 401 and a 403 as a sign-in that has ended', async () => {
		const opaque = new Response(null, { status: 200 });
		Object.defineProperty(opaque, 'type', { value: 'opaqueredirect' });
		expect(await classifyAnswer(opaque, 200)).toEqual({ kind: 'signedOut' });
		expect(await classifyAnswer(new Response(null, { status: 401 }), 200)).toEqual({
			kind: 'signedOut'
		});
		expect(await classifyAnswer(new Response(null, { status: 403 }), 200)).toEqual({
			kind: 'signedOut'
		});
	});

	it('gives a 400, 404 and 409 their problem body, and null when there is none', async () => {
		const bad = await classifyAnswer(problem(400, { detail: 'Fictional' }), 201);
		expect(bad.kind === 'badRequest' && bad.problem?.detail).toBe('Fictional');
		const missing = await classifyAnswer(problem(404, { type: 'urn:fictional:gone' }), 200);
		expect(missing.kind === 'notFound' && missing.problem?.type).toBe('urn:fictional:gone');
		const plain = await classifyAnswer(new Response('', { status: 404 }), 200);
		expect(plain).toEqual({ kind: 'notFound', problem: null });
		const conflict = await classifyAnswer(problem(409, { duplicates: [] }), 201);
		expect(conflict.kind).toBe('conflict');
	});

	it('tells a 404 for an unserved API version from any other 404 by its type', async () => {
		const retired = await classifyAnswer(problem(404, { type: UNSERVED_VERSION_TYPE }), 200);
		expect(retired).toEqual({ kind: 'unservedVersion' });
		const other = await classifyAnswer(problem(404, { type: 'about:blank' }), 200);
		expect(other.kind).toBe('notFound');
	});

	it('names the other statuses', async () => {
		expect(await classifyAnswer(new Response(null, { status: 413 }), 200)).toEqual({
			kind: 'tooLarge'
		});
		expect(await classifyAnswer(new Response(null, { status: 415 }), 200)).toEqual({
			kind: 'notAccepted'
		});
		expect(await classifyAnswer(new Response(null, { status: 500 }), 200)).toEqual({
			kind: 'serverError'
		});
		expect(await classifyAnswer(new Response(null, { status: 503 }), 200)).toEqual({
			kind: 'serverError'
		});
		expect(await classifyAnswer(new Response(null, { status: 418 }), 200)).toEqual({
			kind: 'unexpected',
			status: 418
		});
	});
});

describe('failureMessage', () => {
	it('words each kind, with the resource supplying the 413 sentence', () => {
		const large = 'Fictional too large.';
		expect(failureMessage({ kind: 'signedOut' }, 401, large)).toBe(API_MESSAGES.refused);
		expect(failureMessage({ kind: 'notFound', problem: null }, 404, large)).toBe(
			API_MESSAGES.notServed
		);
		expect(failureMessage({ kind: 'unservedVersion' }, 404, large)).toBe(API_MESSAGES.updated);
		expect(API_MESSAGES.updated).toBe('This app was updated. Reload the page and try again.');
		expect(failureMessage({ kind: 'tooLarge' }, 413, large)).toBe(large);
		expect(failureMessage({ kind: 'notAccepted' }, 415, large)).toBe(API_MESSAGES.notAccepted);
		expect(failureMessage({ kind: 'serverError' }, 500, large)).toBe(API_MESSAGES.serverError);
		expect(failureMessage({ kind: 'conflict', problem: null }, 409, large)).toBe(
			API_MESSAGES.unexpected(409)
		);
		expect(failureMessage({ kind: 'unexpected', status: 418 }, 418, large)).toBe(
			API_MESSAGES.unexpected(418)
		);
	});

	it('words a refusal with and without detail', () => {
		expect(API_MESSAGES.badRequest(undefined)).toBe('The server refused the request.');
		expect(API_MESSAGES.badRequest('')).toBe('The server refused the request.');
		expect(API_MESSAGES.badRequest('Fictional')).toBe('The server refused the request: Fictional');
	});
});

describe('sendRequest and write', () => {
	const messages = { network: 'Fictional network.', tooLarge: 'Fictional too large.' };
	const fields: ReadonlySet<string> = new Set(['a']);

	it('turns a thrown fetch into null, and a write of it into the network message', async () => {
		const failing = () => Promise.reject(new Error('offline'));
		expect(await sendRequest(failing, '/x', {})).toBeNull();
		const result = await write(failing, '/x', {}, { success: 200, gone: null, messages, fields });
		expect(result).toEqual({ status: 'failed', message: 'Fictional network.' });
	});

	it('keeps only the form fields of a 400, and falls back to its detail', async () => {
		const withErrors = () => Promise.resolve(problem(400, { errors: { a: 'Fix a', z: 'Other' } }));
		expect(
			await write(withErrors, '/x', {}, { success: 200, gone: null, messages, fields })
		).toEqual({ status: 'fieldErrors', errors: { a: 'Fix a' } });
		const withDetail = () =>
			Promise.resolve(problem(400, { errors: { z: 'Other' }, detail: 'Why' }));
		expect(
			await write(withDetail, '/x', {}, { success: 200, gone: null, messages, fields })
		).toEqual({ status: 'failed', message: 'The server refused the request: Why' });
	});

	it('reads a 404 as a missing row only when the write has a row to miss', async () => {
		const missing = () => Promise.resolve(new Response('', { status: 404 }));
		expect(
			await write(missing, '/x', {}, { success: 200, gone: 'Gone.', messages, fields })
		).toEqual({ status: 'notFound', message: 'Gone.' });
		expect(await write(missing, '/x', {}, { success: 201, gone: null, messages, fields })).toEqual({
			status: 'failed',
			message: API_MESSAGES.notServed
		});
	});

	it('says the app was updated on a 404 for an unserved version, even for a write with a row', async () => {
		const retired = () => Promise.resolve(problem(404, { type: UNSERVED_VERSION_TYPE }));
		expect(
			await write(retired, '/x', {}, { success: 200, gone: 'Gone.', messages, fields })
		).toEqual({ status: 'failed', message: API_MESSAGES.updated });
	});

	it('is ok on the success answer', async () => {
		const ok = () => Promise.resolve(json(200));
		expect(await write(ok, '/x', {}, { success: 200, gone: null, messages, fields })).toEqual({
			status: 'ok'
		});
	});
});

describe('fieldErrorsOf', () => {
	it('keeps non-empty string messages of known fields', () => {
		expect(fieldErrorsOf({ a: 'x', b: 'y', c: '' }, new Set(['a', 'c']))).toEqual({ a: 'x' });
		expect(fieldErrorsOf(undefined, new Set(['a']))).toEqual({});
	});
});

describe('readJson', () => {
	/** A fake `fetch` that answers every request with `response`, and records what it was sent. */
	function answering(response: Response) {
		const calls: { path: string; init: RequestInit | undefined }[] = [];
		const fetchFn = (path: string, init?: RequestInit) => {
			calls.push({ path, init });
			return Promise.resolve(response);
		};
		return { fetchFn, calls };
	}

	/** Runs a read that MUST fail, and returns the status and message of SvelteKit's error. */
	async function failure(
		response: Response | null,
		options: Parameters<typeof readJson>[2] = {}
	): Promise<{ status: number; message: string }> {
		const fetchFn =
			response === null
				? () => Promise.reject(new TypeError('Failed to fetch'))
				: () => Promise.resolve(response);
		try {
			await readJson(fetchFn, '/x', options);
		} catch (thrown) {
			if (!isHttpError(thrown)) throw thrown;
			return { status: thrown.status, message: thrown.body.message };
		}
		throw new Error('The read did not fail.');
	}

	it('sends a GET for JSON that follows no redirect, to the path it is given', async () => {
		const { fetchFn, calls } = answering(json(200, []));
		await readJson(fetchFn, '/api/fictional/flights');
		expect(calls).toHaveLength(1);
		expect(calls[0]?.path).toBe('/api/fictional/flights');
		expect(calls[0]?.init).toMatchObject({
			method: 'GET',
			redirect: 'manual',
			headers: { accept: 'application/json' }
		});
	});

	it('returns the body of a 200 of JSON', async () => {
		const body = { flights: [{ origin: 'SFO', destination: 'ORD', departureDate: '2099-01-01' }] };
		const response = new Response(JSON.stringify(body), {
			status: 200,
			headers: { 'content-type': 'application/json; charset=utf-8' }
		});
		expect(await readJson(answering(response).fetchFn, '/x')).toEqual(body);
	});

	it('returns what parse makes of the body', async () => {
		const parse = (body: unknown) => (body as { count: number }).count * 2;
		expect(await readJson(answering(json(200, { count: 2 })).fetchFn, '/x', { parse })).toBe(4);
	});

	it('lets a SvelteKit error or redirect that parse throws pass through unchanged', async () => {
		const notFound = () => error(404, 'Fictional row not found.');
		expect(await failure(json(200, {}), { parse: notFound })).toEqual({
			status: 404,
			message: 'Fictional row not found.'
		});
		const moved = () => redirect(307, '/flights');
		let thrown: unknown;
		try {
			await readJson(() => Promise.resolve(json(200, {})), '/x', { parse: moved });
		} catch (caught) {
			thrown = caught;
		}
		expect(isRedirect(thrown) && thrown.status === 307 && thrown.location).toBe('/flights');
	});

	it('fails with the unexpected-answer message when parse throws', async () => {
		const parse = () => {
			throw new Error('Not a flight list');
		};
		expect(await failure(json(200, {}), { parse })).toEqual({
			status: 502,
			message: API_MESSAGES.unexpected(200)
		});
	});

	it('checks the media type before parsing, and refuses a 200 that is not JSON', async () => {
		const html = new Response('<html>', { status: 200, headers: { 'content-type': 'text/html' } });
		expect(await failure(html)).toEqual({ status: 502, message: API_MESSAGES.unexpected(200) });
		const none = new Response('[]', { status: 200 });
		expect(await failure(none)).toEqual({ status: 502, message: API_MESSAGES.unexpected(200) });
	});

	it('refuses a 200 of JSON whose body does not parse', async () => {
		const broken = new Response('{', {
			status: 200,
			headers: { 'content-type': 'application/json' }
		});
		expect(await failure(broken)).toEqual({ status: 502, message: API_MESSAGES.unexpected(200) });
	});

	it('refuses a 200 that a followed redirect led to', async () => {
		const redirected = json(200, []);
		Object.defineProperty(redirected, 'redirected', { value: true });
		expect(await failure(redirected)).toEqual({
			status: 502,
			message: API_MESSAGES.unexpected(200)
		});
	});

	it('says to reload the page to sign in again on a redirect, a 401 or a 403', async () => {
		const opaque = new Response(null, { status: 200 });
		Object.defineProperty(opaque, 'type', { value: 'opaqueredirect' });
		Object.defineProperty(opaque, 'status', { value: 0 });
		expect(await failure(opaque)).toEqual({ status: 401, message: READ_MESSAGES.signedOut });
		expect(await failure(new Response(null, { status: 401 }))).toEqual({
			status: 401,
			message: READ_MESSAGES.signedOut
		});
		expect(await failure(new Response(null, { status: 403 }))).toEqual({
			status: 403,
			message: READ_MESSAGES.signedOut
		});
		expect(READ_MESSAGES.signedOut).toContain('Reload the page to sign in again.');
	});

	it("gives a 404 the caller's message", async () => {
		const missing = problem(404, { type: 'about:blank', title: 'Not Found' });
		expect(await failure(missing, { notFound: 'Flight not found.' })).toEqual({
			status: 404,
			message: 'Flight not found.'
		});
	});

	it('reads a 404 with no message from the caller as the wrong address', async () => {
		expect(await failure(new Response('', { status: 404 }))).toEqual({
			status: 404,
			message: API_MESSAGES.notServed
		});
	});

	it('says the app was updated on a 404 for an unserved version, even with a message for a 404', async () => {
		const retired = problem(404, { type: UNSERVED_VERSION_TYPE });
		expect(await failure(retired, { notFound: 'Flight not found.' })).toEqual({
			status: 404,
			message: 'This app was updated. Reload the page and try again.'
		});
	});

	it('says the server could not be reached when fetch throws', async () => {
		expect(await failure(null)).toEqual({ status: 503, message: READ_MESSAGES.network });
	});

	it('words a 5xx, a 400 and any other answer', async () => {
		expect(await failure(new Response(null, { status: 500 }))).toEqual({
			status: 500,
			message: API_MESSAGES.serverError
		});
		expect(await failure(new Response(null, { status: 503 }))).toEqual({
			status: 503,
			message: API_MESSAGES.serverError
		});
		expect(await failure(problem(400, { detail: 'Fictional detail' }))).toEqual({
			status: 400,
			message: 'The server refused the request: Fictional detail'
		});
		expect(await failure(new Response(null, { status: 418 }))).toEqual({
			status: 418,
			message: API_MESSAGES.unexpected(418)
		});
		expect(await failure(new Response(null, { status: 413 }))).toEqual({
			status: 413,
			message: API_MESSAGES.unexpected(413)
		});
		expect(await failure(problem(409, {}))).toEqual({
			status: 409,
			message: API_MESSAGES.unexpected(409)
		});
		expect(await failure(new Response(null, { status: 415 }))).toEqual({
			status: 415,
			message: API_MESSAGES.notAccepted
		});
		expect(await failure(new Response(null, { status: 204 }))).toEqual({
			status: 502,
			message: API_MESSAGES.unexpected(204)
		});
	});
});
