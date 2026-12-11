import { describe, expect, it } from 'vitest';
import {
	KEPT_OUT_PATHS,
	LET_THROUGH_PATHS,
	judgeKeptOut,
	judgeLetThrough,
	runChecks
} from './export-access-verdict.js';

const MAIN_AUD = 'a'.repeat(64);
const EXPORT_AUD = 'b'.repeat(64);
const OTHER_AUD = 'c'.repeat(64);
const EXPECTED = {
	origin: 'https://worker.example-subdomain.workers.dev',
	teamDomain: 'example-team.cloudflareaccess.com',
	mainAud: MAIN_AUD,
	exportAud: EXPORT_AUD
};
/**
 * @param {number} status
 * @param {string | null} [location]
 * @param {string} [body]
 * @param {string | null} [contentType]
 * @param {string | null} [accessAud]
 */
const answer = (status, location = null, body = '', contentType = null, accessAud = null) => ({
	status,
	location,
	body,
	contentType,
	accessAud
});
/**
 * Access's own refusal of a service token that no Service Auth policy admits, as this project's
 * organization sent it on 2026-12-11: 401, an HTML error page and the application's AUD tag.
 *
 * @param {string} aud
 * @param {number} [status]
 */
const accessRefusal = (aud, status = 401) =>
	answer(status, null, '<!DOCTYPE html><title>Error</title>', 'text/html;charset=UTF-8', aud);
const ACCESS_LOGIN = answer(
	302,
	'https://example-team.cloudflareaccess.com/cdn-cgi/access/login/worker?x=1'
);
const WORKER_REFUSAL = answer(403, null, 'Forbidden', 'text/plain; charset=utf-8');
const WORKER_NOT_FOUND = answer(
	404,
	null,
	'{"type":"about:blank","status":404}',
	'application/problem+json'
);

describe('the paths', () => {
	it('probes only the never-served API date 2000-01-01 for API paths', () => {
		for (const path of [...LET_THROUGH_PATHS, ...KEPT_OUT_PATHS].filter((p) =>
			p.startsWith('/api/')
		)) {
			expect(path.startsWith('/api/2000-01-01/')).toBe(true);
		}
	});

	it('probes both export destinations and keeps /pace among the paths kept out', () => {
		expect(LET_THROUGH_PATHS.some((p) => p.endsWith('/export'))).toBe(true);
		expect(LET_THROUGH_PATHS.some((p) => p.includes('/export/'))).toBe(true);
		expect(KEPT_OUT_PATHS).toContain('/pace');
		expect(KEPT_OUT_PATHS.some((p) => p.includes('export'))).toBe(false);
	});
});

describe('judgeLetThrough', () => {
	it.each([
		["the Worker's own refusal", WORKER_REFUSAL],
		["the Worker's API 404", WORKER_NOT_FOUND]
	])('passes %s', (_name, result) => {
		expect(judgeLetThrough(result, EXPECTED).verdict).toBe('pass');
	});

	it.each([
		['the main application', accessRefusal(MAIN_AUD)],
		["the export's application", accessRefusal(EXPORT_AUD)],
		["the export's application with 403", accessRefusal(EXPORT_AUD, 403)]
	])('retries a refusal by %s', (_name, result) => {
		const { verdict, reason } = judgeLetThrough(result, EXPECTED);
		expect(verdict).toBe('retry');
		expect(reason).toContain('Access did not let the service token through');
	});

	it('fails a refusal by another application at once', () => {
		expect(judgeLetThrough(accessRefusal(OTHER_AUD), EXPECTED).verdict).toBe('fail');
	});

	it("retries Access's redirect to its login, naming Access as the cause", () => {
		const { verdict, reason } = judgeLetThrough(ACCESS_LOGIN, EXPECTED);
		expect(verdict).toBe('retry');
		expect(reason).toContain('Access did not let the service token through');
	});

	it.each([
		['another host', 'https://evil.example/cdn-cgi/access/login'],
		['a look-alike host', 'https://example-team.cloudflareaccess.com.evil.example/'],
		['plain http', 'http://example-team.cloudflareaccess.com/'],
		['a relative path on the Worker', '/login'],
		['no Location header', null]
	])('fails a redirect to %s', (_name, location) => {
		expect(judgeLetThrough(answer(302, location), EXPECTED).verdict).toBe('fail');
	});

	it.each([
		['a 200', answer(200, null, '{}', 'application/json')],
		['an edge block page', answer(403, null, '<html>Error 1010</html>', 'text/html')],
		['a 403 with another body', answer(403, null, 'Access denied', 'text/plain')],
		['a 403 that is not plain text', answer(403, null, 'Forbidden', 'text/html')],
		['a 401', answer(401, null, 'Forbidden', 'text/plain')],
		['a 401 with a malformed AUD tag', accessRefusal('not-an-aud')],
		['a 302 with an AUD tag', answer(302, null, '', null, EXPORT_AUD)],
		['a 404 that is not problem JSON', answer(404, null, 'Not found', 'text/html')],
		['a 400', answer(400)]
	])('fails %s at once', (_name, result) => {
		expect(judgeLetThrough(result, EXPECTED).verdict).toBe('fail');
	});

	it.each([0, 502, 522, 530])('retries status %i', (status) => {
		expect(judgeLetThrough(answer(status), EXPECTED).verdict).toBe('retry');
	});
});

