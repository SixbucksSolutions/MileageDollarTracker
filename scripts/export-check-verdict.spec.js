import { describe, expect, it } from 'vitest';
import {
	credentialsProblem,
	describeFetchError,
	exportChecks,
	judgeExport,
	judgeWorkerRefusal,
	runExportChecks
} from './export-check-verdict.js';

// Every value here is fictional.
const MAIN_AUD = 'a'.repeat(64);
const EXPORT_AUD = 'b'.repeat(64);
const API_VERSION = '2099-01-01';
const EXPECTED = {
	origin: 'https://app.example.com',
	teamDomain: 'example-team.cloudflareaccess.com',
	mainAud: MAIN_AUD,
	exportAud: EXPORT_AUD,
	apiVersion: API_VERSION
};
/** A word that stands for the export's content, which MUST NOT reach a reason or a log line. */
const MARK = 'Fictional seat purchase';
/**
 * @param {number} status
 * @param {{ location?: string | null, body?: string, contentType?: string | null, cacheControl?: string | null, accessAud?: string | null, bytes?: number }} [rest]
 */
const answer = (status, rest = {}) => ({
	status,
	location: null,
	body: '',
	contentType: null,
	accessAud: null,
	...rest
});
const exportBody = JSON.stringify({
	apiVersion: API_VERSION,
	schemaVersion: 6,
	exportedAt: '2099-01-01T00:00:00.000Z',
	flights: [
		{ origin: 'SFO', destination: 'ORD', departureDate: '2099-01-01' },
		{ origin: 'ORD', destination: 'SFO', departureDate: '2099-01-02' }
	],
	activity: [{ activityDate: '2099-01-03', description: MARK }],
	tickets: [{ id: '00000000-0000-4000-8000-0000000000a1', airfareCents: 45600 }]
});
const EXPORT_OK = answer(200, {
	body: exportBody,
	contentType: 'application/json',
	bytes: new TextEncoder().encode(exportBody).byteLength
});
const WORKER_REFUSAL = answer(403, {
	body: 'Forbidden',
	contentType: 'text/plain; charset=utf-8',
	cacheControl: 'no-store'
});
const ACCESS_LOGIN = answer(302, {
	location: 'https://example-team.cloudflareaccess.com/cdn-cgi/access/login/worker?x=1'
});
const MAIN_REFUSAL = answer(401, {
	body: '<!DOCTYPE html><title>Error</title>',
	contentType: 'text/html',
	accessAud: MAIN_AUD
});

describe('exportChecks', () => {
	it('checks the export, a non-export path, two near misses and the export with no login', () => {
		expect(exportChecks(API_VERSION).map(({ path, credentials }) => [path, credentials])).toEqual([
			[`/api/${API_VERSION}/export`, 'service token'],
			[`/api/${API_VERSION}/flights`, 'service token'],
			[`/api/${API_VERSION}/flights/export`, 'service token'],
			[`/api/${API_VERSION}/export?check=1`, 'service token'],
			[`/api/${API_VERSION}/export`, 'none']
		]);
	});
});

