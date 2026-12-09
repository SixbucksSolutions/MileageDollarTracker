// Checks that the deployed Worker's workers.dev URL answers through Cloudflare Access.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// Usage: node scripts/check-deploy-access.js <workers.dev subdomain>
//
// It sends requests with no Access cookie or token to "/" and to one other path, without
// following redirects. Each MUST be answered by a redirect to the Access team domain in
// cloudflare.config.ts, or refused with 401 or 403; a refusal passes with a warning, because it
// means the Worker refused the request rather than Access. Any 2xx answer, or a body that carries
// the app's page, fails the check, because that means the app is served without sign-in. A 404,
// a 5xx or no answer is retried until the deadline, because a new Worker's route can take a
// minute to go live; any other answer fails at once. .github/workflows/deploy.yml runs this after
// a deploy. scripts/deploy-access-verdict.js holds the rules for each answer.
import { judge } from './deploy-access-verdict.js';

const PATHS = ['/', '/deploy-check-path'];
const TIMEOUT_MS = 10_000;
const DEADLINE_MS = 180_000;
const RETRY_DELAY_MS = 5_000;
const SUBDOMAIN_PATTERN = /^[a-z0-9][a-z0-9-]*$/;

const subdomain = process.argv[2];
if (!subdomain || !SUBDOMAIN_PATTERN.test(subdomain)) {
	console.error('Usage: node scripts/check-deploy-access.js <workers.dev subdomain>');
	process.exit(1);
}

const { default: config } = await import('../cloudflare.config.ts');
/** @type {string} */
const workerName = config.worker.name;
/** @type {string} */
const teamDomain = config.worker.env.ACCESS_TEAM_DOMAIN.value;
if (workerName === '' || teamDomain === '') {
	console.error('cloudflare.config.ts has no Worker name or no ACCESS_TEAM_DOMAIN.');
	process.exit(1);
}
const origin = `https://${workerName}.${subdomain}.workers.dev`;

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
			headers: { 'cache-control': 'no-cache' }
		});
		const body = await response.text();
		return { status: response.status, location: response.headers.get('location'), body };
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
		const { verdict, reason } = judge(await probe(url), { origin, teamDomain });
		if (verdict === 'pass') {
			console.log(`${url} answered a request with no Access login with ${reason}.`);
			break;
		}
		if (verdict === 'warn') {
			console.log(`::warning::${url} answered a request with no Access login with ${reason}.`);
			break;
		}
		if (verdict === 'fail' || Date.now() - started > DEADLINE_MS) {
			console.error(`::error::${url} did not answer through Access: ${reason}.`);
			failed = true;
			break;
		}
		console.log(`${url}: ${reason}; trying again.`);
		await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
	}
}
process.exit(failed ? 1 : 0);
