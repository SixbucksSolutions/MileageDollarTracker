// Judges the answers to requests that carry the export's Access service token, and runs the
// checks in order. scripts/check-export-access.js uses it; scripts/export-access-verdict.spec.js
// tests it.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// How Access answers a request with service token headers that no Service Auth policy admits
// depends on the Zero Trust organization's strict service token setting: with it on, Access answers
// 401 or 403 with its own error page and a Cf-Access-Aud header naming the application that
// refused; with it off, Access redirects to its login. Both are accepted as Access's refusal. On
// 2026-12-11 this project's organization answered 401 with the main application's AUD tag.
//
// - A request to an export path MUST get past Access: only the Worker's own answer passes. A
//   refusal by Access is retried until that path's deadline, in case the export's Access application has
//   not reached the edge yet, and then fails.
// - A request to any other path MUST NOT get past Access: only a refusal by Access passes, and when
//   it names an application, that MUST be the main one. An answer from the Worker fails at once.
// - The paths use the API date 2000-01-01, which the app never serves, so that the Worker answers
//   them with a refusal or a 404 and never with personal data, whatever the export later serves.
// - Nothing here prints a response body.

/** Export paths, one on each of the export application's two destinations. */
export const LET_THROUGH_PATHS = ['/api/2000-01-01/export', '/api/2000-01-01/export/flights.csv'];

/** Paths that only the main Access application covers: a page and a non-export API path. */
export const KEPT_OUT_PATHS = ['/pace', '/api/2000-01-01/flights'];

/** Answers that a Worker route or a new Access application can give for a minute or so. */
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
 * @typedef {{ origin: string, teamDomain: string, mainAud: string, exportAud: string }} Expected
 * @typedef {{ verdict: 'pass' | 'fail' | 'retry', reason: string }} Verdict
 */

/**
 * Whether the answer is Access's redirect to its login on the team domain.
 *
 * @param {ProbeResult} result
 * @param {Expected} expected
 */
function isAccessLogin(result, { origin, teamDomain }) {
	if (result.status < 300 || result.status >= 400) return false;
	try {
		const url = new URL(result.location ?? '', origin);
		return url.protocol === 'https:' && url.host === teamDomain.toLowerCase();
	} catch {
		return false;
	}
}

/**
 * Names the application whose AUD tag an Access refusal (401 or 403 with a Cf-Access-Aud header)
 * carries, or returns null if the answer is not one.
 *
 * @param {ProbeResult} result
 * @param {Expected} expected
 * @returns {'main' | 'export' | 'another' | null}
 */
function accessRefusal(result, { mainAud, exportAud }) {
	if (result.status !== 401 && result.status !== 403) return null;
	const aud = (result.accessAud ?? '').trim().toLowerCase();
	if (!AUD_PATTERN.test(aud)) return null;
	if (aud === mainAud) return 'main';
	if (aud === exportAud) return 'export';
	return 'another';
}

/**
 * Describes how Access refused the request, or returns null if it did not.
 *
 * @param {ProbeResult} result
 * @param {Expected} expected
 * @returns {{ by: 'main' | 'export' | 'another' | 'login', reason: string } | null}
 */
export function refusedByAccess(result, expected) {
	if (isAccessLogin(result, expected)) {
		return { by: 'login', reason: `status ${result.status}, a redirect to the Access login` };
	}
	const by = accessRefusal(result, expected);
	if (by === null) return null;
	const name = { main: 'the main', export: "the export's", another: 'another' }[by];
	return {
		by,
		reason: `status ${result.status} from Access, refused by ${name} Access application`
	};
}

/**
 * Whether the answer came from the Worker: the refusal that src/lib/server/access.ts sends (403,
 * plain text "Forbidden"), or a 404 from the API, which is always problem JSON.
 *
 * @param {ProbeResult} result
 * @returns {string | null} How the Worker answered, or null if it did not.
 */
export function workerAnswer(result) {
	const type = (result.contentType ?? '').toLowerCase();
	if (result.status === 403 && result.body === 'Forbidden' && type.startsWith('text/plain')) {
		return "status 403 from the Worker's own token check";
	}
	if (result.status === 404 && type.startsWith('application/problem+json')) {
		return "status 404 from the Worker's API";
	}
	return null;
}