describe('judgeExport', () => {
	it('passes a 200 of the export JSON, with the counts and the size and nothing else', () => {
		const { verdict, reason } = judgeExport(EXPORT_OK, EXPECTED);
		expect(verdict).toBe('pass');
		expect(reason).toBe(
			`status 200, JSON with 2 flights, 1 activity rows and 1 tickets, ${EXPORT_OK.bytes} bytes`
		);
		expect(reason).not.toContain(MARK);
		expect(reason).not.toContain('SFO');
	});

	it('counts the bytes of the body when no size is given', () => {
		const { reason } = judgeExport({ ...EXPORT_OK, bytes: undefined }, EXPECTED);
		expect(reason).toContain(`${EXPORT_OK.bytes} bytes`);
	});

	it.each([
		['the Worker refused the token', WORKER_REFUSAL, "Worker's own token check"],
		['Access refused the token', MAIN_REFUSAL, 'status 401'],
		['Access redirected to its login', ACCESS_LOGIN, 'a redirect'],
		['the answer is CSV', { ...EXPORT_OK, contentType: 'text/csv' }, 'not JSON'],
		['the body is not JSON', { ...EXPORT_OK, body: `{${MARK}` }, 'not JSON'],
		['the JSON is not an object', { ...EXPORT_OK, body: '[]' }, 'lacks'],
		['the JSON is null', { ...EXPORT_OK, body: 'null' }, 'not an object'],
		[
			'the JSON has no activity',
			{ ...EXPORT_OK, body: JSON.stringify({ apiVersion: API_VERSION, flights: [] }) },
			'lacks'
		],
		[
			'the JSON has no tickets',
			{
				...EXPORT_OK,
				body: JSON.stringify({ apiVersion: API_VERSION, flights: [], activity: [] })
			},
			'lacks'
		],
		[
			'the JSON is of another API version',
			{
				...EXPORT_OK,
				body: JSON.stringify({ apiVersion: '2000-01-01', flights: [], activity: [], tickets: [] })
			},
			'apiVersion'
		],
		['a 404', answer(404), 'status 404']
	])('fails when %s', (_, result, words) => {
		const { verdict, reason } = judgeExport(result, EXPECTED);
		expect(verdict).toBe('fail');
		expect(reason).toContain(words);
		expect(reason).not.toContain(MARK);
	});

	it.each([0, 502, 530])('retries status %i', (status) => {
		expect(judgeExport(answer(status), EXPECTED).verdict).toBe('retry');
	});
});

describe('judgeWorkerRefusal', () => {
	it("passes the Worker's own refusal", () => {
		expect(judgeWorkerRefusal(WORKER_REFUSAL, EXPECTED).verdict).toBe('pass');
	});

	it('fails a 200, naming the leak, without the body', () => {
		const { verdict, reason } = judgeWorkerRefusal(EXPORT_OK, EXPECTED);
		expect(verdict).toBe('fail');
		expect(reason).toContain('admitted the service token outside the export');
		expect(reason).not.toContain(MARK);
	});

	it.each([
		['a 401 refusal by the main application', MAIN_REFUSAL],
		[
			'a 403 refusal by the export application',
			{ ...MAIN_REFUSAL, status: 403, accessAud: EXPORT_AUD }
		],
		["Access's redirect to its login", ACCESS_LOGIN]
	])('fails %s, naming Access and not the Worker', (_, result) => {
		const { verdict, reason } = judgeWorkerRefusal(result, EXPECTED);
		expect(verdict).toBe('fail');
		expect(reason).toContain('from Access, not the Worker');
		expect(reason).toContain("the Worker's check was not reached");
	});

	it.each([
		['an API 404', answer(404, { body: '{}', contentType: 'application/problem+json' })],
		['a 403 with another body', answer(403, { body: 'Access denied', contentType: 'text/plain' })],
		['a plain-text Forbidden without no-store', { ...WORKER_REFUSAL, cacheControl: null }],
		['a redirect elsewhere', answer(302, { location: 'https://evil.example/' })]
	])('fails %s', (_, result) => {
		const { verdict, reason } = judgeWorkerRefusal(result, EXPECTED);
		expect(verdict).toBe('fail');
		expect(reason).not.toContain('from Access');
	});

	it.each([0, 503])('retries status %i', (status) => {
		expect(judgeWorkerRefusal(answer(status), EXPECTED).verdict).toBe('retry');
	});
});

