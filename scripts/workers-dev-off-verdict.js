// Judges whether requests to the Worker's former workers.dev hostname still reach the Worker, and
// runs those checks in order. scripts/check-workers-dev-off.js uses it;
// scripts/workers-dev-off-verdict.spec.js tests it.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// The Worker's workers.dev route is off (card #94). Cloudflare's list of Workers errors
// (https://developers.cloudflare.com/workers/observability/errors/) says error 1042 is "also
// returned for a workers.dev URL with no Worker serving it, such as a Worker with its workers.dev
// route disabled". That answer comes from Cloudflare's edge, and the Worker's code never sends it
// (scripts/workers-dev-off-verdict.spec.js checks src/ for it), so it is the one answer that shows a
// request did not reach the Worker.
//
// Access can answer first. While an Access application covers the hostname, a request with no
// login is redirected to the Access login whether or not a Worker is behind it, so that redirect
// says nothing either way. Two requests are sent, without following redirects:
//
// - With no credentials, to "/". Error 1042 passes. A redirect to the Access login is logged as
//   saying nothing about the Worker, and does not fail the check.
// - With the export's service token, to an export path on the API date 2000-01-01, which the app
//   never serves. While the export's Access application covers the hostname, Access lets the token
//   through on that path to whatever serves the hostname; with no Access application there, nothing
//   stops it. Either way, only error 1042 passes. This is the request that shows the Worker is not
//   reached, so an answer from Access fails it, once its deadline has passed, as proving nothing.
//
// The Worker's own answer, its 403 refusal or its API's 404, means the request still reaches it. It
// is retried until the deadline, in case the route's change has not reached the edge yet, and then
// fails. A 2xx answer or the app's page fails at once. Nothing here prints a response body.

import { WORKER_NAME } from './app-hosts.js';
import { PAGE_MARKS } from './deploy-access-verdict.js';
import { LET_THROUGH_PATHS, refusedByAccess, workerAnswer } from './export-access-verdict.js';

/** The path sent with no credentials. */
export const NO_LOGIN_PATH = '/';

/** The path sent with the service token: an export path on the never-served API date 2000-01-01. */
export const TOKEN_PATH = LET_THROUGH_PATHS[0];

/** Answers that Cloudflare's edge can give for a moment. */
const RETRY_STATUSES = new Set([500, 502, 503, 504, 520, 521, 522, 523, 524, 530]);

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
 * @typedef {{
 *   status: number,
 *   location: string | null,
 *   contentType?: string | null,
 *   accessAud?: string | null,
 *   body: string,
 *   error?: string
 * }} ProbeResult
 *   One answer; status 0 means the request itself failed, and accessAud is the Cf-Access-Aud header.
 * @typedef {{ origin: string, teamDomain: string, mainAud: string, exportAud: string }} Expected
 * @typedef {{ verdict: 'pass' | 'says nothing' | 'fail' | 'retry', reason: string }} Verdict
 * @typedef {'service token' | 'none'} Credentials
 */

/**
 * Whether the answer is Cloudflare's error 1042, which its edge sends for a workers.dev hostname
 * that no Worker serves: the plain-text "error code: 1042", or Cloudflare's HTML error page with
 * that code.
 *
 * @param {ProbeResult} result
 */
export function isNoWorkerError(result) {
	if (result.status < 400 || result.status >= 600) return false;
	const body = result.body.trim();
	return (
		body === 'error code: 1042' ||
		(body.startsWith('<') && /<span class="cf-error-code">1042<\/span>/.test(body))
	);
}

/** The reason given when error 1042 passes. */
const NO_WORKER_REASON =
	"Cloudflare's error 1042, which its edge sends for a workers.dev hostname that no Worker serves";

/**
 * Judges an answer that is neither error 1042 nor Access's, or returns null when it is one of
 * those.
 *
 * @param {ProbeResult} result
 * @returns {Verdict | null}
 */
