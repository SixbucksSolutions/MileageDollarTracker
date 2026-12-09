import { error, redirect } from '@sveltejs/kit';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	api,
	isJsonRequest,
	json,
	methodNotAllowed,
	noContent,
	problem,
	readJson
} from './api-response.ts';
import { apiEvent, corsHeaders } from './test-support/api-request.ts';

afterEach(() => {
	vi.restoreAllMocks();
});

type Event = Parameters<ReturnType<typeof api>>[0];

describe('problem', () => {
	it('builds RFC 9457 problem JSON with type, title, status and detail', async () => {
		const response = problem(404, 'Flight not found.');
		expect(response.status).toBe(404);
		expect(response.headers.get('content-type')).toBe('application/problem+json');
		expect(response.headers.get('cache-control')).toBe('no-store');
		expect(await response.json()).toEqual({
			type: 'about:blank',
			title: 'Not Found',
			status: 404,
			detail: 'Flight not found.'
		});
	});

	it('adds an errors object for a 400, and any extra headers', async () => {
		const response = problem(400, 'Bad.', {
			errors: { origin: 'Bad origin.' },
			headers: { allow: 'GET' }
		});
		expect(response.headers.get('allow')).toBe('GET');
		expect(await response.json()).toEqual({
			type: 'about:blank',
			title: 'Bad Request',
			status: 400,
			detail: 'Bad.',
			errors: { origin: 'Bad origin.' }
		});
	});

	it('keeps a field named __proto__ as an ordinary key of errors', async () => {
		const response = problem(400, 'Bad.', {
			errors: Object.fromEntries([['__proto__', 'This field is not part of a flight.']])
		});
		const body = await response.json<{ errors: object }>();
		expect(Object.keys(body.errors)).toEqual(['__proto__']);
	});
});

describe('json and noContent', () => {
	it('send JSON with no-store and no CORS header', async () => {
		const response = json([1], { status: 201, headers: { location: '/x' } });
		expect(response.status).toBe(201);
		expect(response.headers.get('content-type')).toBe('application/json');
		expect(response.headers.get('location')).toBe('/x');
		expect(corsHeaders(response)).toEqual([]);
		expect(await response.json()).toEqual([1]);
	});

	it('sends 204 with no body and no content type', async () => {
		const response = noContent();
		expect(response.status).toBe(204);
		expect(await response.text()).toBe('');
		expect(response.headers.get('content-type')).toBeNull();
	});
});

describe('api', () => {
	const event = apiEvent('/api/x') as unknown as Event;

	it('passes a handler’s answer through', async () => {
		const response = await api(() => json({ ok: true }))(event);
		expect(response.status).toBe(200);
	});

	it('answers an error() thrown below it as problem JSON, with its status and message', async () => {
		const response = await api(() => error(404, 'Flight not found.'))(event);
		expect(response.status).toBe(404);
		expect(response.headers.get('content-type')).toBe('application/problem+json');
		expect(await response.json()).toMatchObject({ status: 404, detail: 'Flight not found.' });
	});

	it('answers anything else as a 500 that says nothing about the cause', async () => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		const secret = new Error('D1_ERROR: CHECK constraint failed: flights.price_cents at /srv/db');
		secret.stack = 'Error: at /srv/app/secret.js:1:1';
		const response = await api(() => {
			throw secret;
		})(event);
		expect(response.status).toBe(500);
		expect(response.headers.get('content-type')).toBe('application/problem+json');
		const text = await response.text();
		expect(JSON.parse(text)).toEqual({
			type: 'about:blank',
			title: 'Internal Server Error',
			status: 500,
			detail: 'The server could not complete the request.'
		});
		expect(text).not.toMatch(/D1_ERROR|CHECK|price_cents|secret|\/srv/);
		expect(log).toHaveBeenCalledOnce();
	});

	it('answers an error(500) with the same generic 500', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const response = await api(() => error(500, 'Detail that must not leak: flights.uuid'))(event);
		expect(response.status).toBe(500);
		expect(await response.text()).not.toContain('flights.uuid');
	});

	it('rethrows a redirect, because the API has none', async () => {
		await expect(api(() => redirect(303, '/flights'))(event)).rejects.toMatchObject({
			status: 303
		});
	});
});

describe('methodNotAllowed', () => {
	it('answers 405 as problem JSON with an Allow header that lists the given methods', async () => {
		const handler = methodNotAllowed(['GET', 'HEAD', 'POST']);
		const response = await handler(apiEvent('/api/x', { method: 'DELETE' }) as unknown as Event);
		expect(response.status).toBe(405);
		expect(response.headers.get('content-type')).toBe('application/problem+json');
		expect(response.headers.get('allow')).toBe('GET, HEAD, POST');
		expect(corsHeaders(response)).toEqual([]);
		expect(await response.json()).toMatchObject({
			status: 405,
			detail: 'The DELETE method is not allowed here.'
		});
	});
});

describe('isJsonRequest', () => {
	const typed = (type?: string) =>
		new Request('https://app.example.test/', {
			method: 'POST',
			headers: type === undefined ? {} : { 'content-type': type }
		});

	it.each([
		'application/json',
		'application/json; charset=utf-8',
		'application/json;charset=UTF-8',
		'APPLICATION/JSON',
		'  application/json  '
	])('accepts %j', (type) => {
		expect(isJsonRequest(typed(type))).toBe(true);
	});

	it.each([
		undefined,
		'',
		'text/plain',
		'application/x-www-form-urlencoded',
		'multipart/form-data; boundary=x',
		'application/jsonp',
		'application/json-patch+json',
		'application/vnd.api+json',
		'text/json',
		'text/plain; application/json'
	])('refuses %j', (type) => {
		expect(isJsonRequest(typed(type))).toBe(false);
	});
});

describe('readJson', () => {
	const withBody = (body: string) =>
		new Request('https://app.example.test/', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body
		});

	it('returns the parsed body', async () => {
		expect(await readJson(withBody('{"a":1}'))).toEqual({ ok: true, body: { a: 1 } });
	});

	it.each(['', '{', 'nope'])('answers 400 as problem JSON for %j', async (body) => {
		const result = await readJson(withBody(body));
		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.response.status).toBe(400);
			expect(result.response.headers.get('content-type')).toBe('application/problem+json');
		}
	});
});