/**
 * Judges the answer to an export path, which Access MUST let the service token through to.
 *
 * @param {ProbeResult} result
 * @param {Expected} expected
 * @returns {Verdict}
 */
export function judgeLetThrough(result, expected) {
	const worker = workerAnswer(result);
	if (worker) {
		return { verdict: 'pass', reason: `${worker}, so Access let the service token through` };
	}
	const refusal = refusedByAccess(result, expected);
	if (refusal?.by === 'another') {
		return { verdict: 'fail', reason: refusal.reason };
	}
	if (refusal) {
		return {
			verdict: 'retry',
			reason: `${refusal.reason}, so Access did not let the service token through`
		};
	}
	return judgeOther(result);
}

/**
 * Judges the answer to a path outside the export, which Access MUST keep the service token off.
 *
 * @param {ProbeResult} result
 * @param {Expected} expected
 * @returns {Verdict}
 */
export function judgeKeptOut(result, expected) {
	// The Worker's answer is tested first, so that it fails even if it carries a Cf-Access-Aud
	// header, which Cloudflare does not document: only an answer that is not the Worker's can be
	// Access's refusal.
	const worker = workerAnswer(result);
	if (worker) {
		return {
			verdict: 'fail',
			reason: `${worker}, so Access let the service token through to a path outside the export`
		};
	}
	const refusal = refusedByAccess(result, expected);
	if (refusal?.by === 'main' || refusal?.by === 'login') {
		return { verdict: 'pass', reason: `${refusal.reason}, so Access kept the service token out` };
	}
	if (refusal) {
		return {
			verdict: 'fail',
			reason: `${refusal.reason}, but only the main application covers this path`
		};
	}
	return judgeOther(result);
}

/**
 * Judges an answer that is neither the Worker's nor a refusal by Access.
 *
 * @param {ProbeResult} result
 * @returns {Verdict}
 */
function judgeOther(result) {
	if (result.status === 0) {
		return { verdict: 'retry', reason: `no answer (${result.error ?? 'unknown error'})` };
	}
	if (RETRY_STATUSES.has(result.status)) {
		return { verdict: 'retry', reason: `status ${result.status}` };
	}
	if (result.status >= 300 && result.status < 400) {
		return {
			verdict: 'fail',
			reason: `status ${result.status}, a redirect that is not to the Access login`
		};
	}
	// A 2xx cannot come from the Worker for an API date it never serves, and an edge refusal, such
	// as Browser Integrity Check's error 1010, says nothing about Access, so neither passes.
	return {
		verdict: 'fail',
		reason: `status ${result.status}, which neither Access nor the Worker sends here`
	};
}

/**
 * Runs every check, each path in turn, retrying a path when its verdict says so until deadlineMs
 * has passed since that path's first try. Each path has its own deadline, so that one slow path
 * does not leave the rest with a single try.
 * Returns true when every path passed.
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
export async function runChecks({
	probe,
	expected,
	deadlineMs,
	retryDelayMs,
	now = Date.now,
	sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
	log = console.log,
	error = console.error
}) {
	/** @type {Array<{ path: string, judge: (result: ProbeResult, expected: Expected) => Verdict }>} */
	const checks = [
		...LET_THROUGH_PATHS.map((path) => ({ path, judge: judgeLetThrough })),
		...KEPT_OUT_PATHS.map((path) => ({ path, judge: judgeKeptOut }))
	];
	let passed = true;
	for (const { path, judge } of checks) {
		const started = now();
		for (;;) {
			const { verdict, reason } = judge(await probe(path), expected);
			if (verdict === 'pass') {
				log(`Passed: GET ${path} with the service token got ${reason}.`);
				break;
			}
			if (verdict === 'fail' || now() - started > deadlineMs) {
				error(`::error::Failed: GET ${path} with the service token got ${reason}.`);
				passed = false;
				break;
			}
			log(`GET ${path} with the service token got ${reason}; trying again.`);
			await sleep(retryDelayMs);
		}
	}
	return passed;
}