function judgeNotEdgeNorAccess(result) {
	if (PAGE_MARKS.some((mark) => result.body.includes(mark))) {
		return {
			verdict: 'fail',
			reason: `status ${result.status} with the app's page in the body, so the request reached the Worker`
		};
	}
	if (result.status >= 200 && result.status < 300) {
		return {
			verdict: 'fail',
			reason: `status ${result.status}, which only the Worker could send here`
		};
	}
	const worker = workerAnswer(result);
	if (worker) {
		return { verdict: 'retry', reason: `${worker}, so the request still reaches the Worker` };
	}
	if (result.status === 0) {
		return { verdict: 'retry', reason: `no answer (${result.error ?? 'unknown error'})` };
	}
	if (RETRY_STATUSES.has(result.status)) {
		return { verdict: 'retry', reason: `status ${result.status}` };
	}
	return null;
}

/**
 * Judges the answer to "/" with no credentials.
 *
 * @param {ProbeResult} result
 * @param {Expected} expected
 * @returns {Verdict}
 */
export function judgeNoLogin(result, expected) {
	if (isNoWorkerError(result)) {
		return {
			verdict: 'pass',
			reason: `${NO_WORKER_REASON}, so the request did not reach the Worker`
		};
	}
	const other = judgeNotEdgeNorAccess(result);
	if (other) return other;
	const access = refusedByAccess(result, expected);
	if (access) {
		return {
			verdict: 'says nothing',
			reason: `${access.reason}: Access still covers this hostname and answers before anything behind it, so this answer does not show whether the Worker is reached`
		};
	}
	return {
		verdict: 'fail',
		reason: `status ${result.status}, which is neither Cloudflare's error 1042, nor Access's answer, nor the Worker's`
	};
}

/**
 * Judges the answer to the export path with the service token. Only error 1042 passes.
 *
 * @param {ProbeResult} result
 * @param {Expected} expected
 * @returns {Verdict}
 */
export function judgeWithToken(result, expected) {
	if (isNoWorkerError(result)) {
		return {
			verdict: 'pass',
			reason: `${NO_WORKER_REASON}, on a path Access does not keep the service token out of, so the request did not reach the Worker`
		};
	}
	const other = judgeNotEdgeNorAccess(result);
	if (other) return other;
	const access = refusedByAccess(result, expected);
	if (access) {
		return {
			verdict: 'retry',
			reason: `${access.reason}, so Access answered instead of letting the service token through, and the answer does not show whether the Worker is reached`
		};
	}
	return {
		verdict: 'fail',
		reason: `status ${result.status}, which is neither Cloudflare's error 1042, nor Access's answer, nor the Worker's`
	};
}

/** The checks, in the order they run. */
export const OFF_CHECKS = /** @type {const} */ ([
	{ path: NO_LOGIN_PATH, credentials: 'none', judge: judgeNoLogin },
	{ path: TOKEN_PATH, credentials: 'service token', judge: judgeWithToken }
]);

/**
 * Runs both checks in turn, retrying one when its verdict says so until deadlineMs has passed since
 * its first try. Returns true when the service token's check passed and the other did not fail.
 *
 * @param {{
 *   probe: (path: string, credentials: Credentials) => Promise<ProbeResult>,
 *   expected: Expected,
 *   deadlineMs: number,
 *   retryDelayMs: number,
 *   now?: () => number,
 *   sleep?: (ms: number) => Promise<void>,
 *   log?: (line: string) => void,
 *   error?: (line: string) => void
 * }} options
 */
export async function runOffChecks({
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
	for (const { path, credentials, judge } of OFF_CHECKS) {
		const what = `GET ${path} with ${credentials === 'none' ? 'no credentials' : 'the service token'}`;
		const started = now();
		for (;;) {
			const { verdict, reason } = judge(await probe(path, credentials), expected);
			if (verdict === 'pass') {
				log(`Passed: ${what} got ${reason}.`);
				break;
			}
			if (verdict === 'says nothing') {
				log(`Says nothing about the Worker: ${what} got ${reason}.`);
				break;
			}
			if (verdict === 'fail' || now() - started > deadlineMs) {
				error(`::error::Failed: ${what} got ${reason}.`);
				passed = false;
				break;
			}
			log(`${what} got ${reason}; trying again.`);
			await sleep(retryDelayMs);
		}
	}
	return passed;
}
