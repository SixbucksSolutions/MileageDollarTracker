import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEV_IDENTITY } from '#lib/server/dev-access.ts';

// The Worker's variables as hooks.server.ts reads them from cloudflare:workers, with fictional
// values that each test sets before it imports the hook.
const workerEnv = vi.hoisted((): Record<string, string> => ({}));
vi.mock('cloudflare:workers', () => ({ env: workerEnv }));

// SvelteKit's `dev` flag, which each test sets before it imports the hook.
const appEnv = vi.hoisted(() => ({ dev: false }));
vi.mock('$app/env', () => ({
	get dev() {
		return appEnv.dev;
	}
}));

function configure(env: Record<string, string>) {
	for (const key of Object.keys(workerEnv)) delete workerEnv[key];
	Object.assign(workerEnv, env);
}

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
async function requestWithoutToken(handle: Awaited<ReturnType<typeof loadHandle>>) {
	const event = {
		request: new Request('https://app.example.test/'),
		url: new URL('https://app.example.test/'),
		locals: {} as App.Locals
	};
	const resolve = vi.fn(() => Promise.resolve(new Response('Page', { status: 200 })));
	const response = await handle({ event, resolve } as unknown as Parameters<typeof handle>[0]);
	return { response, resolve, locals: event.locals };
}

afterEach(() => {
	vi.restoreAllMocks();
});

describe('handle in hooks.server.ts', () => {
	it('answers 403 to a request without a token when dev is false', async () => {
		configure(CONFIGURED);
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		const { response, resolve } = await requestWithoutToken(await loadHandle(false));
		expect(response.status).toBe(403);
		expect(resolve).not.toHaveBeenCalled();
	});

	it.each([
		['the team domain', { ACCESS_AUD: CONFIGURED.ACCESS_AUD }],
		['the AUD', { ACCESS_TEAM_DOMAIN: CONFIGURED.ACCESS_TEAM_DOMAIN, ACCESS_AUD: '' }]
	])('answers 403 when %s is not configured and dev is false', async (_, env) => {
		configure(env);
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		const { response, resolve } = await requestWithoutToken(await loadHandle(false));
		expect(response.status).toBe(403);
		expect(resolve).not.toHaveBeenCalled();
	});

	it('answers 403 when dev is false even though Vitest sets import.meta.env.DEV', async () => {
		configure(CONFIGURED);
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		expect(import.meta.env.DEV).toBe(true);
		const { response } = await requestWithoutToken(await loadHandle(false));
		expect(response.status).toBe(403);
	});

	it('lets requests through as the dev identity when dev is true, and logs that once', async () => {
		configure({});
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
