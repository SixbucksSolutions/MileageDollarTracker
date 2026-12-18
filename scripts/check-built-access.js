// Drives the built SvelteKit server with crafted requests and checks the Access rule end to end.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// Usage: node scripts/check-built-access.js, after `npm run build`.
//
// src/lib/server/access.spec.ts tests the check with the route ids and URLs SvelteKit gave on
// 2026-12-11. This runs the same rule through the built server's own `respond`, so that a SvelteKit
// upgrade that changes when `event.route.id`, `event.isDataRequest` or the stripped `event.url` is
// set, or that stops a 308 from coming before the hook, fails CI. It runs after the build because
// it needs `.svelte-kit/output/server`, which Vitest runs before.
//
// - Every value here MUST be fictional: the team domain, the AUD tags, the Client ID and the email.
//   Tokens are signed with a key made for the run, whose public half answers the certs fetch.
// - Any other outgoing fetch MUST fail the run, and the database is a stub that holds no rows.
// - It prints each request's label and status, and the reason when one is wrong.
import { SignJWT, exportJWK, generateKeyPair } from 'jose';
import { API_VERSION, EXPORT_PATHS, statusPath } from '../src/lib/api.ts';

const TEAM = 'example-team.cloudflareaccess.com';
const AUD = '0123456789abcdef'.repeat(4);
const EXPORT_AUD = 'abcdef0123456789'.repeat(4);
const CLIENT_ID = '00000000000000000000000000000000.access';
const OTHER_CLIENT_ID = '11111111111111111111111111111111.access';
const EMAIL = 'traveller@example.test';
const ORIGIN = 'https://app.example.test';
const BASE = `/api/${API_VERSION}`;
const [EXPORT_JSON, FLIGHTS_CSV, ACTIVITY_CSV] = EXPORT_PATHS;
const STATUS = statusPath();

const { publicKey, privateKey } = await generateKeyPair('RS256');
const jwk = { ...(await exportJWK(publicKey)), kid: 'run-key', alg: 'RS256', use: 'sig' };

/** @type {string[]} */
const strayFetches = [];
/** @param {RequestInfo | URL} input */
globalThis.fetch = (input) => {
	const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
	if (url === `https://${TEAM}/cdn-cgi/access/certs`) {
		return Promise.resolve(Response.json({ keys: [jwk] }));
	}
	strayFetches.push(url);
	return Promise.resolve(new Response('Outgoing fetch blocked', { status: 599 }));
};

// A D1 stub with no rows and schema version 6, enough for the export, the flight list and the
// status read.
const statement = {
	bind() {
		return statement;
	},
	all: () => Promise.resolve({ results: [] }),
	first: () => Promise.resolve(null),
	run: () => Promise.resolve({ results: [] }),
	raw: () => Promise.resolve([])
};
const schemaStatement = {
	...statement,
	bind() {
		return schemaStatement;
	},
	first: () => Promise.resolve({ version: 6 })
};
const DB = {
	/** @param {string} sql */
	prepare: (sql) => (sql.includes('FROM schema_version') ? schemaStatement : statement),
	// Only the schema version's statement answers a row, wherever it stands in the batch: the JSON
	// export puts it first, and the flights' CSV has none (card #182).
	/** @param {unknown[]} statements */
	batch: (statements) =>
		Promise.resolve(
			statements.map((statement) => ({
				results: statement === schemaStatement ? [{ version: 6 }] : []
			}))
		)
};
// An R2 stub that holds no backup, enough for the status read, which only lists.
const BACKUPS = {
	list: () => Promise.resolve({ objects: [], truncated: false, delimitedPrefixes: [] })
};
const env = {
	DB,
	BACKUPS,
	ACCESS_TEAM_DOMAIN: TEAM,
	ACCESS_AUD: AUD,
	ACCESS_EXPORT_AUD: EXPORT_AUD,
	ACCESS_EXPORT_CLIENT_ID: CLIENT_ID
};
// adapter-cloudflare's `cloudflare:workers` module reads this; see test-support/platform.ts.
/** @type {Record<string, unknown>} */ (globalThis).__sveltekit_cloudflare_platform = { env };