describe('judgeKeptOut', () => {
	it("passes Access's redirect to its login", () => {
		expect(judgeKeptOut(ACCESS_LOGIN, EXPECTED).verdict).toBe('pass');
	});

	it.each([401, 403])('passes a %i refusal by the main application', (status) => {
		const { verdict, reason } = judgeKeptOut(accessRefusal(MAIN_AUD, status), EXPECTED);
		expect(verdict).toBe('pass');
		expect(reason).toContain('refused by the main Access application');
	});

	it('accepts the AUD tag in another case', () => {
		expect(judgeKeptOut(accessRefusal(MAIN_AUD.toUpperCase()), EXPECTED).verdict).toBe('pass');
	});

	it.each([
		["the export's application", EXPORT_AUD],
		['another application', OTHER_AUD]
	])('fails a refusal by %s, which MUST NOT cover this path', (_name, aud) => {
		expect(judgeKeptOut(accessRefusal(aud), EXPECTED).verdict).toBe('fail');
	});

	it('accepts the team domain in another case', () => {
		const expected = { ...EXPECTED, teamDomain: 'Example-Team.cloudflareaccess.com' };
		expect(judgeKeptOut(ACCESS_LOGIN, expected).verdict).toBe('pass');
	});

	it.each([
		["the Worker's own refusal", WORKER_REFUSAL],
		["the Worker's API 404", WORKER_NOT_FOUND],
		[
			"the Worker's own refusal with the main application's AUD tag",
			answer(403, null, 'Forbidden', 'text/plain; charset=utf-8', MAIN_AUD)
		],
		[
			"the Worker's API 404 with the main application's AUD tag",
			answer(404, null, '{}', 'application/problem+json', MAIN_AUD)
		]
	])('fails %s at once, naming the leak', (_name, result) => {
		const { verdict, reason } = judgeKeptOut(result, EXPECTED);
		expect(verdict).toBe('fail');
		expect(reason).toContain('Access let the service token through to a path outside the export');
	});

	it.each([
		['another host', 'https://evil.example/cdn-cgi/access/login'],
		['plain http', 'http://example-team.cloudflareaccess.com/'],
		['no Location header', null]
	])('fails a redirect to %s', (_name, location) => {
		expect(judgeKeptOut(answer(302, location), EXPECTED).verdict).toBe('fail');
	});

	it.each([
		['a 200', answer(200)],
		['an edge block page', answer(403, null, '<html>Error 1010</html>', 'text/html')],
		['a 401 with no AUD tag', answer(401)],
		['a 403 with a malformed AUD tag', accessRefusal('zz', 403)]
	])('fails %s', (_name, result) => {
		expect(judgeKeptOut(result, EXPECTED).verdict).toBe('fail');
	});

	it.each([0, 503])('retries status %i', (status) => {
		expect(judgeKeptOut(answer(status), EXPECTED).verdict).toBe('retry');
	});
});

describe('runChecks', () => {
	/**
	 * Runs the checks against canned answers per path, on a fake clock that each sleep advances.
	 *
	 * @param {(path: string, attempt: number) => ReturnType<typeof answer>} answerFor
	 * @param {number} [deadlineMs]
	 */
	async function run(answerFor, deadlineMs = 60_000) {
		let clock = 0;
		/** @type {Map<string, number>} */
		const attempts = new Map();
		/** @type {string[]} */
		const lines = [];
		const passed = await runChecks({
			probe: (path) => {
				const attempt = (attempts.get(path) ?? 0) + 1;
				attempts.set(path, attempt);
				return Promise.resolve(answerFor(path, attempt));
			},
			expected: EXPECTED,
			deadlineMs,
			retryDelayMs: 5_000,
			now: () => clock,
			sleep: (ms) => {
				clock += ms;
				return Promise.resolve();
			},
			log: (line) => lines.push(line),
			error: (line) => lines.push(line)
		});
		return { passed, attempts, lines };
	}

	/** @param {string} path */
	const healthy = (path) => (path.includes('/export') ? WORKER_REFUSAL : accessRefusal(MAIN_AUD));

	it('passes when Access lets the token through on the export only', async () => {
		const { passed, lines } = await run(healthy);
		expect(passed).toBe(true);
		expect(lines.filter((l) => l.startsWith('Passed:'))).toHaveLength(
			LET_THROUGH_PATHS.length + KEPT_OUT_PATHS.length
		);
	});

	it('waits for a new application to reach the edge, then passes', async () => {
		const { passed, attempts } = await run((path, attempt) =>
			path.includes('/export') && attempt < 4 ? accessRefusal(MAIN_AUD) : healthy(path)
		);
		expect(passed).toBe(true);
		expect(attempts.get(LET_THROUGH_PATHS[0])).toBe(4);
	});

	it('fails when Access never lets the token through on the export', async () => {
		const { passed, lines } = await run(() => accessRefusal(MAIN_AUD), 30_000);
		expect(passed).toBe(false);
		expect(lines.some((l) => l.startsWith('::error::Failed: GET /api/2000-01-01/export '))).toBe(
			true
		);
	});

	it('gives each path its own deadline, so a slow path leaves the next more than one try', async () => {
		const [first, second] = LET_THROUGH_PATHS;
		const { passed, attempts } = await run(
			(path, attempt) =>
				path === first || (path === second && attempt < 4)
					? accessRefusal(MAIN_AUD)
					: healthy(path),
			30_000
		);
		expect(passed).toBe(false);
		expect(attempts.get(second)).toBe(4);
		for (const path of KEPT_OUT_PATHS) expect(attempts.get(path)).toBe(1);
	});

	it('fails at once when the token reaches the Worker on /pace', async () => {
		const { passed, attempts } = await run((path) =>
			path === '/pace' ? WORKER_REFUSAL : healthy(path)
		);
		expect(passed).toBe(false);
		expect(attempts.get('/pace')).toBe(1);
	});

	it('prints no response body', async () => {
		const secretBody = 'Fictional body that MUST NOT be printed';
		const { lines } = await run((path) =>
			path === '/pace' ? answer(200, null, secretBody) : healthy(path)
		);
		expect(lines.some((l) => l.includes(secretBody))).toBe(false);
	});
});
