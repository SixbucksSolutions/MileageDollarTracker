// Judges the answers the dispatched export check gets from the deployed app, and runs the checks in
// order. scripts/check-export.js uses it; scripts/export-check-verdict.spec.js tests it.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - The JSON export, fetched with the export's Access service token, MUST be a 200 of JSON with a
//   `flights` and an `activity` array and the served API version. Only its status, the two counts
//   and its size in bytes are reported.
// - The same token MUST be refused on a non-export API path, by Access's main application, as
//   scripts/export-access-verdict.js judges it.
// - The same token MUST be refused by the Worker's own check on two paths that Access lets it
//   through to but that are not an export resource: a longer path ending in `/export`, and the
//   export with a query string. These test the Worker's exact limit (card #79) on the deployed app.
// - The export with no credentials MUST be redirected to the Access login, as
//   scripts/deploy-access-verdict.js judges it.
// - Nothing here puts a response body, a header or a secret in a reason or a log line.

import { judge as judgeNoLogin, isWorkerRefusal } from './deploy-access-verdict.js';
import { judgeKeptOut } from './export-access-verdict.js';

/** Answers that a Worker or Cloudflare's edge can give for a moment. */
const RETRY_STATUSES = new Set([500, 502, 503, 504, 520, 521, 522, 523, 524, 530]);

/**
 * @typedef {{
 *   status: number,
 *   location: string | null,
 *   contentType?: string | null,
 *   accessAud?: string | null,
 *   body: string,
 *   bytes?: number,
 *   error?: string
 * }} ProbeResult
 *   One answer. Status 0 means the request itself failed, accessAud is the Cf-Access-Aud header and
 *   bytes is the body's size.
 * @typedef {{
 *   origin: string,
 *   teamDomain: string,
 *   mainAud: string,
 *   exportAud: string,
 *   apiVersion: string
 * }} Expected
 * @typedef {{ verdict: 'pass' | 'fail' | 'retry', reason: string }} Verdict
 * @typedef {'service token' | 'none'} Credentials
 * @typedef {{
 *   path: string,
 *   credentials: Credentials,
 *   judge: (result: ProbeResult, expected: Expected) => Verdict
 * }} Check
 */

/**
 * Judges an answer that is retried or failed on its status alone.
 *
 * @param {ProbeResult} result
 * @returns {Verdict | null} The verdict, or null if the status says nothing on its own.
 */
function judgeTransient(result) {
	if (result.status === 0) {
		return { verdict: 'retry', reason: `no answer (${result.error ?? 'unknown error'})` };
	}
	if (RETRY_STATUSES.has(result.status)) {
		return { verdict: 'retry', reason: `status ${result.status}` };
	}
	return null;
}

/**
 * Judges the JSON export fetched with the service token.
 *
 * @param {ProbeResult} result
 * @param {Expected} expected
 * @returns {Verdict}
 */
export function judgeExport(result, expected) {
	if (result.status !== 200) {
		if (isWorkerRefusal(result)) {
			return { verdict: 'fail', reason: "status 403 from the Worker's own token check" };
		}
		const transient = judgeTransient(result);
		if (transient) return transient;
		if (result.status >= 300 && result.status < 400) {
			return { verdict: 'fail', reason: `status ${result.status}, a redirect` };
		}
		return { verdict: 'fail', reason: `status ${result.status}` };
	}
	const type = (result.contentType ?? '').toLowerCase();
	if (!type.startsWith('application/json')) {
		return { verdict: 'fail', reason: 'status 200 with a content type that is not JSON' };
	}
	/** @type {unknown} */
	let data;
	try {
		data = JSON.parse(result.body);
	} catch {
		return { verdict: 'fail', reason: 'status 200 with a body that is not JSON' };
	}
	if (typeof data !== 'object' || data === null) {
		return { verdict: 'fail', reason: 'status 200 with JSON that is not an object' };
	}
	const { apiVersion, flights, activity } = /** @type {Record<string, unknown>} */ (data);
	if (!Array.isArray(flights) || !Array.isArray(activity)) {
		return {
			verdict: 'fail',
			reason: 'status 200 with JSON that lacks a flights or an activity array'
		};
	}
	if (apiVersion !== expected.apiVersion) {
		return {
			verdict: 'fail',
			reason: `status 200 with JSON whose apiVersion is not ${expected.apiVersion}`
		};
	}
	const bytes = result.bytes ?? new TextEncoder().encode(result.body).byteLength;
	return {
		verdict: 'pass',
		reason: `status 200, JSON with ${flights.length} flights and ${activity.length} activity rows, ${bytes} bytes`
	};
}

/**
 * Judges a path that Access lets the service token through to but that is not an export resource:
 * only the Worker's own refusal passes.
 *
 * @param {ProbeResult} result
 * @returns {Verdict}
 */
export function judgeWorkerRefusal(result) {
	if (isWorkerRefusal(result)) {
		return { verdict: 'pass', reason: "status 403 from the Worker's own token check" };
	}
	const transient = judgeTransient(result);
	if (transient) return transient;
	if (result.status >= 200 && result.status < 300) {
		return {
			verdict: 'fail',
			reason: `status ${result.status}, so the Worker admitted the service token outside the export`
		};
	}
	return {
		verdict: 'fail',
		reason: `status ${result.status}, which is not the Worker's own refusal`
	};
}

/**
 * The checks, in the order they run, for the served API version.
 *
 * @param {string} apiVersion
 * @returns {Check[]}
 */
export function exportChecks(apiVersion) {
	const base = `/api/${apiVersion}`;
	return [
		{ path: `${base}/export`, credentials: 'service token', judge: judgeExport },
		{ path: `${base}/flights`, credentials: 'service token', judge: judgeKeptOut },
		{ path: `${base}/flights/export`, credentials: 'service token', judge: judgeWorkerRefusal },
		{ path: `${base}/export?check=1`, credentials: 'service token', judge: judgeWorkerRefusal },
		{ path: `${base}/export`, credentials: 'none', judge: judgeNoLogin }
	];
}

/**
 * Runs every check in turn, retrying one when its verdict says so until deadlineMs has passed since
 * its first try. Returns true when every check passed.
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
export async function runExportChecks({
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
	for (const { path, credentials, judge } of exportChecks(expected.apiVersion)) {
		const what = `GET ${path} with ${credentials === 'none' ? 'no credentials' : 'the service token'}`;
		const started = now();
		for (;;) {
			const { verdict, reason } = judge(await probe(path, credentials), expected);
			if (verdict === 'pass') {
				log(`Passed: ${what} got ${reason}.`);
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
