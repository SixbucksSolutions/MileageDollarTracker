// Tests scripts/workers-dev-off-verdict.js, which judges whether a request to the Worker's former
// workers.dev hostname still reaches the Worker.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { WORKER_NAME } from './app-hosts.js';
import {
	NO_LOGIN_PATH,
	TOKEN_PATH,
	isNoWorkerError,
	isWorkersDevHostOfWorker,
	judgeNoLogin,
	judgeWithToken,
	runOffChecks
} from './workers-dev-off-verdict.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const MAIN_AUD = 'a'.repeat(64);
const EXPORT_AUD = 'b'.repeat(64);
const EXPECTED = {
	origin: `https://${WORKER_NAME}.example-subdomain.workers.dev`,
	teamDomain: 'example-team.cloudflareaccess.com',
	mainAud: MAIN_AUD,
	exportAud: EXPORT_AUD
};
/**
 * @param {number} status
 * @param {string} [body]
 * @param {string | null} [contentType]
 * @param {string | null} [location]
 * @param {string | null} [accessAud]
 */
const answer = (status, body = '', contentType = null, location = null, accessAud = null) => ({
	status,
	location,
	body,
	contentType,
	accessAud
});
const NO_WORKER = answer(404, 'error code: 1042', 'text/plain; charset=UTF-8');
const NO_WORKER_HTML = answer(
	404,
	'<!DOCTYPE html><html><body><h1>Error <span class="cf-error-code">1042</span></h1></body></html>',
	'text/html; charset=UTF-8'
);
const ACCESS_LOGIN = answer(
	302,
	'',
	null,
	'https://example-team.cloudflareaccess.com/cdn-cgi/access/login/worker?x=1'
);
const ACCESS_REFUSAL = answer(
	401,
	'<!DOCTYPE html><title>Error</title>',
	'text/html',
	null,
	MAIN_AUD
);
const WORKER_REFUSAL = answer(403, 'Forbidden', 'text/plain; charset=utf-8');
const WORKER_NOT_FOUND = answer(404, '{"status":404}', 'application/problem+json');
const APP_PAGE = answer(404, '<body data-sveltekit-preload-data="hover">', 'text/html');

describe('isWorkersDevHostOfWorker', () => {
	it("accepts this Worker's workers.dev hostname on a subdomain", () => {
		expect(isWorkersDevHostOfWorker(`${WORKER_NAME}.example-subdomain.workers.dev`)).toBe(true);
	});

	it.each([
		['the custom domain style', 'app.example.com'],
		['another Worker', 'another-worker.example-subdomain.workers.dev'],
		['a longer Worker name', `${WORKER_NAME}-x.example-subdomain.workers.dev`],
		['no subdomain', `${WORKER_NAME}.workers.dev`],
		['two labels in the subdomain', `${WORKER_NAME}.a.b.workers.dev`],
		['capitals', `${WORKER_NAME}.Example.workers.dev`],
		['a trailing dot', `${WORKER_NAME}.example-subdomain.workers.dev.`],
		['another domain under the name', `${WORKER_NAME}.example-subdomain.workers.dev.example.com`],
		['a path', `${WORKER_NAME}.example-subdomain.workers.dev/x`],
		['nothing', '']
	])('refuses %s', (_label, host) => {
		expect(isWorkersDevHostOfWorker(host)).toBe(false);
	});
});

describe('isNoWorkerError', () => {
	it("recognises Cloudflare's error 1042 as text and as its HTML page", () => {
		expect(isNoWorkerError(NO_WORKER)).toBe(true);
		expect(isNoWorkerError(answer(404, 'error code: 1042\n'))).toBe(true);
		expect(isNoWorkerError(NO_WORKER_HTML)).toBe(true);
	});

	it.each([
		['another error code', answer(404, 'error code: 1010')],
		['a 200 with the text', answer(200, 'error code: 1042')],
		['a redirect with the text', answer(302, 'error code: 1042')],
		['the text inside something else', answer(404, 'x error code: 1042')],
		["the Worker's refusal", WORKER_REFUSAL],
		['an empty 404', answer(404)]
	])('refuses %s', (_label, result) => {
		expect(isNoWorkerError(result)).toBe(false);
	});
});

describe('judgeWithToken', () => {
	it('passes only error 1042, saying the request did not reach the Worker', () => {
		for (const result of [NO_WORKER, NO_WORKER_HTML]) {
			const { verdict, reason } = judgeWithToken(result, EXPECTED);
			expect(verdict).toBe('pass');
			expect(reason).toContain('did not reach the Worker');
		}
	});

	it.each([
		["the Worker's refusal", WORKER_REFUSAL],
		["the Worker's API 404", WORKER_NOT_FOUND]
	])('retries %s, which means the Worker is still reached', (_label, result) => {
		const { verdict, reason } = judgeWithToken(result, EXPECTED);
		expect(verdict).toBe('retry');
		expect(reason).toContain('still reaches the Worker');
	});

	it.each([
		['a redirect to the Access login', ACCESS_LOGIN],
		["Access's refusal", ACCESS_REFUSAL]
	])('does not pass %s, which proves nothing', (_label, result) => {
		const { verdict, reason } = judgeWithToken(result, EXPECTED);
		expect(verdict).toBe('retry');
		expect(reason).toContain('does not show whether the Worker is reached');
	});

	it.each([
		['a 200', answer(200, '{}', 'application/json')],
		["the app's page", APP_PAGE],
		['a redirect elsewhere', answer(302, '', null, 'https://evil.example/')],
		['an edge block', answer(403, 'error code: 1010', 'text/plain')],
		['an empty 404', answer(404)]
	])('fails %s at once', (_label, result) => {
		expect(judgeWithToken(result, EXPECTED).verdict).toBe('fail');
	});

	it.each([0, 502, 522])('retries status %i', (status) => {
		expect(judgeWithToken(answer(status), EXPECTED).verdict).toBe('retry');
	});
});

