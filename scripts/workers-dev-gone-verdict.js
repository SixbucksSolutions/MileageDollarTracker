// Judges the answers that the Worker's workers.dev hostname gives to requests with no credentials,
// once its route is off and no Access application covers it (card #94), and runs those checks in
// order. scripts/check-workers-dev-gone.js uses it; scripts/workers-dev-gone-verdict.spec.js tests
// it.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// Cloudflare's list of Workers errors (https://developers.cloudflare.com/workers/observability/errors/,
// checked on 2026-12-13) says error 1042 is "also returned for a workers.dev URL with no Worker
// serving it, such as a Worker with its workers.dev route disabled". That answer comes from
// Cloudflare's edge, and the Worker's code never sends it (scripts/workers-dev-gone-verdict.spec.js
// checks src/ for it).
//
// Which form the edge sends depends on compression, as observed on 2026-12-13; Cloudflare's docs do
// not describe the second form. A client that sends no Accept-Encoding header, as curl does by
// default, gets a 404 of text/plain with the body "error code: 1042". A client that accepts gzip,
// br or zstd gets a 404 of text/html, Cloudflare's workers.dev not-found page, which carries no
// error code: its title is "Page not found", its heading "There is nothing here yet", and its
// favicon https://workers.cloudflare.com/favicon.ico. Node's fetch always gets the page, even with
// "accept-encoding: identity". With no Access application in front of the hostname, these two forms
// are the only answers that pass, and the Worker's code never sends any of the page's three marks
// either (scripts/workers-dev-gone-verdict.spec.js checks src/ for them).
//
// - Only Cloudflare's no-Worker answer passes: the plain text "error code: 1042", or Cloudflare's
//   HTML error page with that code, on a 4xx or 5xx status; or the workers.dev not-found page, on
//   exactly a 404 of text/html with no Cf-Access-Aud header and all three of its marks.
// - Access's answer (a redirect to the team domain, or a 401 or 403 that names an application in
//   its Cf-Access-Aud header) means Access still covers the hostname, and the Worker's answer (its
//   403 refusal, its API's 404 or the app's page) means the route is still on. Both are retried
//   until the deadline, because Access changes take a moment to reach the edge, and then fail.
// - No answer and a 5xx are retried the same way. Any other answer fails at once.
// - Nothing here sends credentials or prints a response body.

import { WORKER_NAME } from './app-hosts.js';
import { PAGE_MARKS } from './deploy-access-verdict.js';

/**
 * The paths requested, with no credentials: the root, and an export path on the API date
 * 2000-01-01, which the app never serves, where the export's Access application used to be.
 */
export const GONE_PATHS = ['/', '/api/2000-01-01/flights/export'];

/** Answers that Cloudflare's edge can give for a moment. */
const RETRY_STATUSES = new Set([500, 502, 503, 504, 520, 521, 522, 523, 524, 530]);

const AUD_PATTERN = /^[0-9a-f]{64}$/;

/**
 * @typedef {{
 *   status: number,
 *   location: string | null,
 *   contentType?: string | null,
 *   accessAud?: string | null,
 *   body: string,
 *   error?: string
 * }} ProbeResult
 *   One answer; status 0 means the request itself failed, and accessAud is the Cf-Access-Aud header.
 * @typedef {{ origin: string, teamDomain: string }} Expected
 * @typedef {{ verdict: 'pass' | 'fail' | 'retry', reason: string }} Verdict
 */

/**
 * Whether the hostname is exactly this Worker's workers.dev hostname on some account's workers.dev
 * subdomain: "mileage-dollar-tracker.<one label>.workers.dev".
 *
 * @param {string} host
 */
export function isWorkersDevHostOfWorker(host) {
	const prefix = `${WORKER_NAME}.`;
	const suffix = '.workers.dev';
	if (!host.startsWith(prefix) || !host.endsWith(suffix)) return false;
	const label = host.slice(prefix.length, host.length - suffix.length);
	return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label);
}

/**
 * Whether the answer is Cloudflare's error 1042, which its edge sends for a workers.dev hostname
 * that no Worker serves.
 *
 * @param {ProbeResult} result
 */
export function isNoWorkerError(result) {
	return result.status >= 400 && result.status < 600 && cloudflareErrorCode(result) === '1042';
}

/**
 * The three marks of Cloudflare's workers.dev not-found page, as observed on 2026-12-13. All three
 * MUST be present for the page to count.
 */
export const NOT_FOUND_PAGE_MARKS = [
	'<title>Page not found</title>',
	'<h1>There is nothing here yet</h1>',
	'href="https://workers.cloudflare.com/favicon.ico"'
];

/**
 * Whether the answer is Cloudflare's workers.dev not-found page, which its edge sends for a
 * workers.dev hostname that no Worker serves to a client that accepts compression: exactly a 404 of
 * text/html, with no Cf-Access-Aud header, and every mark of the page in its body.
 *
 * @param {ProbeResult} result
 */
export function isNotFoundPage(result) {
	const type = (result.contentType ?? '').trim().toLowerCase();
	return (
		result.status === 404 &&
		(type === 'text/html' || type.startsWith('text/html;')) &&
		(result.accessAud ?? '') === '' &&
		NOT_FOUND_PAGE_MARKS.every((mark) => result.body.includes(mark))
	);
}

