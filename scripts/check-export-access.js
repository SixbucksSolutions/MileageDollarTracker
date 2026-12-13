// Checks that Cloudflare Access lets the export's service token through on the export's paths
// only.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// Usage: node scripts/check-export-access.js <hostname> <workers.dev subdomain> <Access team domain>
//          <main AUD tag> <export AUD tag>
//
// The hostname MUST be the custom domain in custom-domain.json, or exactly this Worker's
// workers.dev hostname, "mileage-dollar-tracker.<subdomain>.workers.dev", on the account whose
// workers.dev subdomain is given (scripts/app-hosts.js). Any other hostname is refused before a
// request, so that the service token is never sent anywhere else.
//
// It reads ACCESS_EXPORT_CLIENT_ID and ACCESS_EXPORT_CLIENT_SECRET from the environment and sends
// them as Access's service token headers, without following redirects. A request to an export path
// MUST get past Access, and a request to /pace or to a non-export API path MUST be refused by the
// main Access application. scripts/export-access-verdict.js holds the rules for each answer and the
// paths. Neither AUD tag is a secret.
// .github/workflows/provision.yml runs this once for each hostname it checks, after it provisions
// the export's Access application.
//
// It MUST NOT print the Client ID, the Client Secret, a request header or a response body. It
// prints only each path, its status and which check passed or failed.
import { isAppHost } from './app-hosts.js';
import { credentialsProblem, describeFetchError } from './export-check-verdict.js';
import { runChecks } from './export-access-verdict.js';

const TIMEOUT_MS = 10_000;
// A new Access application can take a minute or two to reach the edge. Each path has its own
// deadline, so the check takes at most four times this, plus the requests themselves.
const DEADLINE_MS = 180_000;
const RETRY_DELAY_MS = 5_000;
const TEAM_DOMAIN_PATTERN = /^[a-z0-9][a-z0-9-]*\.cloudflareaccess\.com$/;
const AUD_PATTERN = /^[0-9a-f]{64}$/;
// Cloudflare's workers.dev docs say some default library User-Agents get error 1010.
const USER_AGENT = 'mileage-dollar-tracker-export-access-check/1';

const [host, subdomain, teamDomain, mainAud, exportAud] = process.argv.slice(2);
if (
	!host ||
	!subdomain ||
	!isAppHost(host, subdomain) ||
	!teamDomain ||
	!TEAM_DOMAIN_PATTERN.test(teamDomain) ||
	!mainAud ||
	!AUD_PATTERN.test(mainAud) ||
	!exportAud ||
	!AUD_PATTERN.test(exportAud) ||
	mainAud === exportAud
) {
	console.error(
		"Usage: node scripts/check-export-access.js <hostname> <workers.dev subdomain> <Access team domain> <main AUD tag> <export AUD tag>, where the hostname is the custom domain or this Worker's workers.dev hostname on that subdomain"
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
const origin = `https://${host}`;

/**
 * Fetches one path with the service token, without following redirects. Status 0 means the
 * request itself failed.
 *
 * @param {string} path
 * @returns {Promise<import('./export-access-verdict.js').ProbeResult>}
 */
async function probe(path) {
	try {
		const response = await fetch(`${origin}${path}`, {
			redirect: 'manual',
			signal: AbortSignal.timeout(TIMEOUT_MS),
			headers: {
				'cache-control': 'no-cache',
				'user-agent': USER_AGENT,
				'cf-access-client-id': clientId,
				'cf-access-client-secret': clientSecret
			}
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

console.log(`Checking ${origin} with the export's service token.`);
const passed = await runChecks({
	probe,
	expected: { origin, teamDomain, mainAud, exportAud },
	deadlineMs: DEADLINE_MS,
	retryDelayMs: RETRY_DELAY_MS
});
process.exit(passed ? 0 : 1);