describe('credentialsProblem', () => {
	const ID = '00000000000000000000000000000000.access';
	const SECRET = 'f'.repeat(64);

	it('accepts a Client ID and a Client Secret that a header can carry', () => {
		expect(credentialsProblem(ID, SECRET)).toBeNull();
	});

	it.each([
		['no Client ID', '', SECRET],
		['no Client Secret', ID, ''],
		['a Client ID with a line feed', `${ID}\n`, SECRET],
		['a Client ID with a space', `${ID} `, SECRET],
		['a Client ID with a NUL', `${ID}\0`, SECRET],
		['a Client Secret with a carriage return', ID, `${SECRET}\rFAKE`],
		['a Client Secret with a line feed', ID, `${SECRET}\nFAKE`],
		['a Client Secret with a NUL', ID, `${SECRET}\0FAKE`],
		['a Client Secret with a space', ID, `${SECRET} FAKE`],
		['a Client Secret with a non-ASCII letter', ID, `${SECRET}\u00e9`]
	])('refuses %s with a fixed message that names neither value', (_, id, secret) => {
		const message = credentialsProblem(id, secret);
		expect(message).toMatch(/^ACCESS_EXPORT_CLIENT_/);
		expect(message).not.toContain(SECRET);
		expect(message).not.toContain(ID);
		expect(message).not.toContain('FAKE');
	});
});

describe('describeFetchError', () => {
	it("names a header value fetch refuses by the error's name, as permanent, without its message", async () => {
		const error = await fetch('https://example.invalid/', {
			headers: { 'x-fictional': 'a\nFAKE-SECRET' }
		}).catch((/** @type {unknown} */ e) => e);
		const described = describeFetchError(error);
		expect(described).toEqual({ error: 'TypeError', permanent: true });
		expect(JSON.stringify(described)).not.toContain('FAKE-SECRET');
	});

	it("names a network failure by its cause's code, as not permanent", () => {
		const error = new TypeError('fetch failed FAKE-SECRET', {
			cause: Object.assign(new Error('FAKE-SECRET'), { code: 'ECONNRESET' })
		});
		expect(describeFetchError(error)).toEqual({ error: 'ECONNRESET', permanent: false });
	});

	it("names a network failure with no code by its cause's name", () => {
		const error = new TypeError('fetch failed', { cause: new Error('FAKE-SECRET') });
		expect(describeFetchError(error)).toEqual({ error: 'Error', permanent: false });
	});

	it("names a refused connection by its AggregateError cause's first inner code", () => {
		const cause = new AggregateError(
			[Object.assign(new Error('FAKE-SECRET'), { code: 'ECONNREFUSED' })],
			'FAKE-SECRET'
		);
		const described = describeFetchError(new TypeError('fetch failed FAKE-SECRET', { cause }));
		expect(described).toEqual({ error: 'ECONNREFUSED', permanent: false });
	});

	it("uses the first of an AggregateError cause's inner errors", () => {
		const cause = new AggregateError([
			Object.assign(new Error('FAKE-SECRET'), { code: 'ECONNREFUSED' }),
			Object.assign(new Error('FAKE-SECRET'), { code: 'ENETUNREACH' })
		]);
		const described = describeFetchError(new TypeError('fetch failed', { cause }));
		expect(described).toEqual({ error: 'ECONNREFUSED', permanent: false });
	});

	it("names an AggregateError cause's inner error by its name when it has no code, never its message", () => {
		const cause = new AggregateError([new Error('FAKE-SECRET')], 'FAKE-SECRET');
		const described = describeFetchError(new TypeError('fetch failed', { cause }));
		expect(described).toEqual({ error: 'Error', permanent: false });
		expect(JSON.stringify(described)).not.toContain('FAKE-SECRET');
	});

	it('names a timeout by its name, as not permanent', () => {
		const error = new DOMException('FAKE-SECRET', 'TimeoutError');
		expect(describeFetchError(error)).toEqual({ error: 'TimeoutError', permanent: false });
	});

	it('names anything else as an unknown error', () => {
		expect(describeFetchError('FAKE-SECRET')).toEqual({ error: 'unknown error', permanent: false });
	});
});

