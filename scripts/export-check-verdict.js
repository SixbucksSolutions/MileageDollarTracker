// Judges the answers the dispatched export check gets from the deployed app, and runs the checks in
// order. scripts/check-export.js uses it; scripts/export-check-verdict.spec.js tests it.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - The JSON export, fetched with the export's Access service token, MUST be a 200 of JSON with a
//   `flights`, an `activity` and a `tickets` array (card #182) and the served API version. Only its
//   status, the three counts and its size in bytes are reported.
// - The same token MUST be refused on a non-export API path, by Access's main application, as
//   scripts/export-access-verdict.js judges it.
// - The same token MUST be refused by the Worker's own check on two paths that Access lets it
//   through to but that are not an export resource: a longer path ending in `/export`, and the
//   export with a query string. These test the Worker's exact limit (card #79) on the deployed app.
// - The export with no credentials MUST be redirected to the Access login, as
//   scripts/deploy-access-verdict.js judges it.
// - Nothing here puts a response body, a header or a secret in a reason or a log line. A fetch
//   error is named by its `cause.code` or its `name` only, never its message, because Node's message
//   for a header it refuses contains the header's value.
// - The Client ID and Client Secret MUST be checked before any request, so that a malformed one
//   fails with a fixed message and never reaches fetch.

import { judge as judgeNoLogin, isWorkerRefusal } from './deploy-access-verdict.js';
import { judgeKeptOut } from './export-access-verdict.js';

/** Answers that a Worker or Cloudflare's edge can give for a moment. */
const RETRY_STATUSES = new Set([500, 502, 503, 504, 520, 521, 522, 523, 524, 530]);

/** A Client ID, as deploy.yml and provision.yml require it. */
const CLIENT_ID_PATTERN = /^[A-Za-z0-9._-]{1,256}$/;

/** A Client Secret: printable ASCII with no space, so nothing a header could refuse. */
const CLIENT_SECRET_PATTERN = /^[\x21-\x7e]{1,1024}$/;

const AUD_PATTERN = /^[0-9a-f]{64}$/;

/**
 * Returns a fixed message if the Client ID or the Client Secret is missing or malformed, or null if
 * both may be sent. The message never contains either value.
 *
 * @param {string} clientId
 * @param {string} clientSecret
 * @returns {string | null}
 */
export function credentialsProblem(clientId, clientSecret) {
	if (clientId === '' || clientSecret === '') {
		return 'ACCESS_EXPORT_CLIENT_ID or ACCESS_EXPORT_CLIENT_SECRET is not set. Both are secrets of the production environment, as AGENTS.md says.';
	}
	if (!CLIENT_ID_PATTERN.test(clientId)) {
		return 'ACCESS_EXPORT_CLIENT_ID is not a single Client ID.';
	}
	if (!CLIENT_SECRET_PATTERN.test(clientSecret)) {
		return 'ACCESS_EXPORT_CLIENT_SECRET has a character that a header cannot carry, such as a space or a line break.';
	}
	return null;
}

/**
 * Describes why a fetch failed, by its cause's code or name, or its own name, never a message. A
 * cause with no code of its own that is an AggregateError is described by its first inner error's
 * code or name. A `TypeError` with no cause is fetch refusing the request itself, such as a header
 * value it will not send, and would fail again, so it is permanent. A timeout (`TimeoutError`) or
 * a network failure (a `TypeError` with a cause) is not.
 *
 * @param {unknown} error
 * @returns {{ error: string, permanent: boolean }}
 */
export function describeFetchError(error) {
	if (typeof error !== 'object' || error === null) {
		return { error: 'unknown error', permanent: false };
	}
	const { name, cause } = /** @type {{ name?: unknown, cause?: unknown }} */ (error);
	if (typeof cause === 'object' && cause !== null) {
		const {
			code,
			name: causeName,
			errors
		} = /** @type {{ code?: unknown, name?: unknown, errors?: unknown }} */ (cause);
		if (typeof code === 'string') return { error: code, permanent: false };
		// A fallback for an AggregateError cause with no code of its own: its first inner error's.
		if (Array.isArray(errors) && errors.length > 0) {
			const first = /** @type {unknown} */ (errors[0]);
			if (typeof first === 'object' && first !== null) {
				const { code: innerCode, name: innerName } =
					/** @type {{ code?: unknown, name?: unknown }} */ (first);
				if (typeof innerCode === 'string') return { error: innerCode, permanent: false };
				if (typeof innerName === 'string') return { error: innerName, permanent: false };
			}
		}
		if (typeof causeName === 'string') return { error: causeName, permanent: false };
		return { error: 'unknown error', permanent: false };
	}
	const errorName = typeof name === 'string' ? name : 'unknown error';
	return { error: errorName, permanent: errorName === 'TypeError' };
}

/**
 * @typedef {{
 *   status: number,
 *   location: string | null,
 *   contentType?: string | null,
 *   accessAud?: string | null,
 *   body: string,
 *   cacheControl?: string | null,
 *   bytes?: number,
 *   error?: string,
 *   permanent?: boolean
 * }} ProbeResult
 *   One answer. Status 0 means the request itself failed, and permanent that it would fail again.
 *   accessAud is the Cf-Access-Aud header and bytes is the body's size.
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
	const { apiVersion, flights, activity, tickets } = /** @type {Record<string, unknown>} */ (data);
	if (!Array.isArray(flights) || !Array.isArray(activity) || !Array.isArray(tickets)) {
		return {
			verdict: 'fail',
			reason: 'status 200 with JSON that lacks a flights, an activity or a tickets array'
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
		reason: `status 200, JSON with ${flights.length} flights, ${activity.length} activity rows and ${tickets.length} tickets, ${bytes} bytes`
	};
}

/**
 * Whether Access answered instead of the Worker: a 401 or 403 that names an application in its
 * Cf-Access-Aud header, or a redirect to the team domain.
 *
 * @param {ProbeResult} result
 * @param {Expected} expected
 */
function isAccessAnswer(result, { origin, teamDomain }) {
	if (result.status === 401 || result.status === 403) {
		return AUD_PATTERN.test((result.accessAud ?? '').trim().toLowerCase());
	}
	if (result.status >= 300 && result.status < 400) {
		try {
			const url = new URL(result.location ?? '', origin);
			return url.protocol === 'https:' && url.host === teamDomain.toLowerCase();
		} catch {
			return false;
		}
	}
	return false;
}

/**
 * Judges a path that Access lets the service token through to but that is not an export resource:
 * only the Worker's own refusal passes. A refusal by Access fails too, because it means Access does
 * not let the token through where provision.yml says it does, so the Worker's check was not tested.
 *
 * @param {ProbeResult} result
 * @param {Expected} expected
 * @returns {Verdict}
 */
export function judgeWorkerRefusal(result, expected) {
	if (isWorkerRefusal(result)) {
		return { verdict: 'pass', reason: "status 403 from the Worker's own token check" };
	}
	if (isAccessAnswer(result, expected)) {
		return {
			verdict: 'fail',
			reason: `status ${result.status} from Access, not the Worker, so Access did not let the service token through here as provision.yml expects, and the Worker's check was not reached`
		};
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
			const result = await probe(path, credentials);
			// A request that fetch refused to send would be refused again, so it is not retried.
			const { verdict, reason } =
				result.status === 0 && result.permanent
					? { verdict: 'fail', reason: `no request was sent (${result.error ?? 'unknown error'})` }
					: judge(result, expected);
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
