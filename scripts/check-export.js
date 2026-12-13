// Checks that the deployed app serves the JSON export to the export's Access service token, and
// nothing else to it.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// Usage: node scripts/check-export.js <hostname>
//
// The hostname MUST be one the app is served on: the custom domain in custom-domain.json, or the
// Worker's own workers.dev hostname (scripts/app-hosts.js). Any other hostname is refused before a
// request, so that the service token is never sent anywhere else.
// .github/workflows/export-check.yml runs it against the custom domain.
//
// It reads ACCESS_EXPORT_CLIENT_ID and ACCESS_EXPORT_CLIENT_SECRET from the environment and sends
// them as Access's service token headers, without following redirects. The team domain and both AUD
// tags come from cloudflare.config.ts, and the paths from the served API
// version in src/lib/api.ts. scripts/export-check-verdict.js holds the checks and the rules for each
// answer. .github/workflows/export-check.yml runs this by dispatch from main.
//
// - It MUST NOT print the Client ID, the Client Secret, a request header or a response body. It
//   prints only each path, its status, which check passed or failed and, for the export, the number
//   of flights and of activity rows and the size in bytes.
// - A response body MUST stay in memory: it is never written to a file, uploaded or cached.
import { API_VERSION } from '../src/lib/api.ts';
import { WORKERS_DEV_PATTERN, isAppHost } from './app-hosts.js';
import { credentialsProblem, describeFetchError, runExportChecks } from './export-check-verdict.js';

const TIMEOUT_MS = 30_000;
// The app is already deployed, so only a passing edge or Worker error is retried, briefly.
const DEADLINE_MS = 60_000;
const RETRY_DELAY_MS = 5_000;
const AUD_PATTERN = /^[0-9a-f]{64}$/;
// Cloudflare's workers.dev docs say some default library User-Agents get error 1010.
const USER_AGENT = 'mileage-dollar-tracker-export-check/1';

const USAGE =
	"Usage: node scripts/check-export.js <hostname>, where the hostname is the custom domain or the Worker's workers.dev hostname";
const host = process.argv[2] ?? '';
if (!isAppHost(host)) {
	console.error(USAGE);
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
const { name: workerName, env } = config.worker;
/** @type {string} */
const teamDomain = env.ACCESS_TEAM_DOMAIN.value;
/** @type {string} */
const mainAud = env.ACCESS_AUD.value;
/** @type {string} */
const exportAud = env.ACCESS_EXPORT_AUD.value;
if (WORKERS_DEV_PATTERN.test(host) && !host.startsWith(`${workerName}.`)) {
	console.error(USAGE);
	process.exit(1);
}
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
 * @param {import('./export-check-verdict.js').Credentials} credentials
 * @returns {Promise<import('./export-check-verdict.js').ProbeResult>}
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
		const buffer = await response.arrayBuffer();
		return {
			status: response.status,
			location: response.headers.get('location'),
			contentType: response.headers.get('content-type'),
			cacheControl: response.headers.get('cache-control'),
			accessAud: response.headers.get('cf-access-aud'),
			body: new TextDecoder().decode(buffer),
			bytes: buffer.byteLength
		};
	} catch (error) {
		// Only the error's code or name: its message can hold a header's value.
		return { status: 0, location: null, body: '', ...describeFetchError(error) };
	}
}

console.log(`Checking the export at ${origin}.`);
const passed = await runExportChecks({
	probe,
	expected: { origin, teamDomain, mainAud, exportAud, apiVersion: API_VERSION },
	deadlineMs: DEADLINE_MS,
	retryDelayMs: RETRY_DELAY_MS
});
process.exit(passed ? 0 : 1);