// The build's own files, found at run time, so that the type check, which runs before the build,
// does not follow them.
/**
 * @typedef {{
 *   init(options: { env: Record<string, string> }): Promise<void>,
 *   respond(request: Request, options: object): Promise<Response>
 * }} BuiltServer
 */
const output = new URL('../.svelte-kit/output/server/', import.meta.url);
/** @type {unknown} */
const serverModule = await import(new URL('index.js', output).href);
/** @type {unknown} */
const manifestModule = await import(new URL('manifest.js', output).href);
const { Server } = /** @type {{ Server: new (manifest: unknown) => BuiltServer }} */ (serverModule);
const { manifest } = /** @type {{ manifest: unknown }} */ (manifestModule);
const server = new Server(manifest);
await server.init({ env: {} });

/**
 * @param {{ aud?: string | string[], sub?: string, commonName?: string, email?: string }} claims
 */
function sign({ aud = EXPORT_AUD, sub = '', commonName, email }) {
	/** @type {Record<string, unknown>} */
	const payload = { type: 'app', sub };
	if (commonName !== undefined) payload.common_name = commonName;
	if (email !== undefined) payload.email = email;
	return new SignJWT(payload)
		.setProtectedHeader({ alg: 'RS256', kid: 'run-key' })
		.setIssuer(`https://${TEAM}`)
		.setAudience(Array.isArray(aud) ? aud : [aud])
		.setIssuedAt()
		.setExpirationTime('10m')
		.sign(privateKey);
}

const person = { sub: 'fictional-subject-0001', email: EMAIL };
const tokens = {
	service: await sign({ commonName: CLIENT_ID }),
	otherService: await sign({ commonName: OTHER_CLIENT_ID }),
	mainService: await sign({ aud: AUD, commonName: CLIENT_ID }),
	bothService: await sign({ aud: [AUD, EXPORT_AUD], commonName: CLIENT_ID }),
	exportPerson: await sign({ ...person }),
	exportPersonWithId: await sign({ ...person, commonName: CLIENT_ID }),
	mainPerson: await sign({ ...person, aud: AUD })
};
const SECRETS = [...Object.values(tokens), CLIENT_ID, OTHER_CLIENT_ID, EMAIL];

/**
 * @typedef {'admitted' | 'refused' | 'redirected'} Outcome
 * @typedef {{
 *   label: string,
 *   url: string,
 *   who: keyof typeof tokens,
 *   expect: Outcome,
 *   method?: string,
 *   headers?: Record<string, string>,
 *   body?: string
 * }} Case
 */

/** Headers that get a write past SvelteKit's own CSRF check, so that the hook decides. */
const WRITE = { origin: ORIGIN, 'content-type': 'application/json' };

