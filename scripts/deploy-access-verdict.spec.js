import { describe, expect, it } from 'vitest';
import { PAGE_MARKS, judge } from './deploy-access-verdict.js';

const EXPECTED = {
	origin: 'https://worker.example-subdomain.workers.dev',
	teamDomain: 'example-team.cloudflareaccess.com'
};
/**
 * @param {number} status
 * @param {string | null} [location]
 * @param {string} [body]
 * @param {string | null} [contentType]
 * @param {string | null} [cacheControl]
 */
const answer = (status, location = null, body = '', contentType = null, cacheControl = null) => ({
	status,
	location,
	body,
	contentType,
	cacheControl
});
const WORKER_REFUSAL = answer(403, null, 'Forbidden', 'text/plain; charset=utf-8', 'no-store');

describe('judge', () => {
	it('passes a redirect to the Access team domain', () => {
		const login = 'https://example-team.cloudflareaccess.com/cdn-cgi/access/login/worker?x=1';
		expect(judge(answer(302, login), EXPECTED).verdict).toBe('pass');
	});

	it.each([
		['another host', 'https://evil.example/cdn-cgi/access/login'],
		['a look-alike host', 'https://example-team.cloudflareaccess.com.evil.example/'],
		['plain http', 'http://example-team.cloudflareaccess.com/'],
		['a relative path on the Worker', '/login'],
		['no Location header', null]
	])('fails a redirect to %s', (_name, location) => {
		expect(judge(answer(302, location), EXPECTED).verdict).toBe('fail');
	});

	it('judges an answer from a custom domain the same way as from workers.dev', () => {
		const expected = { ...EXPECTED, origin: 'https://app.example.com' };
		const login = 'https://example-team.cloudflareaccess.com/cdn-cgi/access/login/app.example.com';
		expect(judge(answer(302, login), expected).verdict).toBe('pass');
		// A relative redirect stays on the custom domain, so it is not Access's login.
		expect(judge(answer(302, '/login'), expected).verdict).toBe('fail');
		expect(judge(WORKER_REFUSAL, expected).verdict).toBe('retry');
	});

	it.each([200, 204])('fails status %i', (status) => {
		expect(judge(answer(status), EXPECTED).verdict).toBe('fail');
	});

	describe.each(PAGE_MARKS)('with the app page mark %s in the body', (mark) => {
		it.each([302, 403, 404, 500])('fails status %i', (status) => {
			const login = 'https://example-team.cloudflareaccess.com/';
			expect(judge(answer(status, login, `<body ${mark}>`), EXPECTED).verdict).toBe('fail');
		});
	});

	it('passes an Access redirect whose body names the app', () => {
		const login = 'https://example-team.cloudflareaccess.com/';
		expect(judge(answer(302, login, 'Mileage Dollar Tracker'), EXPECTED).verdict).toBe('pass');
	});

	it("retries the Worker's own refusal, naming Access as the cause", () => {
		const { verdict, reason } = judge(WORKER_REFUSAL, EXPECTED);
		expect(verdict).toBe('retry');
		expect(reason).toContain('Access does not cover this hostname');
	});

	it.each([
		['an edge block page', answer(403, null, '<html>Error 1010</html>', 'text/html')],
		['a 403 with another body', answer(403, null, 'Access denied', 'text/plain')],
		['a 403 that is not plain text', answer(403, null, 'Forbidden', 'text/html')],
		['a plain-text Forbidden without no-store', answer(403, null, 'Forbidden', 'text/plain')],
		['a 401', answer(401, null, 'Forbidden', 'text/plain')]
	])('fails %s', (_name, result) => {
		expect(judge(result, EXPECTED).verdict).toBe('fail');
	});

	it.each([0, 404, 502, 522])('retries status %i', (status) => {
		expect(judge(answer(status), EXPECTED).verdict).toBe('retry');
	});

	it.each([400, 418, 501])('fails status %i at once', (status) => {
		expect(judge(answer(status), EXPECTED).verdict).toBe('fail');
	});
});
