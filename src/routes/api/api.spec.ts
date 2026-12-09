import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import '#lib/server/test-support/platform.ts';
import { API_BASE, API_VERSION, flightPath, flightsPath, importsPath } from '#lib/api.ts';
import { apiEvent, corsHeaders, expectProblem } from '#lib/server/test-support/api-request.ts';

// Every module that serves a path under /api/. The keys are read at build time, so this lists the
// endpoints that exist. They are imported after the platform module, which the line above loads.
const modules = import.meta.glob<Record<string, unknown>>('/src/routes/api/**/+server.ts');
const paths = Object.keys(modules).sort();

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

type Handler = (event: never) => Promise<Response>;

describe('API_VERSION', () => {
	it('is a date, and the path helpers build from it', () => {
		expect(API_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}$/);
		expect(API_BASE).toBe(`/api/${API_VERSION}`);
		expect(flightsPath()).toBe(`/api/${API_VERSION}/flights`);
		expect(flightPath('abc')).toBe(`/api/${API_VERSION}/flights/abc`);
		expect(flightPath('a/b?c')).toBe(`/api/${API_VERSION}/flights/a%2Fb%3Fc`);
		expect(importsPath()).toBe(`/api/${API_VERSION}/flights/imports`);
	});

	it('is the only version folder, so that a retired version is not served', () => {
		const folders = readdirSync(new URL('./', import.meta.url), { withFileTypes: true })
			.filter((entry) => entry.isDirectory() && /^\d{4}-\d{2}-\d{2}$/.test(entry.name))
			.map((entry) => entry.name);
		expect(folders).toEqual([API_VERSION]);
	});

	it('names the folder of the routes, so that the two cannot drift', () => {
		const folders = readdirSync(new URL('./', import.meta.url), { withFileTypes: true })
			.filter((entry) => entry.isDirectory() && /^\d{4}-\d{2}-\d{2}$/.test(entry.name))
			.map((entry) => entry.name);
		expect(folders).toContain(API_VERSION);
		expect(paths).toContain(`/src/routes/api/${API_VERSION}/flights/+server.ts`);
		expect(paths).toContain(`/src/routes/api/${API_VERSION}/flights/[id]/+server.ts`);
		expect(paths).toContain(`/src/routes/api/${API_VERSION}/flights/imports/+server.ts`);
	});
});

describe('every endpoint under /api/', () => {
	it('lists the flight endpoints, the import and the catch-all, and nothing else', () => {
		expect(paths).toEqual([
			`/src/routes/api/${API_VERSION}/flights/+server.ts`,
			`/src/routes/api/${API_VERSION}/flights/[id]/+server.ts`,
			`/src/routes/api/${API_VERSION}/flights/imports/+server.ts`,
			'/src/routes/api/[...rest]/+server.ts'
		]);
	});

	it.each(paths)('%s is not prerendered', async (path) => {
		const mod = await modules[path]();
		expect(mod.prerender).toBe(false);
	});

	it.each(paths)('%s exports only what SvelteKit reads', async (path) => {
		const mod = await modules[path]();
		const allowed = new Set([...METHODS, 'OPTIONS', 'HEAD', 'QUERY', 'fallback', 'prerender']);
		expect(Object.keys(mod).filter((name) => !allowed.has(name))).toEqual([]);
	});

	it.each(paths.filter((path) => !path.includes('[...rest]')))(
		'%s lists in Allow exactly the methods it exports, with HEAD for GET',
		async (path) => {
			const mod = await modules[path]();
			const exported = METHODS.filter((method) => method in mod);
			const expected = exported.flatMap((method) =>
				method === 'GET' ? ['GET', 'HEAD'] : [method]
			);
			// A method the endpoint does not have, so that its `fallback` answers.
			const missing = METHODS.find((method) => !(method in mod)) as string;
			const response = await (mod.fallback as Handler)(
				apiEvent('/api/x', { method: missing }) as never
			);
			expect(response.status).toBe(405);
			expect(response.headers.get('allow')).toBe(expected.join(', '));
			expect(mod).not.toHaveProperty('HEAD');
			expect(mod).not.toHaveProperty('OPTIONS');
		}
	);
});

describe('the catch-all under /api/', () => {
	const catchAll = '/src/routes/api/[...rest]/+server.ts';

	it.each([
		['an unknown version', '/api/2025-01-01/flights', '2025-01-01/flights'],
		['the retired version 2026-12-09', '/api/2026-12-09/flights', '2026-12-09/flights'],
		[
			'the retired version’s import',
			'/api/2026-12-09/flights/imports',
			'2026-12-09/flights/imports'
		],
		['a version in the future', '/api/2999-12-31/flights/x', '2999-12-31/flights/x'],
		['a path with no version', '/api/flights', 'flights'],
		['the API root', '/api/', '']
	])('answers %s with 404 as problem JSON for every method', async (_, path, rest) => {
		const { fallback } = (await modules[catchAll]()) as { fallback: Handler };
		for (const method of [...METHODS, 'OPTIONS', 'QUERY']) {
			const response = await fallback(apiEvent(path, { method, params: { rest } }) as never);
			const problem = await expectProblem(response, 404);
			expect(problem.detail).toBe('The API has no such version.');
			expect(corsHeaders(response)).toEqual([]);
		}
	});

	it('answers an unknown resource of the served version with 404 as problem JSON', async () => {
		const { fallback } = (await modules[catchAll]()) as { fallback: Handler };
		const response = await fallback(
			apiEvent(`${API_BASE}/airports`, { params: { rest: `${API_VERSION}/airports` } }) as never
		);
		const problem = await expectProblem(response, 404);
		expect(problem.detail).toBe('There is no such resource in this version of the API.');
	});
});
