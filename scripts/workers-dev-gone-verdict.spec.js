// Tests scripts/workers-dev-gone-verdict.js, which judges whether the Worker's workers.dev hostname
// answers a request with no credentials with Cloudflare's own error.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { WORKER_NAME } from './app-hosts.js';
import {
	cloudflareErrorCode,
	GONE_PATHS,
	isNotFoundPage,
	NOT_FOUND_PAGE_MARKS,
	isNoWorkerError,
	isWorkersDevHostOfWorker,
	judgeGone,
	runGoneChecks
} from './workers-dev-gone-verdict.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const EXPECTED = {
	origin: `https://${WORKER_NAME}.example-subdomain.workers.dev`,
	teamDomain: 'example-team.cloudflareaccess.com'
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
// A fictional page with the three marks of Cloudflare's workers.dev not-found page.
const PAGE_BODY = [
	'<!DOCTYPE html><html><head>',
	'<title>Page not found</title>',
	'<link rel="icon" href="https://workers.cloudflare.com/favicon.ico">',
	'</head><body>',
	'<h1>There is nothing here yet</h1>',
	'</body></html>'
].join('');
const NOT_FOUND_PAGE = answer(404, PAGE_BODY, 'text/html; charset=UTF-8');
const ACCESS_LOGIN = answer(
	302,
	'',
	null,
	'https://example-team.cloudflareaccess.com/cdn-cgi/access/login/worker?x=1'
);
const ACCESS_REFUSAL = answer(401, '<!DOCTYPE html>', 'text/html', null, 'a'.repeat(64));
const WORKER_REFUSAL = answer(403, 'Forbidden', 'text/plain; charset=utf-8');
const WORKER_NOT_FOUND = answer(404, '{"status":404}', 'application/problem+json');
const APP_PAGE = answer(404, '<body data-sveltekit-preload-data="hover">', 'text/html');

