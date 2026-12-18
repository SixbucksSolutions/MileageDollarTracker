import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	flightPath,
	flightsPath,
	importsPath,
	pqpActivityItemPath,
	pqpActivityPath,
	statusPath,
	yearPath,
	yearsPath
} from '#lib/api.ts';
import { DEV_IDENTITY } from '#lib/server/dev-access.ts';
import { setWorkerEnv } from '#lib/server/test-support/platform.ts';

// The Worker's variables, as hooks.server.ts reads them from cloudflare:workers, are set with
// setWorkerEnv, using fictional values. See test-support/platform.ts for why `vi.mock` is not used.

// SvelteKit's `dev` flag, which each test sets before it imports the hook.
const appEnv = vi.hoisted(() => ({ dev: false }));
vi.mock('$app/env', () => ({
	get dev() {
		return appEnv.dev;
	}
}));

const CONFIGURED = {
	ACCESS_TEAM_DOMAIN: 'example-team.cloudflareaccess.com',
	ACCESS_AUD: '0123456789abcdef'.repeat(4)
};

/** Imports a fresh copy of the hook, as `vite dev` (dev true) or the built Worker would. */
async function loadHandle(dev: boolean) {
	appEnv.dev = dev;
	vi.resetModules();
	return (await import('./hooks.server.ts')).handle;
}

/** Sends one request without a token through the hook. */
async function requestWithoutToken(
	handle: Awaited<ReturnType<typeof loadHandle>>,
	path = '/',
	method = 'GET'
) {
	const url = new URL(path, 'https://app.example.test/');
	const event = {
		request: new Request(url, { method }),
		url,
		locals: {} as App.Locals
	};
	const resolve = vi.fn(() => Promise.resolve(new Response('Page', { status: 200 })));
	const response = await handle({ event, resolve } as unknown as Parameters<typeof handle>[0]);
	return { response, resolve, locals: event.locals };
}

afterEach(() => {
	vi.restoreAllMocks();
	setWorkerEnv({});
});

/**
 * Spies on console.warn, where the check logs why it refused. A test asserts that reason, so a 403
 * for the wrong reason, such as the hook passing the check the wrong variables, fails the test.
 */
function spyOnRefusals() {
	return vi.spyOn(console, 'warn').mockImplementation(() => {});
}

describe('handle in hooks.server.ts', () => {
	it('answers 403 to a request without a token when dev is false', async () => {
		setWorkerEnv(CONFIGURED);
		const warn = spyOnRefusals();
		const { response, resolve } = await requestWithoutToken(await loadHandle(false));
		expect(response.status).toBe(403);
		expect(resolve).not.toHaveBeenCalled();
		expect(warn).toHaveBeenCalledExactlyOnceWith('Access: refused GET / (missing-token).');
	});

	// Without a token, Cloudflare Access answers before the Worker does, so this is the second line.
	// The hook's refusal is the same for the API as for a page: 403, plain text, nothing resolved.
	it.each([
		['GET', flightsPath()],
		['POST', flightsPath()],
		['GET', flightPath('0aa0aa0a-0aa0-4aa0-8aa0-0aa0aa0aa0aa')],
		['PUT', flightPath('0aa0aa0a-0aa0-4aa0-8aa0-0aa0aa0aa0aa')],
		['DELETE', flightPath('0aa0aa0a-0aa0-4aa0-8aa0-0aa0aa0aa0aa')],
		['OPTIONS', flightsPath()],
		['POST', importsPath()],
		['GET', pqpActivityPath()],
		['POST', pqpActivityPath()],
		['PUT', pqpActivityItemPath('0aa0aa0a-0aa0-4aa0-8aa0-0aa0aa0aa0aa')],
		['DELETE', pqpActivityItemPath('0aa0aa0a-0aa0-4aa0-8aa0-0aa0aa0aa0aa')],
		['GET', yearsPath()],
		['GET', yearPath(2099)],
		['GET', statusPath()],
		['GET', '/api/2026-12-19/flights'],
		['GET', '/api/2026-12-18/flights'],
		['GET', '/api/2026-12-17/flights'],
		['GET', '/api/2026-12-16/flights'],
		['GET', '/api/2026-12-14/flights'],
		['GET', '/api/2026-12-12/flights'],
		['GET', '/api/2026-12-09/flights'],
		['GET', '/api/2026-12-10/flights'],
		['GET', '/api/2025-01-01/flights']
	])('refuses %s %s without a token, as it does a page', async (method, path) => {
		setWorkerEnv(CONFIGURED);
		const warn = spyOnRefusals();
		const { response, resolve } = await requestWithoutToken(await loadHandle(false), path, method);
		expect(response.status).toBe(403);
		expect(response.headers.get('content-type')).toBe('text/plain; charset=utf-8');
		expect(await response.text()).toBe('Forbidden');
		expect(resolve).not.toHaveBeenCalled();
		expect(warn).toHaveBeenCalledExactlyOnceWith(
			`Access: refused ${method} ${path} (missing-token).`
		);
	});

	it.each([
		['the team domain', { ACCESS_AUD: CONFIGURED.ACCESS_AUD }],
		['the AUD', { ACCESS_TEAM_DOMAIN: CONFIGURED.ACCESS_TEAM_DOMAIN, ACCESS_AUD: '' }]
	])('answers 403 when %s is not configured and dev is false', async (_, env) => {
		setWorkerEnv(env);
		const warn = spyOnRefusals();
		const { response, resolve } = await requestWithoutToken(await loadHandle(false));
		expect(response.status).toBe(403);
		expect(resolve).not.toHaveBeenCalled();
		expect(warn).toHaveBeenCalledExactlyOnceWith('Access: refused GET / (config).');
	});

	it('answers 403 when dev is false even though Vitest sets import.meta.env.DEV', async () => {
		setWorkerEnv(CONFIGURED);
		const warn = spyOnRefusals();
		expect(import.meta.env.DEV).toBe(true);
		const { response } = await requestWithoutToken(await loadHandle(false));
		expect(response.status).toBe(403);
		expect(warn).toHaveBeenCalledExactlyOnceWith('Access: refused GET / (missing-token).');
	});

	it('lets requests through as the dev identity when dev is true, and logs that once', async () => {
		setWorkerEnv({});
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const handle = await loadHandle(true);
		for (let i = 0; i < 2; i++) {
			const { response, locals } = await requestWithoutToken(handle);
			expect(response.status).toBe(200);
			expect(locals.identity).toEqual(DEV_IDENTITY);
		}
		expect(warn).toHaveBeenCalledOnce();
	});
});
