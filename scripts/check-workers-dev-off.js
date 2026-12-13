// Checks that a request to the Worker's former workers.dev hostname no longer reaches the Worker.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// Usage: node scripts/check-workers-dev-off.js <workers.dev hostname>
//
// The hostname MUST be exactly "mileage-dollar-tracker.<subdomain>.workers.dev", the hostname that
// .github/workflows/deploy.yml reads from the Worker's own record in Cloudflare's API, which names
// it whether or not the route is on. Any other hostname is refused before a request. Only this
// account can serve a workers.dev hostname on its own subdomain, so the service token goes only
// to Cloudflare's edge or to this project's own Worker.
//
// It reads ACCESS_EXPORT_CLIENT_ID and ACCESS_EXPORT_CLIENT_SECRET from the environment, and the
// team domain and both AUD tags from cloudflare.config.ts. scripts/workers-dev-off-verdict.js holds
// the checks, the paths and the rules for each answer, and says why only Cloudflare's error 1042,
// sent with the service token on a path Access lets it through to, shows the Worker is not reached.
// deploy.yml runs this after a deploy.
//
// It MUST NOT print the Client ID, the Client Secret, a request header or a response body. It
// prints only each path, its status and which check passed or failed.
import { credentialsProblem, describeFetchError } from './export-check-verdict.js';
import { isWorkersDevHostOfWorker, runOffChecks } from './workers-dev-off-verdict.js';

const TIMEOUT_MS = 10_000;
// The route's change can take a minute or two to reach the edge. Each path has its own deadline.
const DEADLINE_MS = 180_000;
const RETRY_DELAY_MS = 5_000;
const AUD_PATTERN = /^[0-9a-f]{64}$/;
// Cloudflare's workers.dev docs say some default library User-Agents get error 1010.
const USER_AGENT = 'mileage-dollar-tracker-workers-dev-off-check/1';

const args = process.argv.slice(2);
const host = args[0] ?? '';
if (args.length !== 1 || !isWorkersDevHostOfWorker(host)) {
	console.error(
		'Usage: node scripts/check-workers-dev-off.js <workers.dev hostname>, where the hostname is mileage-dollar-tracker.<subdomain>.workers.dev'
	);
	process.exit(1);
}
const clientId = process.env.ACCESS_EXPORT_CLIENT_ID ?? '';
const clientSecret = process.env.ACCESS_EXPORT_CLIENT_SECRET ?? '';
// Checked before any request, because fetch names a header value it refuses in its error.
const problem = credentialsProblem(clientId, clientSecret);
if (problem !== null) {
	console.error(problem);
	process.exit(1);
}

const { default: config } = await import('../cloudflare.config.ts');
const { env } = config.worker;
/** @type {string} */
const teamDomain = env.ACCESS_TEAM_DOMAIN.value;
/** @type {string} */
const mainAud = env.ACCESS_AUD.value;
/** @type {string} */
const exportAud = env.ACCESS_EXPORT_AUD.value;
if (teamDomain === '' || !AUD_PATTERN.test(mainAud) || !AUD_PATTERN.test(exportAud)) {
	console.error(
		'cloudflare.config.ts has no usable ACCESS_TEAM_DOMAIN, ACCESS_AUD or ACCESS_EXPORT_AUD.'
	);
	process.exit(1);
}
const origin = `https://${host}`;

/**
 * Fetches one path, with the service token or with no credentials, without following redirects.
 * Status 0 means the request itself failed.
 *
 * @param {string} path
 * @param {import('./workers-dev-off-verdict.js').Credentials} credentials
 * @returns {Promise<import('./workers-dev-off-verdict.js').ProbeResult>}
 */
async function probe(path, credentials) {
	/** @type {Record<string, string>} */
	const headers = { 'cache-control': 'no-cache', 'user-agent': USER_AGENT };
	if (credentials === 'service token') {
		headers['cf-access-client-id'] = clientId;
		headers['cf-access-client-secret'] = clientSecret;
	}
	try {
		const response = await fetch(`${origin}${path}`, {
			redirect: 'manual',
			signal: AbortSignal.timeout(TIMEOUT_MS),
			headers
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
		// Only a code or a name, never a message, which can echo a URL or a header value.
		return { status: 0, location: null, body: '', error: describeFetchError(error).error };
	}
}

console.log(`Checking that a request to ${origin} no longer reaches the Worker.`);
const passed = await runOffChecks({
	probe,
	expected: { origin, teamDomain, mainAud, exportAud },
	deadlineMs: DEADLINE_MS,
	retryDelayMs: RETRY_DELAY_MS
});
if (passed) {
	console.log(
		`${host} no longer reaches the Worker: Cloudflare's edge answered the service token's request, on a path Access does not keep the token out of, with error 1042, which it sends for a workers.dev hostname that no Worker serves.`
	);
}
process.exit(passed ? 0 : 1);
