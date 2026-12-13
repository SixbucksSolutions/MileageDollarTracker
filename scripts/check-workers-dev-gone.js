// Checks that the Worker's workers.dev hostname answers a request with no credentials with
// Cloudflare's own answer for a hostname that no Worker serves, not with Access and not with the
// Worker (card #94). Node's fetch accepts compression, so the edge sends its workers.dev not-found
// page rather than the plain text "error code: 1042" (observed on 2026-12-13); the verdict accepts
// either.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// Usage: node scripts/check-workers-dev-gone.js <workers.dev hostname> <Access team domain>
//
// The hostname MUST be exactly "mileage-dollar-tracker.<subdomain>.workers.dev", which
// .github/workflows/provision.yml reads from the Worker's own record in Cloudflare's API. Any other
// hostname is refused before a request. The team domain is used only to recognise Access's
// redirect.
//
// It MUST NOT send credentials of any kind: it reads no secret, and sends no cookie, token or
// service token header. It sends each request without following redirects, and prints only each
// path, its status and which check passed or failed, never a response body.
// scripts/workers-dev-gone-verdict.js holds the paths and the rules for each answer. provision.yml
// runs this after its Access writes, which leave no Access application on that hostname.
import { describeFetchError } from './export-check-verdict.js';
import { isWorkersDevHostOfWorker, runGoneChecks } from './workers-dev-gone-verdict.js';

const TIMEOUT_MS = 10_000;
// An Access change can take a minute or two to reach the edge. Each path has its own deadline.
const DEADLINE_MS = 180_000;
const RETRY_DELAY_MS = 5_000;
const TEAM_DOMAIN_PATTERN = /^[a-z0-9][a-z0-9-]*\.cloudflareaccess\.com$/;
// Cloudflare's workers.dev docs say some default library User-Agents get error 1010.
const USER_AGENT = 'mileage-dollar-tracker-workers-dev-gone-check/1';

const args = process.argv.slice(2);
const [host = '', teamDomain = ''] = args;
if (args.length !== 2 || !isWorkersDevHostOfWorker(host) || !TEAM_DOMAIN_PATTERN.test(teamDomain)) {
	console.error(
		'Usage: node scripts/check-workers-dev-gone.js <workers.dev hostname> <Access team domain>, where the hostname is mileage-dollar-tracker.<subdomain>.workers.dev'
	);
	process.exit(1);
}
const origin = `https://${host}`;

/**
 * Fetches one path with no credentials, without following redirects. Status 0 means the request
 * itself failed.
 *
 * @param {string} path
 * @returns {Promise<import('./workers-dev-gone-verdict.js').ProbeResult>}
 */
async function probe(path) {
	try {
		const response = await fetch(`${origin}${path}`, {
			redirect: 'manual',
			credentials: 'omit',
			signal: AbortSignal.timeout(TIMEOUT_MS),
			headers: { 'cache-control': 'no-cache', 'user-agent': USER_AGENT }
		});
		const body = await response.text();
		return {
			status: response.status,
			location: response.headers.get('location'),
			contentType: response.headers.get('content-type'),
			accessAud: response.headers.get('cf-access-aud'),
			body
		};
	} catch (error) {
		// Only a code or a name, never a message, which can echo a URL.
		return { status: 0, location: null, body: '', error: describeFetchError(error).error };
	}
}

console.log(
	`Checking that ${origin} answers a request with no credentials as Cloudflare's edge does for a hostname that no Worker serves.`
);
const passed = await runGoneChecks({
	probe,
	expected: { origin, teamDomain },
	deadlineMs: DEADLINE_MS,
	retryDelayMs: RETRY_DELAY_MS
});
if (passed) {
	console.log(
		`${host} is not served: with no Access in front, Cloudflare's edge answered as it does for a workers.dev hostname that no Worker serves.`
	);
}
process.exit(passed ? 0 : 1);
