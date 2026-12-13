// Checks that one of the deployed Worker's hostnames answers through Cloudflare Access.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// Usage: node scripts/check-deploy-access.js <hostname> <workers.dev subdomain>
//
// The hostname MUST be the custom domain in custom-domain.json, or exactly this Worker's
// workers.dev hostname, "mileage-dollar-tracker.<subdomain>.workers.dev", on the account whose
// workers.dev subdomain is given (scripts/app-hosts.js). Any other hostname is refused before a
// request.
//
// It sends requests with no Access cookie or token to "/", to one other path and to the JSON
// export of the served API date, without following redirects. The export answers to its own Access
// application (card #76), so the export path checks that application too (card #79). Each MUST be answered by a redirect to the Access team domain in
// cloudflare.config.ts. Any 2xx answer, a body that carries the app's page, or a refusal other
// than the Worker's own fails the check at once: an edge block, such as Browser Integrity Check's
// error 1010, proves nothing about what a browser gets. The Worker's own 403 means the request
// reached the Worker, so Access does not cover the hostname; it is retried until the deadline in
// case Access lags a new route, and then fails. A 404, a listed 5xx or no answer is retried the
// same way, because a new Worker's route can take a minute to go live; any other answer fails at
// once. .github/workflows/deploy.yml runs this after a deploy, once for each hostname, and
// scripts/deploy-access-verdict.js holds the rules for each answer.
import { exportPath } from '../src/lib/api.ts';
import { WORKER_NAME, isAppHost } from './app-hosts.js';
import { PAGE_MARKS, judge } from './deploy-access-verdict.js';

const PATHS = ['/', '/deploy-check-path', exportPath()];
const TIMEOUT_MS = 10_000;
// A new custom domain's certificate can take a few minutes to be issued, so the deadline, shared
// by all three paths, allows for it.
const DEADLINE_MS = 300_000;
const RETRY_DELAY_MS = 5_000;
// Cloudflare's workers.dev docs say some default library User-Agents get error 1010.
const USER_AGENT = 'mileage-dollar-tracker-deploy-check/1';

const USAGE =
	"Usage: node scripts/check-deploy-access.js <hostname> <workers.dev subdomain>, where the hostname is the custom domain or this Worker's workers.dev hostname on that subdomain";
const host = process.argv[2] ?? '';
const subdomain = process.argv[3] ?? '';
if (!isAppHost(host, subdomain)) {
	console.error(USAGE);
	process.exit(1);
}

const { default: config } = await import('../cloudflare.config.ts');
/** @type {string} */
const workerName = config.worker.name;
/** @type {string} */
const teamDomain = config.worker.env.ACCESS_TEAM_DOMAIN.value;
if (workerName !== WORKER_NAME || teamDomain === '') {
	console.error(
		'cloudflare.config.ts has no ACCESS_TEAM_DOMAIN, or a Worker name other than the one in scripts/app-hosts.js.'
	);
	process.exit(1);
}
const origin = `https://${host}`;

/**
 * Fetches one URL without following redirects. Status 0 means the request itself failed.
 *
 * @param {string} url
 */
async function probe(url) {
	try {
		const response = await fetch(url, {
			redirect: 'manual',
			signal: AbortSignal.timeout(TIMEOUT_MS),
			headers: { 'cache-control': 'no-cache', 'user-agent': USER_AGENT }
		});
		const body = await response.text();
		return {
			status: response.status,
			location: response.headers.get('location'),
			contentType: response.headers.get('content-type'),
			cacheControl: response.headers.get('cache-control'),
			server: response.headers.get('server'),
			cfMitigated: response.headers.get('cf-mitigated'),
			cfRay: response.headers.get('cf-ray'),
			body
		};
	} catch (error) {
		const cause = error instanceof Error && error.cause !== undefined ? error.cause : error;
		return { status: 0, location: null, body: '', error: String(cause) };
	}
}

const started = Date.now();
let failed = false;
for (const path of PATHS) {
	const url = `${origin}${path}`;
	for (;;) {
		const result = await probe(url);
		const { verdict, reason } = judge(result, { origin, teamDomain });
		if (verdict === 'pass') {
			console.log(`${url} answered a request with no Access login with ${reason}.`);
			break;
		}
		if (verdict === 'fail' || Date.now() - started > DEADLINE_MS) {
			console.error(`::error::${url} did not answer through Access: ${reason}.`);
			console.error(`Server: ${result.server ?? 'none'}`);
			console.error(`Cf-Mitigated: ${result.cfMitigated ?? 'none'}`);
			console.error(`Cf-Ray: ${result.cfRay ?? 'none'}`);
			// The run's log is public, so a body that might be the app's page MUST NOT be printed.
			const mayBePage =
				(result.status >= 200 && result.status < 300) ||
				PAGE_MARKS.some((mark) => result.body.includes(mark));
			if (!mayBePage) {
				console.error(`Body, first 200 characters: ${JSON.stringify(result.body.slice(0, 200))}`);
			}
			failed = true;
			break;
		}
		console.log(`${url}: ${reason}; trying again.`);
		await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
	}
}
process.exit(failed ? 1 : 0);