describe('isWorkersDevHostOfWorker', () => {
	it("accepts this Worker's workers.dev hostname on a subdomain", () => {
		expect(isWorkersDevHostOfWorker(`${WORKER_NAME}.example-subdomain.workers.dev`)).toBe(true);
	});

	it.each([
		['a custom domain', 'app.example.com'],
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

describe('cloudflareErrorCode', () => {
	it.each([
		['the plain text', answer(404, 'error code: 1101'), '1101'],
		['the plain text with a newline', answer(403, 'error code: 1010\n'), '1010'],
		['the HTML page', NO_WORKER_HTML, '1042'],
		['no code', answer(404, 'Not found'), null],
		['the text inside something else', answer(404, 'x error code: 1101'), null],
		['letters for a code', answer(404, 'error code: abc'), null],
		[
			'the span outside an HTML page',
			answer(404, 'x <span class="cf-error-code">1101</span>'),
			null
		]
	])('reads %s', (_label, result, code) => {
		expect(cloudflareErrorCode(result)).toBe(code);
	});
});

describe('isNotFoundPage', () => {
	it("recognises Cloudflare's workers.dev not-found page", () => {
		expect(isNotFoundPage(NOT_FOUND_PAGE)).toBe(true);
		expect(isNotFoundPage(answer(404, PAGE_BODY, 'text/html'))).toBe(true);
	});

	it.each(NOT_FOUND_PAGE_MARKS.map((mark) => [mark]))('refuses the page without %s', (mark) => {
		expect(isNotFoundPage(answer(404, PAGE_BODY.replace(mark, ''), 'text/html'))).toBe(false);
	});

	it.each([
		['a 200', answer(200, PAGE_BODY, 'text/html')],
		['a 403', answer(403, PAGE_BODY, 'text/html')],
		['a 500', answer(500, PAGE_BODY, 'text/html')],
		['a Cf-Access-Aud header', answer(404, PAGE_BODY, 'text/html', null, 'a'.repeat(64))],
		['text/plain', answer(404, PAGE_BODY, 'text/plain')],
		['no content type', answer(404, PAGE_BODY)],
		['a content type that only starts like HTML', answer(404, PAGE_BODY, 'text/htmlx')]
	])('refuses the page with %s', (_label, result) => {
		expect(isNotFoundPage(result)).toBe(false);
	});
});

describe('judgeGone', () => {
	it('passes either form, and says which', () => {
		const text = judgeGone(NO_WORKER, EXPECTED);
		expect(text.verdict).toBe('pass');
		expect(text.reason).toContain("Cloudflare's error 1042");
		const page = judgeGone(NOT_FOUND_PAGE, EXPECTED);
		expect(page.verdict).toBe('pass');
		expect(page.reason).toContain("Cloudflare's workers.dev not-found page");
		expect(page.reason).not.toContain('nothing here yet');
	});

	it.each([
		...NOT_FOUND_PAGE_MARKS.map(
			(mark) =>
				/** @type {[string, ReturnType<typeof answer>]} */ ([
					`the page without ${mark}`,
					answer(404, PAGE_BODY.replace(mark, ''), 'text/html')
				])
		),
		['the page on a 403', answer(403, PAGE_BODY, 'text/html')],
		['the page with Cf-Access-Aud', answer(404, PAGE_BODY, 'text/html', null, 'a'.repeat(64))],
		['the page as text/plain', answer(404, PAGE_BODY, 'text/plain')]
	])('fails %s at once', (_label, result) => {
		expect(judgeGone(result, EXPECTED).verdict).toBe('fail');
	});

	it.each([
		['a 200', answer(200, PAGE_BODY, 'text/html'), 'fail'],
		['a 500', answer(500, PAGE_BODY, 'text/html'), 'retry']
	])('does not pass the page on %s', (_label, result, verdict) => {
		expect(judgeGone(result, EXPECTED).verdict).toBe(verdict);
	});

	it('passes only error 1042', () => {
		expect(judgeGone(NO_WORKER, EXPECTED).verdict).toBe('pass');
		expect(judgeGone(NO_WORKER_HTML, EXPECTED).verdict).toBe('pass');
	});

	it.each([
		['a redirect to the Access login', ACCESS_LOGIN, 'Access still covers this hostname'],
		["Access's refusal", ACCESS_REFUSAL, 'Access still covers this hostname'],
		["the Worker's refusal", WORKER_REFUSAL, 'still reaches the Worker'],
		["the Worker's API 404", WORKER_NOT_FOUND, 'still reaches the Worker'],
		["the app's page", APP_PAGE, 'still reaches the Worker']
	])('retries %s', (_label, result, why) => {
		const { verdict, reason } = judgeGone(result, EXPECTED);
		expect(verdict).toBe('retry');
		expect(reason).toContain(why);
	});

	it.each([0, 502, 522])('retries status %i', (status) => {
		expect(judgeGone(answer(status), EXPECTED).verdict).toBe('retry');
	});

	it.each([
		['a 200', answer(200, 'ok')],
		['a redirect elsewhere', answer(302, '', null, 'https://evil.example/')],
		['a relative redirect', answer(302, '', null, '/login')],
		['an edge block', answer(403, 'error code: 1010', 'text/plain')],
		['an empty 404', answer(404)],
		['a 401 with no Access header', answer(401, 'nope', 'text/plain')]
	])('fails %s at once', (_label, result) => {
		expect(judgeGone(result, EXPECTED).verdict).toBe('fail');
	});

	it("names Cloudflare's error code in the failure, as text and from its HTML page", () => {
		expect(judgeGone(answer(404, 'error code: 1101', 'text/plain'), EXPECTED)).toEqual({
			verdict: 'fail',
			reason: 'status 404, Cloudflare error 1101, which is not error 1042'
		});
		const page = answer(
			403,
			'<!DOCTYPE html><title>A page title</title><span class="cf-error-code">1010</span>',
			'text/html'
		);
		const { verdict, reason } = judgeGone(page, EXPECTED);
		expect(verdict).toBe('fail');
		expect(reason).toBe('status 403, Cloudflare error 1010, which is not error 1042');
		expect(reason).not.toContain('A page title');
	});

	it('names no code when the answer carries none', () => {
		expect(judgeGone(answer(418, 'error code here'), EXPECTED).reason).toBe(
			"status 418, which is neither Cloudflare's error 1042 nor its workers.dev not-found page"
		);
	});
});

describe('the paths', () => {
	it('requests the root and an export path on the never-served API date', () => {
		expect(GONE_PATHS).toEqual(['/', '/api/2000-01-01/flights/export']);
	});
});

describe('runGoneChecks', () => {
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
		const passed = await runGoneChecks({
			probe: (path) => {
				calls.push(path);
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
	const [ROOT_PATH, EXPORT_PATH] = GONE_PATHS;

	it('passes when both paths get error 1042', async () => {
		const { passed, calls } = await run({ [ROOT_PATH]: [NO_WORKER], [EXPORT_PATH]: [NO_WORKER] });
		expect(passed).toBe(true);
		expect(calls).toEqual(GONE_PATHS);
	});

	it('passes once Access stops answering at the edge', async () => {
		const { passed } = await run({
			[ROOT_PATH]: [ACCESS_LOGIN, ACCESS_LOGIN, NO_WORKER],
			[EXPORT_PATH]: [NO_WORKER]
		});
		expect(passed).toBe(true);
	});

	it('fails when Access still answers after the deadline', async () => {
		const { passed, lines } = await run({
			[ROOT_PATH]: [ACCESS_LOGIN],
			[EXPORT_PATH]: [NO_WORKER]
		});
		expect(passed).toBe(false);
		expect(lines.some((line) => /^::error::Failed: GET \/ .*Access still covers/.test(line))).toBe(
			true
		);
	});

	it('fails when the Worker still answers after the deadline', async () => {
		const { passed } = await run({ [ROOT_PATH]: [NO_WORKER], [EXPORT_PATH]: [WORKER_REFUSAL] });
		expect(passed).toBe(false);
	});

	it('never puts a body in a line', async () => {
		const { lines } = await run({
			[ROOT_PATH]: [answer(418, 'a body that must not be printed')],
			[EXPORT_PATH]: [NO_WORKER]
		});
		expect(lines.join('\n')).not.toContain('must not be printed');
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
	it("never sends Cloudflare's error text, so only the edge can", () => {
		const files = filesUnder(path.join(ROOT, 'src'));
		expect(files).toContain(path.join(ROOT, 'src/lib/server/access.ts'));
		// The filter is only worth something if it finds the text where it is.
		const verdict = readFileSync(path.join(ROOT, 'scripts/workers-dev-gone-verdict.js'), 'utf8');
		expect(/error code:/i.test(verdict) && verdict.includes('cf-error-code')).toBe(true);
		const sending = files.filter((file) => {
			const text = readFileSync(file, 'utf8');
			return /error code:/i.test(text) || text.includes('cf-error-code');
		});
		expect(sending).toEqual([]);
	});

	it("never sends a mark of Cloudflare's workers.dev not-found page, so only the edge can", () => {
		const files = filesUnder(path.join(ROOT, 'src'));
		expect(files).toContain(path.join(ROOT, 'src/lib/server/access.ts'));
		/** @param {string} text */
		const hasMark = (text) => NOT_FOUND_PAGE_MARKS.some((mark) => text.includes(mark));
		// The scan is only worth something if it finds each mark where it is.
		for (const mark of NOT_FOUND_PAGE_MARKS) expect(hasMark(`x${mark}x`)).toBe(true);
		const spec = readFileSync(path.join(ROOT, 'scripts/workers-dev-gone-verdict.spec.js'), 'utf8');
		expect(hasMark(spec)).toBe(true);
		const sending = files.filter((file) => hasMark(readFileSync(file, 'utf8')));
		expect(sending).toEqual([]);
	});
});