describe('runExportChecks', () => {
	/**
	 * Runs the checks against canned answers, on a fake clock that each sleep advances.
	 *
	 * @param {(path: string, credentials: string, attempt: number) => ReturnType<typeof answer>} answerFor
	 */
	async function run(answerFor) {
		let clock = 0;
		/** @type {string[]} */
		const lines = [];
		/** @type {string[]} */
		const errors = [];
		/** @type {Map<string, number>} */
		const attempts = new Map();
		const passed = await runExportChecks({
			probe: (path, credentials) => {
				const key = `${credentials} ${path}`;
				const attempt = (attempts.get(key) ?? 0) + 1;
				attempts.set(key, attempt);
				return Promise.resolve(answerFor(path, credentials, attempt));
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
			error: (line) => errors.push(line)
		});
		return { passed, lines, errors, attempts };
	}

	/** @param {string} path @param {string} credentials */
	const healthy = (path, credentials) => {
		if (credentials === 'none') return ACCESS_LOGIN;
		if (path === `/api/${API_VERSION}/export`) return EXPORT_OK;
		if (path === `/api/${API_VERSION}/flights`) return MAIN_REFUSAL;
		return WORKER_REFUSAL;
	};

	it('passes a healthy app, and logs no body', async () => {
		const { passed, lines, errors } = await run(healthy);
		expect(passed).toBe(true);
		expect(errors).toEqual([]);
		expect(lines).toHaveLength(5);
		expect(lines[0]).toBe(
			`Passed: GET /api/${API_VERSION}/export with the service token got status 200, JSON with 2 flights, 1 activity rows and 1 tickets, ${EXPORT_OK.bytes} bytes.`
		);
		expect(lines.at(-1)).toContain(`GET /api/${API_VERSION}/export with no credentials`);
		expect(lines.join('\n')).not.toContain(MARK);
	});

	it('fails when the Worker serves the export with a query string, and logs no body', async () => {
		const { passed, errors } = await run((path, credentials) =>
			path.includes('?') ? EXPORT_OK : healthy(path, credentials)
		);
		expect(passed).toBe(false);
		expect(errors).toHaveLength(1);
		expect(errors[0]).toContain('?check=1');
		expect(errors[0]).not.toContain(MARK);
	});

	it('fails when the Worker refuses the export, and goes on to the other checks', async () => {
		const { passed, errors, attempts } = await run((path, credentials) =>
			credentials !== 'none' && path === `/api/${API_VERSION}/export`
				? WORKER_REFUSAL
				: healthy(path, credentials)
		);
		expect(passed).toBe(false);
		expect(errors).toHaveLength(1);
		expect(attempts.size).toBe(5);
	});

	it('retries a 503 until it passes', async () => {
		const { passed, attempts } = await run((path, credentials, attempt) =>
			attempt === 1 ? answer(503) : healthy(path, credentials)
		);
		expect(passed).toBe(true);
		expect(attempts.get(`service token /api/${API_VERSION}/export`)).toBe(2);
	});

	it('fails a request fetch refused to send at once, without retrying it', async () => {
		const { passed, errors, attempts } = await run((path, credentials) =>
			credentials !== 'none' && path === `/api/${API_VERSION}/export`
				? { ...answer(0), error: 'TypeError', permanent: true }
				: healthy(path, credentials)
		);
		expect(passed).toBe(false);
		expect(attempts.get(`service token /api/${API_VERSION}/export`)).toBe(1);
		expect(errors).toEqual([
			`::error::Failed: GET /api/${API_VERSION}/export with the service token got no request was sent (TypeError).`
		]);
	});

	it('gives up on a path that keeps failing after the deadline', async () => {
		const { passed, errors, attempts } = await run((path, credentials) =>
			path.endsWith('/flights/export') ? answer(0) : healthy(path, credentials)
		);
		expect(passed).toBe(false);
		expect(errors).toHaveLength(1);
		expect(attempts.get(`service token /api/${API_VERSION}/flights/export`)).toBeGreaterThan(10);
	});
});