/** @type {Case[]} */
const CASES = [
	...EXPORT_PATHS.flatMap((path) =>
		['GET', 'HEAD'].map(
			/** @returns {Case} */
			(method) => ({ label: path, url: path, method, who: 'service', expect: 'admitted' })
		)
	),
	{ label: 'Lowercase get', url: EXPORT_JSON, method: 'get', who: 'service', expect: 'admitted' },
	{ label: 'A backslash', url: `/api\\${API_VERSION}\\export`, who: 'service', expect: 'admitted' },
	{ label: 'A tab', url: `${BASE}/ex\tport`, who: 'service', expect: 'admitted' },
	{
		label: 'Dot segments back to the export',
		url: `/api/x/export/%2E%2E/%2E%2E/${API_VERSION}/export`,
		who: 'service',
		expect: 'admitted'
	},
	{
		label: 'Both AUD tags, empty subject',
		url: EXPORT_JSON,
		who: 'bothService',
		expect: 'admitted'
	},
	{ label: "Terry's export token", url: FLIGHTS_CSV, who: 'exportPerson', expect: 'admitted' },
	{
		label: "Terry's export token with a common_name",
		url: ACTIVITY_CSV,
		who: 'exportPersonWithId',
		expect: 'admitted'
	},
	{
		label: "Terry's main token on the export",
		url: EXPORT_JSON,
		who: 'mainPerson',
		expect: 'admitted'
	},
	{
		label: "Terry's main token on the flights",
		url: `${BASE}/flights`,
		who: 'mainPerson',
		expect: 'admitted'
	},
	{
		label: "Terry's main token on the status read",
		url: STATUS,
		who: 'mainPerson',
		expect: 'admitted'
	},

	{ label: 'The flights', url: `${BASE}/flights`, who: 'service', expect: 'refused' },
	{ label: 'The status read', url: STATUS, who: 'service', expect: 'refused' },
	{
		label: "Terry's export token on the status read",
		url: STATUS,
		who: 'exportPerson',
		expect: 'refused'
	},
	{ label: 'A page', url: '/pace', who: 'service', expect: 'refused' },
	{ label: 'The years page', url: '/years', who: 'service', expect: 'refused' },
	{ label: "A year's page", url: '/years/2099', who: 'service', expect: 'refused' },
	{
		label: "Terry's main token on a year's page",
		url: '/years/2099',
		who: 'mainPerson',
		expect: 'admitted'
	},
	{ label: 'The export page', url: '/export', who: 'service', expect: 'refused' },
	{ label: 'The export page data', url: '/export/__data.json', who: 'service', expect: 'refused' },
	...['POST', 'PUT', 'DELETE'].map(
		/** @returns {Case} */
		(method) => ({
			label: `${method} of the export`,
			url: EXPORT_JSON,
			method,
			headers: WRITE,
			body: '{}',
			who: 'service',
			expect: 'refused'
		})
	),
	{
		label: 'OPTIONS of the export',
		url: EXPORT_JSON,
		method: 'OPTIONS',
		who: 'service',
		expect: 'refused'
	},
	{
		label: 'Dot segments to another date',
		url: '/api/x/export/%2e%2e/%2e%2e/2026-12-11/flights',
		who: 'service',
		expect: 'refused'
	},
	{
		label: 'Dot segments to the flights',
		url: `${EXPORT_JSON}/%2e%2e/flights`,
		who: 'service',
		expect: 'refused'
	},
	{
		label: 'A longer path ending in /export',
		url: `${BASE}/flights/export`,
		who: 'service',
		expect: 'refused'
	},
	{ label: 'A near miss', url: '/api/x/exports', who: 'service', expect: 'refused' },
	{ label: 'Another case', url: `${BASE}/Export`, who: 'service', expect: 'refused' },
	{ label: 'Capitals', url: EXPORT_JSON.toUpperCase(), who: 'service', expect: 'refused' },
	{
		label: "A retired date's export",
		url: '/api/2026-12-11/export',
		who: 'service',
		expect: 'refused'
	},
	...['/api/2026-12-19/export', '/api/2026-12-19/export/flights.csv'].map(
		/** @returns {Case} */
		(url) => ({
			label: `The export of 2026-12-19, retired by ${API_VERSION}`,
			url,
			who: 'service',
			expect: 'refused'
		})
	),
	{ label: 'A query string', url: `${EXPORT_JSON}?x=1`, who: 'service', expect: 'refused' },
	{ label: 'An empty query string', url: `${EXPORT_JSON}?`, who: 'service', expect: 'refused' },
	{ label: 'An escaped letter', url: `${BASE}/%65xport`, who: 'service', expect: 'refused' },
	{ label: 'A doubled slash', url: `${BASE}//export`, who: 'service', expect: 'refused' },
	{ label: 'An escaped slash', url: `${BASE}%2Fexport`, who: 'service', expect: 'refused' },
	{ label: 'A semicolon', url: `${EXPORT_JSON};x`, who: 'service', expect: 'refused' },
	{ label: 'A data request', url: `${EXPORT_JSON}/__data.json`, who: 'service', expect: 'refused' },
	{
		label: 'An .html__data.json data request',
		url: `${FLIGHTS_CSV}.html__data.json`,
		who: 'service',
		expect: 'refused'
	},
	{
		label: 'A remote function request',
		url: '/_app/remote/abc/def',
		headers: { 'x-sveltekit-pathname': EXPORT_JSON },
		who: 'service',
		expect: 'refused'
	},
	{ label: 'Another Client ID', url: EXPORT_JSON, who: 'otherService', expect: 'refused' },
	{
		label: 'The main AUD tag, empty subject',
		url: EXPORT_JSON,
		who: 'mainService',
		expect: 'refused'
	},
	{
		label: 'Both AUD tags, empty subject, on the flights',
		url: `${BASE}/flights`,
		who: 'bothService',
		expect: 'refused'
	},
	{
		label: "Terry's export token on the flights",
		url: `${BASE}/flights`,
		who: 'exportPerson',
		expect: 'refused'
	},
	{ label: "Terry's export token on a page", url: '/pace', who: 'exportPerson', expect: 'refused' },

	{ label: 'A trailing slash', url: `${EXPORT_JSON}/`, who: 'service', expect: 'redirected' }
];