/**
 * Cloudflare's error code in the answer, as its digits, when the body is its plain-text error
 * ("error code: N") or its HTML error page; otherwise null. The code is Cloudflare's, not the app's
 * data, so a failure line MAY name it, and nothing else from the body.
 *
 * @param {ProbeResult} result
 * @returns {string | null}
 */
export function cloudflareErrorCode(result) {
	const body = result.body.trim();
	const text = /^error code: (\d{1,6})$/.exec(body);
	if (text) return text[1];
	if (!body.startsWith('<')) return null;
	const page = /<span class="cf-error-code">(\d{1,6})<\/span>/.exec(body);
	return page ? page[1] : null;
}

/**
 * Describes Access's answer, or returns null if the answer is not Access's.
 *
 * @param {ProbeResult} result
 * @param {Expected} expected
 * @returns {string | null}
 */
function accessAnswer(result, { origin, teamDomain }) {
	if (result.status >= 300 && result.status < 400) {
		try {
			const url = new URL(result.location ?? '', origin);
			if (url.protocol === 'https:' && url.host === teamDomain.toLowerCase()) {
				return `status ${result.status}, a redirect to the Access login`;
			}
		} catch {
			// An unreadable Location is not Access's.
		}
		return null;
	}
	if (
		(result.status === 401 || result.status === 403) &&
		AUD_PATTERN.test((result.accessAud ?? '').trim().toLowerCase())
	) {
		return `status ${result.status} from Access`;
	}
	return null;
}

/**
 * Describes the Worker's answer, or returns null if the answer is not the Worker's.
 *
 * @param {ProbeResult} result
 * @returns {string | null}
 */
function workerAnswer(result) {
	const type = (result.contentType ?? '').toLowerCase();
	if (PAGE_MARKS.some((mark) => result.body.includes(mark))) {
		return `status ${result.status} with the app's page`;
	}
	if (result.status === 403 && result.body === 'Forbidden' && type.startsWith('text/plain')) {
		return "status 403 from the Worker's own token check";
	}
	if (result.status === 404 && type.startsWith('application/problem+json')) {
		return "status 404 from the Worker's API";
	}
	return null;
}

/**
 * Judges one answer to a request with no credentials.
 *
 * @param {ProbeResult} result
 * @param {Expected} expected
 * @returns {Verdict}
 */
export function judgeGone(result, expected) {
	if (isNoWorkerError(result)) {
		return {
			verdict: 'pass',
			reason: `status ${result.status}, Cloudflare's error 1042, which its edge sends for a workers.dev hostname that no Worker serves, with no Access in front`
		};
	}
	if (isNotFoundPage(result)) {
		return {
			verdict: 'pass',
			reason: `status ${result.status}, Cloudflare's workers.dev not-found page, which its edge sends for a workers.dev hostname that no Worker serves to a client that accepts compression, with no Access in front`
		};
	}
	const worker = workerAnswer(result);
	if (worker) {
		return { verdict: 'retry', reason: `${worker}, so the request still reaches the Worker` };
	}
	if (result.status >= 200 && result.status < 300) {
		return { verdict: 'fail', reason: `status ${result.status}, which only the Worker could send` };
	}
	const access = accessAnswer(result, expected);
	if (access) {
		return { verdict: 'retry', reason: `${access}, so Access still covers this hostname` };
	}
	if (result.status === 0) {
		return { verdict: 'retry', reason: `no answer (${result.error ?? 'unknown error'})` };
	}
	if (RETRY_STATUSES.has(result.status)) {
		return { verdict: 'retry', reason: `status ${result.status}` };
	}
	const code = cloudflareErrorCode(result);
	return {
		verdict: 'fail',
		reason: code
			? `status ${result.status}, Cloudflare error ${code}, which is not error 1042`
			: `status ${result.status}, which is neither Cloudflare's error 1042 nor its workers.dev not-found page`
	};
}

/**
 * Runs the request to each path in turn, retrying one when its verdict says so until deadlineMs
 * has passed since its first try. Returns true when every path passed.
 *
 * @param {{
 *   probe: (path: string) => Promise<ProbeResult>,
 *   expected: Expected,
 *   deadlineMs: number,
 *   retryDelayMs: number,
 *   now?: () => number,
 *   sleep?: (ms: number) => Promise<void>,
 *   log?: (line: string) => void,
 *   error?: (line: string) => void
 * }} options
 */
export async function runGoneChecks({
	probe,
	expected,
	deadlineMs,
	retryDelayMs,
	now = Date.now,
	sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
	log = console.log,
	error = console.error
}) {
	let passed = true;
	for (const path of GONE_PATHS) {
		const started = now();
		for (;;) {
			const { verdict, reason } = judgeGone(await probe(path), expected);
			if (verdict === 'pass') {
				log(`Passed: GET ${path} with no credentials got ${reason}.`);
				break;
			}
			if (verdict === 'fail' || now() - started > deadlineMs) {
				error(`::error::Failed: GET ${path} with no credentials got ${reason}.`);
				passed = false;
				break;
			}
			log(`GET ${path} with no credentials got ${reason}; trying again.`);
			await sleep(retryDelayMs);
		}
	}
	return passed;
}
