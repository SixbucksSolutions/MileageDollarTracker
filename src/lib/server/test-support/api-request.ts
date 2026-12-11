// Test support: a request to an API endpoint, as a handler receives it, and a check of an answer.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// This file MUST NOT be imported by code that ships in the Worker.
import { expect } from 'vitest';

/** The origin of every test request. It is fictional. */
export const ORIGIN = 'https://app.example.test';

/** What a test says about the request it sends. */
export interface ApiCall {
	method?: string;
	/** The route's parameters, such as `{ id }`. */
	params?: Record<string, string>;
	/** A value to send as the JSON body, with `Content-Type: application/json` unless one is given. */
	json?: unknown;
	/** A body to send as it is. */
	body?: BodyInit;
	headers?: Record<string, string>;
}

/** Builds the minimal `RequestEvent` that an endpoint reads: the request, its URL and its params. */
export function apiEvent(path: string, call: ApiCall = {}) {
	const url = new URL(path, ORIGIN);
	const headers = new Headers(call.headers);
	let body = call.body;
	if (call.json !== undefined) {
		body = JSON.stringify(call.json);
		if (!headers.has('content-type')) headers.set('content-type', 'application/json');
	}
	const request = new Request(url, { method: call.method ?? 'GET', headers, body });
	return { request, url, params: call.params ?? {}, locals: {}, route: { id: null } };
}

/** The headers a CORS answer would carry, which no API answer has. */
export function corsHeaders(response: Response): string[] {
	return [...response.headers.keys()].filter((name) => name.startsWith('access-control-'));
}

/** What an RFC 9457 answer holds, beyond the fields every answer has. */
export interface Problem {
	type: string;
	title: string;
	status: number;
	detail: string;
	errors?: Record<string, string>;
}

/**
 * Checks that an answer is problem JSON with the given status, with no CORS header and `no-store`,
 * and returns its body.
 */
export async function expectProblem(
	response: Response,
	status: number,
	type = 'about:blank'
): Promise<Problem> {
	expect(response.status).toBe(status);
	expect(response.headers.get('content-type')).toBe('application/problem+json');
	expect(response.headers.get('cache-control')).toBe('no-store');
	expect(corsHeaders(response)).toEqual([]);
	const body = await response.json<Problem>();
	expect(body).toMatchObject({ type, status });
	expect(typeof body.title).toBe('string');
	expect(typeof body.detail).toBe('string');
	return body;
}

/** A copy of an object without one key, to send a body that leaves a field out. */
export function omit<T extends object, K extends keyof T>(value: T, key: K): Omit<T, K> {
	const copy = { ...value };
	delete copy[key];
	return copy;
}