/**
 * Sends one case through the server and returns what was wrong with the answer, or null.
 *
 * @param {Case} c
 */
async function run(c) {
	/** @type {string[]} */
	const logged = [];
	const { info, warn } = console;
	console.info = (...args) => logged.push(`info ${args.join(' ')}`);
	console.warn = (...args) => logged.push(`warn ${args.join(' ')}`);
	let response;
	try {
		const request = new Request(new URL(c.url, ORIGIN), {
			method: c.method ?? 'GET',
			headers: { 'cf-access-jwt-assertion': tokens[c.who], ...c.headers },
			body: c.body
		});
		response = await server.respond(request, {
			getClientAddress: () => '192.0.2.1',
			platform: { env }
		});
	} finally {
		console.info = info;
		console.warn = warn;
	}
	const body = await response.text();
	const log = logged.join(' | ');
	for (const secret of SECRETS) {
		if (body.includes(secret) || log.includes(secret)) return 'a token, Client ID or email leaked';
	}
	if (c.expect === 'admitted') {
		if (response.status !== 200) return `status ${response.status}, expected 200 (${log})`;
		if (log.includes('Access: refused')) return `the hook refused it (${log})`;
		const service = c.who.endsWith('Service') || c.who === 'service';
		if (service && !log.includes("Access: admitted the export's service token")) {
			return 'no admission line in the log';
		}
		return null;
	}
	if (c.expect === 'refused') {
		if (response.status !== 403 || body !== 'Forbidden')
			return `status ${response.status}, expected the hook's 403`;
		if (!log.includes('Access: refused')) return `no refusal line in the log (${log})`;
		return null;
	}
	if (response.status !== 308) return `status ${response.status}, expected SvelteKit's 308`;
	if (log.includes('Access: admitted')) return 'the hook admitted it';
	return null;
}

let failed = 0;
for (const c of CASES) {
	const problem = await run(c);
	const line = `${c.expect.padEnd(10)} ${(c.method ?? 'GET').padEnd(7)} ${c.who.padEnd(18)} ${c.label}`;
	if (problem === null) {
		console.log(`Passed: ${line}`);
	} else {
		failed += 1;
		console.error(`::error::Failed: ${line}: ${problem}.`);
	}
}
if (strayFetches.length > 0) {
	failed += 1;
	console.error(
		`::error::The server fetched something other than the certs: ${strayFetches.join(', ')}.`
	);
}
console.log(`Checked ${CASES.length} requests against the built server; ${failed} failed.`);
process.exit(failed === 0 ? 0 : 1);