describe('judgeNoLogin', () => {
	it('passes error 1042', () => {
		expect(judgeNoLogin(NO_WORKER, EXPECTED).verdict).toBe('pass');
	});

	it('says a redirect to the Access login says nothing about the Worker, and does not fail', () => {
		const { verdict, reason } = judgeNoLogin(ACCESS_LOGIN, EXPECTED);
		expect(verdict).toBe('says nothing');
		expect(reason).toContain('does not show whether the Worker is reached');
	});

	it("retries the Worker's refusal", () => {
		expect(judgeNoLogin(WORKER_REFUSAL, EXPECTED).verdict).toBe('retry');
	});

	it.each([
		['a 200', answer(200, 'ok')],
		["the app's page", APP_PAGE],
		['a redirect elsewhere', answer(302, '', null, '/login')]
	])('fails %s', (_label, result) => {
		expect(judgeNoLogin(result, EXPECTED).verdict).toBe('fail');
	});
});

describe('the paths', () => {
	it('sends the service token only to an export path on the never-served API date', () => {
		expect(TOKEN_PATH).toBe('/api/2000-01-01/export');
		expect(NO_LOGIN_PATH).toBe('/');
	});
});

describe('runOffChecks', () => {
	/**
	 * Runs the checks with a probe that gives each path's answers in turn, repeating the last.
	 *
	 * @param {Record<string, ReturnType<typeof answer>[]>} answers
	 */
	const run = async (answers) => {
		let clock = 0;
		/** @type {string[]} */
		const lines = [];
		/** @type {string[]} */
		const calls = [];
		const passed = await runOffChecks({
			probe: (path, credentials) => {
				calls.push(`${path} ${credentials}`);
				const list = answers[path];
				return Promise.resolve(
					list.length > 1 ? /** @type {ReturnType<typeof answer>} */ (list.shift()) : list[0]
				);
			},
			expected: EXPECTED,
			deadlineMs: 60_000,
			retryDelayMs: 5_000,
			now: () => clock,
			sleep: (ms) => {
				clock += ms;
				return Promise.resolve();
			},
			log: (line) => lines.push(line),
			error: (line) => lines.push(line)
		});
		return { passed, lines, calls };
	};

	it('passes when both get error 1042', async () => {
		const { passed, calls } = await run({ '/': [NO_WORKER], [TOKEN_PATH]: [NO_WORKER] });
		expect(passed).toBe(true);
		expect(calls).toEqual(['/ none', `${TOKEN_PATH} service token`]);
	});

	it('passes while Access still answers "/" and the service token gets error 1042', async () => {
		const { passed, lines } = await run({ '/': [ACCESS_LOGIN], [TOKEN_PATH]: [NO_WORKER] });
		expect(passed).toBe(true);
		expect(lines.some((line) => line.startsWith('Says nothing about the Worker:'))).toBe(true);
	});

	it('passes once the route change reaches the edge', async () => {
		const { passed } = await run({
			'/': [ACCESS_LOGIN],
			[TOKEN_PATH]: [WORKER_REFUSAL, WORKER_REFUSAL, NO_WORKER]
		});
		expect(passed).toBe(true);
	});

	it('fails when the Worker still answers after the deadline', async () => {
		const { passed, lines } = await run({ '/': [ACCESS_LOGIN], [TOKEN_PATH]: [WORKER_REFUSAL] });
		expect(passed).toBe(false);
		expect(lines.at(-1)).toMatch(/^::error::Failed: .*still reaches the Worker/);
	});

	it('fails when only Access answers, because that proves nothing', async () => {
		const { passed } = await run({ '/': [ACCESS_LOGIN], [TOKEN_PATH]: [ACCESS_REFUSAL] });
		expect(passed).toBe(false);
	});

	it('fails when "/" reaches the Worker, even if the service token gets error 1042', async () => {
		const { passed } = await run({ '/': [WORKER_REFUSAL], [TOKEN_PATH]: [NO_WORKER] });
		expect(passed).toBe(false);
	});
});

/**
 * Every file under the directory.
 *
 * @param {string} dir
 * @returns {string[]}
 */
function filesUnder(dir) {
	return readdirSync(dir).flatMap((name) => {
		const full = path.join(dir, name);
		return statSync(full).isDirectory() ? filesUnder(full) : [full];
	});
}

describe("the Worker's code", () => {
	it("never sends Cloudflare's error 1042, so only the edge can", () => {
		const files = filesUnder(path.join(ROOT, 'src'));
		expect(files).toContain(path.join(ROOT, 'src/lib/server/access.ts'));
		// The filter is only worth something if it finds the text where it is.
		expect(
			/error code:/i.test(
				readFileSync(path.join(ROOT, 'scripts/workers-dev-off-verdict.js'), 'utf8')
			)
		).toBe(true);
		const sending = files.filter((file) => {
			const text = readFileSync(file, 'utf8');
			return /error code:/i.test(text) || text.includes('cf-error-code');
		});
		expect(sending).toEqual([]);
	});
});
