import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
	SignJWT,
	createLocalJWKSet,
	exportJWK,
	generateKeyPair,
	type CryptoKey,
	type JWTVerifyGetKey
} from 'jose';
import { API_VERSION, EXPORT_PATHS, flightsPath, statusPath } from '#lib/api.ts';
import {
	ACCESS_TOKEN_HEADER,
	CLOCK_TOLERANCE_SECONDS,
	createAccessHandle,
	isExportResource,
	readAccessConfig,
	verifyAccess,
	type AccessConfig,
	type AccessEnv,
	type ExportResourceEvent,
	type KeySetFor
} from './access.ts';

// Every value here is fictional: the team domain, the AUD tags, the Client IDs and the email
// address.
const TEAM_DOMAIN = 'example-team.cloudflareaccess.com';
const AUD = '0123456789abcdef'.repeat(4);
const EXPORT_AUD = 'abcdef0123456789'.repeat(4);
const OTHER_AUD = 'fedcba9876543210'.repeat(4);
const EMAIL = 'traveller@example.test';
const SUBJECT = 'fictional-subject-0001';
const CLIENT_ID = '00000000000000000000000000000000.access';
const OTHER_CLIENT_ID = '11111111111111111111111111111111.access';
const KEY_ID = 'test-key-1';
const PSS_KEY_ID = 'test-key-pss';

const CONFIG: AccessConfig = {
	teamDomain: TEAM_DOMAIN,
	aud: AUD,
	exportAud: EXPORT_AUD,
	exportClientId: CLIENT_ID
};
const ENV: AccessEnv = {
	ACCESS_TEAM_DOMAIN: TEAM_DOMAIN,
	ACCESS_AUD: AUD,
	ACCESS_EXPORT_AUD: EXPORT_AUD,
	ACCESS_EXPORT_CLIENT_ID: CLIENT_ID
};
const [EXPORT_JSON] = EXPORT_PATHS;

let signingKey: CryptoKey;
let otherKey: CryptoKey;
let pssKey: CryptoKey;
let keySet: JWTVerifyGetKey;

/** Returns the local key set for the configured team, and fails the test for any other. */
const keySetFor: KeySetFor = (teamDomain) => {
	expect(teamDomain).toBe(TEAM_DOMAIN);
	return keySet;
};

beforeAll(async () => {
	const pair = await generateKeyPair('RS256');
	signingKey = pair.privateKey;
	otherKey = (await generateKeyPair('RS256')).privateKey;
	const jwk = { ...(await exportJWK(pair.publicKey)), kid: KEY_ID, alg: 'RS256' };
	// A PS256 key in the same set, so a PS256 token is refused for its algorithm alone.
	const pssPair = await generateKeyPair('PS256');
	pssKey = pssPair.privateKey;
	const pssJwk = { ...(await exportJWK(pssPair.publicKey)), kid: PSS_KEY_ID, alg: 'PS256' };
	keySet = createLocalJWKSet({ keys: [jwk, pssJwk] });
});

afterEach(() => {
	vi.restoreAllMocks();
});

interface TokenOptions {
	key?: CryptoKey;
	alg?: string;
	kid?: string;
	issuer?: string;
	audience?: string | string[];
	expiresAt?: number | null;
	issuedAt?: number;
	notBefore?: number;
	/** The `sub` claim, or null to leave it out. */
	subject?: unknown;
	/** The `email` claim, or null to leave it out. */
	email?: string | null;
	/** The `common_name` claim, which a service token carries; left out when undefined. */
	commonName?: unknown;
}

/** Signs a token shaped like the one Access sends, with the given fields changed. */
async function makeToken(options: TokenOptions = {}): Promise<string> {
	const now = Math.floor(Date.now() / 1000);
	const subject = options.subject === undefined ? SUBJECT : options.subject;
	const email = options.email === undefined ? EMAIL : options.email;
	const claims: Record<string, unknown> = { type: 'app' };
	if (email !== null) claims.email = email;
	if (subject !== null) claims.sub = subject;
	if (options.commonName !== undefined) claims.common_name = options.commonName;
	const audience = options.audience ?? AUD;
	const jwt = new SignJWT(claims)
		.setProtectedHeader({ alg: options.alg ?? 'RS256', kid: options.kid ?? KEY_ID })
		.setIssuer(options.issuer ?? `https://${TEAM_DOMAIN}`)
		.setAudience(Array.isArray(audience) ? audience : [audience])
		.setIssuedAt(options.issuedAt ?? now);
	const expiresAt = options.expiresAt === undefined ? now + 3600 : options.expiresAt;
	if (expiresAt !== null) jwt.setExpirationTime(expiresAt);
	if (options.notBefore !== undefined) jwt.setNotBefore(options.notBefore);
	return jwt.sign(options.key ?? signingKey);
}

/**
 * Signs a token shaped like the one Access sends for a service token, as Cloudflare's application
 * token documentation shows it: no email, an empty `sub` and the Client ID in `common_name`.
 */
function makeServiceToken(options: TokenOptions = {}): Promise<string> {
	return makeToken({
		audience: EXPORT_AUD,
		subject: '',
		email: null,
		commonName: CLIENT_ID,
		...options
	});
}

function requestWith(token?: string, headerName: string = ACCESS_TOKEN_HEADER): Request {
	const headers = new Headers();
	if (token !== undefined) headers.set(headerName, token);
	return new Request('https://app.example.test/', { headers });
}

describe('readAccessConfig', () => {
	it('accepts a team domain, two 64-digit hexadecimal AUD tags and a Client ID', () => {
		expect(readAccessConfig(ENV)).toEqual(CONFIG);
	});

	it.each([
		['missing', undefined],
		['empty', ''],
		['short', EXPORT_AUD.slice(1)],
		['uppercase', EXPORT_AUD.toUpperCase()],
		['followed by a newline', `${EXPORT_AUD}\n`],
		['the main AUD tag', AUD],
		['not a string', 42]
	])('turns the export AUD tag off, and keeps the rest, when it is %s', (_, value) => {
		expect(readAccessConfig({ ...ENV, ACCESS_EXPORT_AUD: value })).toEqual({
			...CONFIG,
			exportAud: null
		});
	});

	it.each([
		['missing', undefined],
		['empty', ''],
		['followed by a newline', `${CLIENT_ID}\n`],
		['surrounded by spaces', ` ${CLIENT_ID} `],
		['two Client IDs', `${CLIENT_ID},${OTHER_CLIENT_ID}`],
		['too long', 'a'.repeat(257)],
		['not a string', ['x']]
	])('turns the Client ID off, and keeps the rest, when it is %s', (_, value) => {
		expect(readAccessConfig({ ...ENV, ACCESS_EXPORT_CLIENT_ID: value })).toEqual({
			...CONFIG,
			exportClientId: null
		});
	});

	it.each([
		['no env at all', undefined],
		['a missing team domain', { ACCESS_AUD: AUD }],
		['an empty team domain', { ACCESS_TEAM_DOMAIN: '', ACCESS_AUD: AUD }],
		['a missing AUD', { ACCESS_TEAM_DOMAIN: TEAM_DOMAIN }],
		['an empty AUD', { ACCESS_TEAM_DOMAIN: TEAM_DOMAIN, ACCESS_AUD: '' }],
		['a team domain outside cloudflareaccess.com', { ...ENV, ACCESS_TEAM_DOMAIN: 'example.test' }],
		['a team domain with a scheme', { ...ENV, ACCESS_TEAM_DOMAIN: `https://${TEAM_DOMAIN}` }],
		['a team domain with a path', { ...ENV, ACCESS_TEAM_DOMAIN: `${TEAM_DOMAIN}/x` }],
		[
			'a team domain that only starts like one',
			{ ...ENV, ACCESS_TEAM_DOMAIN: `${TEAM_DOMAIN}.example.test` }
		],
		['a team domain with two labels', { ...ENV, ACCESS_TEAM_DOMAIN: `a.${TEAM_DOMAIN}` }],
		['the bare cloudflareaccess.com', { ...ENV, ACCESS_TEAM_DOMAIN: 'cloudflareaccess.com' }],
		['a team domain with spaces', { ...ENV, ACCESS_TEAM_DOMAIN: ` ${TEAM_DOMAIN} ` }],
		['a team domain that is not a string', { ...ENV, ACCESS_TEAM_DOMAIN: 42 }],
		['a short AUD', { ...ENV, ACCESS_AUD: AUD.slice(1) }],
		['an AUD that is not hexadecimal', { ...ENV, ACCESS_AUD: 'z'.repeat(64) }],
		['an AUD that is not a string', { ...ENV, ACCESS_AUD: ['x'] }],
		['an AUD with a trailing newline', { ...ENV, ACCESS_AUD: `${AUD}\n` }],
		['an AUD with spaces around it', { ...ENV, ACCESS_AUD: ` ${AUD} ` }],
		['an uppercase AUD', { ...ENV, ACCESS_AUD: AUD.toUpperCase() }]
	])('refuses %s', (_, env) => {
		expect(readAccessConfig(env as AccessEnv | undefined)).toBeNull();
	});
});

describe('verifyAccess', () => {
	it('accepts a valid token and returns who it names', async () => {
		const result = await verifyAccess(requestWith(await makeToken()), CONFIG, keySetFor);
		expect(result).toEqual({ ok: true, identity: { subject: SUBJECT, email: EMAIL } });
	});

	it('finds the token whatever the case of the header name', async () => {
		const request = requestWith(await makeToken(), 'Cf-Access-Jwt-Assertion');
		const result = await verifyAccess(request, CONFIG, keySetFor);
		expect(result).toEqual({ ok: true, identity: { subject: SUBJECT, email: EMAIL } });
	});

	it.each([
		['no subject', null],
		['an empty subject, as an Access service token has', ''],
		['a subject that is not a string', 42]
	])('refuses a verified token with %s', async (_, subject) => {
		const token = await makeToken({ subject });
		const result = await verifyAccess(requestWith(token), CONFIG, keySetFor);
		expect(result).toEqual({ ok: false, reason: 'invalid-token', detail: 'no subject' });
	});

	it('refuses a token that is not valid until beyond the clock tolerance', async () => {
		const now = Math.floor(Date.now() / 1000);
		const token = await makeToken({ notBefore: now + CLOCK_TOLERANCE_SECONDS + 60 });
		const result = await verifyAccess(requestWith(token), CONFIG, keySetFor);
		expect(result).toMatchObject({ ok: false, reason: 'invalid-token', detail: /nbf/ });
	});

	it('refuses a request without a token', async () => {
		const result = await verifyAccess(requestWith(), CONFIG, keySetFor);
		expect(result).toEqual({ ok: false, reason: 'missing-token' });
	});

	it('refuses an empty token', async () => {
		const result = await verifyAccess(requestWith(''), CONFIG, keySetFor);
		expect(result).toEqual({ ok: false, reason: 'missing-token' });
	});

	it('refuses a token that is not a JWT', async () => {
		const result = await verifyAccess(requestWith('not-a-jwt'), CONFIG, keySetFor);
		expect(result).toMatchObject({ ok: false, reason: 'invalid-token' });
	});

	it('refuses a token signed by another key', async () => {
		const token = await makeToken({ key: otherKey });
		const result = await verifyAccess(requestWith(token), CONFIG, keySetFor);
		expect(result).toMatchObject({ ok: false, reason: 'invalid-token' });
	});

	it('refuses a token for another audience', async () => {
		const token = await makeToken({ audience: OTHER_AUD });
		const result = await verifyAccess(requestWith(token), CONFIG, keySetFor);
		expect(result).toMatchObject({ ok: false, reason: 'invalid-token', detail: /aud/ });
	});

	it('refuses a token from another issuer', async () => {
		const token = await makeToken({ issuer: 'https://other-team.cloudflareaccess.com' });
		const result = await verifyAccess(requestWith(token), CONFIG, keySetFor);
		expect(result).toMatchObject({ ok: false, reason: 'invalid-token', detail: /iss/ });
	});

	it('refuses an expired token', async () => {
		const now = Math.floor(Date.now() / 1000);
		const token = await makeToken({ issuedAt: now - 7200, expiresAt: now - 3600 });
		const result = await verifyAccess(requestWith(token), CONFIG, keySetFor);
		expect(result).toMatchObject({ ok: false, reason: 'invalid-token', detail: /exp/ });
	});

	it('refuses a token that expired just beyond the clock tolerance', async () => {
		const now = Math.floor(Date.now() / 1000);
		const token = await makeToken({
			issuedAt: now - 3600,
			expiresAt: now - CLOCK_TOLERANCE_SECONDS - 5
		});
		const result = await verifyAccess(requestWith(token), CONFIG, keySetFor);
		expect(result).toMatchObject({ ok: false, reason: 'invalid-token' });
	});

	it('accepts a token that expired within the clock tolerance', async () => {
		const now = Math.floor(Date.now() / 1000);
		const token = await makeToken({
			issuedAt: now - 3600,
			expiresAt: now - CLOCK_TOLERANCE_SECONDS + 10
		});
		const result = await verifyAccess(requestWith(token), CONFIG, keySetFor);
		expect(result).toMatchObject({ ok: true });
	});

	it('refuses a token without an expiry', async () => {
		const token = await makeToken({ expiresAt: null });
		const result = await verifyAccess(requestWith(token), CONFIG, keySetFor);
		expect(result).toMatchObject({ ok: false, reason: 'invalid-token' });
	});

	it('refuses a token signed with an algorithm other than RS256', async () => {
		const token = await makeToken({ key: pssKey, alg: 'PS256', kid: PSS_KEY_ID });
		const result = await verifyAccess(requestWith(token), CONFIG, keySetFor);
		expect(result).toMatchObject({
			ok: false,
			reason: 'invalid-token',
			detail: 'ERR_JOSE_ALG_NOT_ALLOWED'
		});
	});

	it('refuses a valid token when the config is missing, without fetching any keys', async () => {
		const fetchKeys = vi.fn(keySetFor);
		const result = await verifyAccess(requestWith(await makeToken()), null, fetchKeys);
		expect(result).toEqual({ ok: false, reason: 'config' });
		expect(fetchKeys).not.toHaveBeenCalled();
	});
});

describe('verifyAccess with the export application', () => {
	const ON_THE_EXPORT = { exportResource: true };
	const OFF_THE_EXPORT = { exportResource: false };

	it('admits the service token on an export resource, naming no person', async () => {
		const request = requestWith(await makeServiceToken());
		const result = await verifyAccess(request, CONFIG, keySetFor, ON_THE_EXPORT);
		expect(result).toEqual({
			ok: true,
			identity: { subject: '', email: null, serviceToken: true }
		});
	});

	it('refuses the service token outside the export, which is the default scope', async () => {
		const request = requestWith(await makeServiceToken());
		const expected = {
			ok: false,
			reason: 'invalid-token',
			detail: 'service token outside the export'
		};
		expect(await verifyAccess(request, CONFIG, keySetFor, OFF_THE_EXPORT)).toEqual(expected);
		expect(await verifyAccess(request, CONFIG, keySetFor)).toEqual(expected);
	});

	it.each([
		['another Client ID', { commonName: OTHER_CLIENT_ID }, 'another service token'],
		[
			'a Client ID in another case',
			{ commonName: CLIENT_ID.toUpperCase() },
			'another service token'
		],
		[
			'a Client ID with a trailing newline',
			{ commonName: `${CLIENT_ID}\n` },
			'another service token'
		],
		['no Client ID', { commonName: undefined }, 'another service token'],
		['a Client ID that is not a string', { commonName: [CLIENT_ID] }, 'another service token'],
		["the main application's audience", { audience: AUD }, 'no subject'],
		['no subject at all', { subject: null }, 'no subject'],
		['a subject that is not a string', { subject: 0 }, 'no subject']
	])('refuses a service token with %s on an export resource', async (_, options, detail) => {
		const token = await makeServiceToken(options);
		const result = await verifyAccess(requestWith(token), CONFIG, keySetFor, ON_THE_EXPORT);
		expect(result).toEqual({ ok: false, reason: 'invalid-token', detail });
	});

	it('refuses every service token when no Client ID is configured', async () => {
		const config = { ...CONFIG, exportClientId: null };
		const token = await makeServiceToken();
		const result = await verifyAccess(requestWith(token), config, keySetFor, ON_THE_EXPORT);
		expect(result).toEqual({
			ok: false,
			reason: 'invalid-token',
			detail: 'no service token is configured'
		});
	});

	it('refuses every token for the export application when its AUD tag is not configured', async () => {
		const config = { ...CONFIG, exportAud: null };
		for (const token of [await makeServiceToken(), await makeToken({ audience: EXPORT_AUD })]) {
			const result = await verifyAccess(requestWith(token), config, keySetFor, ON_THE_EXPORT);
			expect(result).toMatchObject({ ok: false, reason: 'invalid-token', detail: /aud/ });
		}
	});

	it("still admits Terry's main token when the export's AUD tag is not configured", async () => {
		const config = { ...CONFIG, exportAud: null, exportClientId: null };
		const result = await verifyAccess(requestWith(await makeToken()), config, keySetFor);
		expect(result).toEqual({ ok: true, identity: { subject: SUBJECT, email: EMAIL } });
	});

	it("admits Terry's token for the export application on an export resource", async () => {
		const token = await makeToken({ audience: EXPORT_AUD });
		const result = await verifyAccess(requestWith(token), CONFIG, keySetFor, ON_THE_EXPORT);
		expect(result).toEqual({ ok: true, identity: { subject: SUBJECT, email: EMAIL } });
	});

	it("refuses Terry's token for the export application outside the export", async () => {
		const token = await makeToken({ audience: EXPORT_AUD });
		const result = await verifyAccess(requestWith(token), CONFIG, keySetFor, OFF_THE_EXPORT);
		expect(result).toEqual({
			ok: false,
			reason: 'invalid-token',
			detail: 'export audience outside the export'
		});
	});

	it("admits Terry's main token on an export resource too", async () => {
		const result = await verifyAccess(
			requestWith(await makeToken()),
			CONFIG,
			keySetFor,
			ON_THE_EXPORT
		);
		expect(result).toEqual({ ok: true, identity: { subject: SUBJECT, email: EMAIL } });
	});

	it('refuses a service token for another application on an export resource', async () => {
		const token = await makeServiceToken({ audience: OTHER_AUD });
		const result = await verifyAccess(requestWith(token), CONFIG, keySetFor, ON_THE_EXPORT);
		expect(result).toMatchObject({ ok: false, reason: 'invalid-token', detail: /aud/ });
	});
});

/** What SvelteKit puts on the event for one request, as `vite preview` showed it on 2026-12-11. */
interface Target {
	/** `event.url`, parsed with `new URL`, as SvelteKit parses the request's URL. */
	url: string;
	/** The request's own URL, when SvelteKit's `event.url` differs from it; `url` otherwise. */
	requestUrl?: string;
	/** The route SvelteKit chose, or null for none. */
	routeId: string | null;
	method?: string;
	isDataRequest?: boolean;
	isRemoteRequest?: boolean;
}

const ORIGIN = 'https://app.example.test';

function eventFor(target: Target) {
	const url = new URL(target.url, ORIGIN);
	return {
		url,
		requestUrl: new URL(target.requestUrl ?? target.url, ORIGIN).href,
		route: { id: target.routeId },
		isDataRequest: target.isDataRequest ?? false,
		isRemoteRequest: target.isRemoteRequest ?? false,
		method: target.method ?? 'GET'
	};
}

/** Runs a hook against one request, and reports what it returned and whether it resolved. */
async function runHandle(
	env: AccessEnv,
	token?: string,
	target: Target = { url: '/', routeId: '/' }
) {
	const handle = createAccessHandle({ env, keySetFor });
	const { url, requestUrl, route, isDataRequest, isRemoteRequest, method } = eventFor(target);
	const headers = new Headers();
	if (token !== undefined) headers.set(ACCESS_TOKEN_HEADER, token);
	const event = {
		request: new Request(requestUrl, { method, headers }),
		url,
		route,
		isDataRequest,
		isRemoteRequest,
		locals: {} as App.Locals
	};
	const resolve = vi.fn(() => Promise.resolve(new Response('Page', { status: 200 })));
	const response = await handle({ event, resolve } as unknown as Parameters<typeof handle>[0]);
	return { response, resolve, locals: event.locals };
}

describe('createAccessHandle', () => {
	it('serves a request with a valid token and puts its identity on locals', async () => {
		const { response, resolve, locals } = await runHandle(ENV, await makeToken());
		expect(response.status).toBe(200);
		expect(resolve).toHaveBeenCalledOnce();
		expect(locals.identity).toEqual({ subject: SUBJECT, email: EMAIL });
	});

	it('answers 403 to a request without a token, and does not resolve it', async () => {
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		const { response, resolve } = await runHandle(ENV);
		expect(response.status).toBe(403);
		expect(await response.text()).toBe('Forbidden');
		expect(resolve).not.toHaveBeenCalled();
	});

	it.each([
		['the team domain', { ACCESS_AUD: AUD }],
		['the AUD', { ACCESS_TEAM_DOMAIN: TEAM_DOMAIN, ACCESS_AUD: '' }]
	])('answers 403 to a valid token when %s is not configured', async (_, env) => {
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		const { response, resolve } = await runHandle(env, await makeToken());
		expect(response.status).toBe(403);
		expect(resolve).not.toHaveBeenCalled();
	});

	it('neither returns nor logs the token or the email when it refuses one', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const token = await makeToken({ audience: OTHER_AUD });
		const { response } = await runHandle(ENV, token);
		const body = await response.text();
		expect(response.status).toBe(403);
		expect(body).not.toContain(token);
		expect(body).not.toContain('aud');
		expect(warn).toHaveBeenCalledOnce();
		const logged = JSON.stringify(warn.mock.calls);
		expect(logged).toContain('invalid-token');
		expect(logged).not.toContain(token);
		expect(logged).not.toContain(EMAIL);
	});

	it('answers 403 and logs the reason as error when reading the config throws', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const env = {
			get ACCESS_TEAM_DOMAIN(): string {
				throw new Error('Unreadable');
			}
		};
		const { response, resolve } = await runHandle(env, await makeToken());
		expect(response.status).toBe(403);
		expect(resolve).not.toHaveBeenCalled();
		expect(JSON.stringify(warn.mock.calls)).toContain('(error)');
	});

	it('answers 403 to a request without a token when nothing is configured', async () => {
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		const { response, resolve } = await runHandle({});
		expect(response.status).toBe(403);
		expect(resolve).not.toHaveBeenCalled();
	});
});

describe('isExportResource', () => {
	// The export's routes have no parameters, so SvelteKit's route id for each is its path. This is
	// what lets the check require the two to be equal.
	const routes = import.meta.glob('/src/routes/**/+server.ts');

	it('has a route of its own for each export path, whose id is that path', () => {
		for (const path of EXPORT_PATHS) {
			expect(Object.keys(routes)).toContain(`/src/routes${path}/+server.ts`);
			expect(path).not.toMatch(/[[\]()]/);
		}
	});

	it.each(EXPORT_PATHS.flatMap((path) => ['GET', 'HEAD'].map((method) => [method, path])))(
		'is true for %s %s',
		(method, path) => {
			const event = eventFor({ url: path, routeId: path, method });
			expect(isExportResource({ ...event, request: { method, url: event.requestUrl } })).toBe(true);
		}
	);

	it('is false when a flag is missing, as for an event that is not from SvelteKit', () => {
		const event = {
			...eventFor({ url: EXPORT_JSON, routeId: EXPORT_JSON }),
			request: { method: 'GET', url: `${ORIGIN}${EXPORT_JSON}` }
		};
		const withoutFlag: Partial<typeof event> = { ...event };
		delete withoutFlag.isDataRequest;
		expect(isExportResource(withoutFlag as unknown as ExportResourceEvent)).toBe(false);
	});
});

describe('createAccessHandle and the export', () => {
	const retired = '/api/2026-12-11/export';

	/** Requests that MUST NOT reach the export with an export token, and the route each reached. */
	const NOT_THE_EXPORT: [string, Target][] = [
		['another API route', { url: flightsPath(), routeId: `/api/${API_VERSION}/flights` }],
		['the status read', { url: statusPath(), routeId: statusPath() }],
		['a page', { url: '/pace', routeId: '/pace' }],
		['the root page', { url: '/', routeId: '/' }],
		...['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'].map((method): [string, Target] => [
			`${method} of the export`,
			{ url: EXPORT_JSON, routeId: EXPORT_JSON, method }
		]),
		[
			'an encoded traversal to another date',
			{ url: '/api/x/export/%2e%2e/%2e%2e/2026-12-11/flights', routeId: '/api/[...rest]' }
		],
		[
			'an encoded traversal in capitals to another route',
			{
				url: `/api/x/export/%2E%2E/%2E%2E/${API_VERSION}/flights`,
				routeId: `/api/${API_VERSION}/flights`
			}
		],
		[
			'a longer path ending in /export',
			{ url: `/api/${API_VERSION}/flights/export`, routeId: `/api/${API_VERSION}/flights/[id]` }
		],
		['a near miss', { url: '/api/x/exports', routeId: '/api/[...rest]' }],
		['a trailing slash', { url: `${EXPORT_JSON}/`, routeId: EXPORT_JSON }],
		['a path in capitals', { url: EXPORT_JSON.toUpperCase(), routeId: null }],
		['a segment in another case', { url: `/api/${API_VERSION}/Export`, routeId: '/api/[...rest]' }],
		["a retired date's export", { url: retired, routeId: '/api/[...rest]' }],
		[
			'the export of the date before the served one',
			{ url: '/api/2026-12-12/export', routeId: '/api/[...rest]' }
		],
		['a query string', { url: `${EXPORT_JSON}?x=1`, routeId: EXPORT_JSON }],
		// `event.url.search` is empty for a bare `?`, so only the request's own URL shows it.
		['an empty query string', { url: `${EXPORT_JSON}?`, routeId: EXPORT_JSON }],
		['an escaped letter', { url: `/api/${API_VERSION}/%65xport`, routeId: EXPORT_JSON }],
		['a doubled slash', { url: `/api/${API_VERSION}//export`, routeId: '/api/[...rest]' }],
		['a leading doubled slash', { url: `/${EXPORT_JSON}`, routeId: null }],
		['an escaped slash', { url: `${EXPORT_JSON}/%2Fflights.csv`, routeId: '/api/[...rest]' }],
		// SvelteKit strips `/__data.json` from `event.url` and keeps the route of the path before it.
		[
			'a data request',
			{
				url: EXPORT_JSON,
				requestUrl: `${EXPORT_JSON}/__data.json`,
				routeId: EXPORT_JSON,
				isDataRequest: true
			}
		],
		// SvelteKit strips `.html__data.json` to `.html`, which no export route matches, so the
		// request reaches the catch-all API route.
		[
			'an .html__data.json data request',
			{
				url: `${EXPORT_PATHS[1]}.html`,
				requestUrl: `${EXPORT_PATHS[1]}.html__data.json`,
				routeId: '/api/[...rest]',
				isDataRequest: true
			}
		],
		// A remote function request's `event.url` comes from its x-sveltekit-pathname header.
		[
			'a remote function request',
			{
				url: EXPORT_JSON,
				requestUrl: '/_app/remote/abc',
				routeId: EXPORT_JSON,
				isRemoteRequest: true
			}
		]
	];

	/** Requires a refusal that leaks nothing: no token, Client ID or email in the body or the log. */
	async function expectRefusal(
		env: AccessEnv,
		token: string,
		target: Target,
		detail: string | RegExp
	) {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const info = vi.spyOn(console, 'info').mockImplementation(() => {});
		const { response, resolve } = await runHandle(env, token, target);
		const body = await response.text();
		expect(response.status).toBe(403);
		expect(body).toBe('Forbidden');
		expect(resolve).not.toHaveBeenCalled();
		expect(warn).toHaveBeenCalledOnce();
		expect(info).not.toHaveBeenCalled();
		const logged = JSON.stringify(warn.mock.calls);
		expect(logged).toMatch(detail);
		for (const secret of [token, CLIENT_ID, OTHER_CLIENT_ID, EMAIL]) {
			expect(logged).not.toContain(secret);
			expect(body).not.toContain(secret);
			expect(JSON.stringify([...response.headers])).not.toContain(secret);
		}
	}

	it.each(EXPORT_PATHS.flatMap((path) => ['GET', 'HEAD'].map((method) => [method, path])))(
		'admits the service token on %s %s, and logs that without the Client ID',
		async (method, path) => {
			const info = vi.spyOn(console, 'info').mockImplementation(() => {});
			const { response, resolve, locals } = await runHandle(ENV, await makeServiceToken(), {
				url: path,
				routeId: path,
				method
			});
			expect(response.status).toBe(200);
			expect(resolve).toHaveBeenCalledOnce();
			expect(locals.identity).toEqual({ subject: '', email: null, serviceToken: true });
			expect(info).toHaveBeenCalledExactlyOnceWith(
				`Access: admitted the export's service token for ${method} ${path}.`
			);
			expect(JSON.stringify(info.mock.calls)).not.toContain(CLIENT_ID);
		}
	);

	it('admits a dot-segment path that resolves to the export itself, as the same resource', async () => {
		vi.spyOn(console, 'info').mockImplementation(() => {});
		const target = {
			url: `/api/x/export/%2E%2E/%2E%2E/${API_VERSION}/export`,
			routeId: EXPORT_JSON
		};
		expect(eventFor(target).url.pathname).toBe(EXPORT_JSON);
		const { response } = await runHandle(ENV, await makeServiceToken(), target);
		expect(response.status).toBe(200);
	});

	// The WHATWG URL parser turns a backslash into a slash and drops a tab, so each of these is the
	// export's own path by the time SvelteKit and the check see it.
	it.each([
		['a backslash', `/api/${API_VERSION}\\export`],
		['a tab', `/api/${API_VERSION}/ex\tport`]
	])('admits a path with %s that the URL parser maps to the export', async (_, raw) => {
		vi.spyOn(console, 'info').mockImplementation(() => {});
		const target = { url: raw, routeId: EXPORT_JSON };
		expect(eventFor(target).url.pathname).toBe(EXPORT_JSON);
		const { response } = await runHandle(ENV, await makeServiceToken(), target);
		expect(response.status).toBe(200);
	});

	describe('a token whose audience holds both AUD tags', () => {
		const BOTH = [AUD, EXPORT_AUD];

		it('admits it with an empty subject and the Client ID on the export, by rule c', async () => {
			vi.spyOn(console, 'info').mockImplementation(() => {});
			const token = await makeServiceToken({ audience: BOTH });
			const { response, locals } = await runHandle(ENV, token, {
				url: EXPORT_JSON,
				routeId: EXPORT_JSON
			});
			expect(response.status).toBe(200);
			expect(locals.identity).toEqual({ subject: '', email: null, serviceToken: true });
		});

		it('refuses it with an empty subject outside the export', async () => {
			const token = await makeServiceToken({ audience: BOTH });
			const target = { url: flightsPath(), routeId: `/api/${API_VERSION}/flights` };
			await expectRefusal(ENV, token, target, 'service token outside the export');
		});

		it("admits it with a person's subject everywhere, by rule a", async () => {
			const token = await makeToken({ audience: BOTH });
			const target = { url: flightsPath(), routeId: `/api/${API_VERSION}/flights` };
			const { response, locals } = await runHandle(ENV, token, target);
			expect(response.status).toBe(200);
			expect(locals.identity).toEqual({ subject: SUBJECT, email: EMAIL });
		});
	});

	describe("a person's token that also carries the Client ID in common_name", () => {
		it('is treated as the person, by rule b, on the export', async () => {
			const token = await makeToken({ audience: EXPORT_AUD, commonName: CLIENT_ID });
			const { response, locals } = await runHandle(ENV, token, {
				url: EXPORT_JSON,
				routeId: EXPORT_JSON
			});
			expect(response.status).toBe(200);
			expect(locals.identity).toEqual({ subject: SUBJECT, email: EMAIL });
		});

		it('is refused outside the export, as any export token is', async () => {
			const token = await makeToken({ audience: EXPORT_AUD, commonName: CLIENT_ID });
			await expectRefusal(
				ENV,
				token,
				{ url: '/pace', routeId: '/pace' },
				'export audience outside the export'
			);
		});
	});

	it.each(NOT_THE_EXPORT)('refuses the service token on %s', async (_, target) => {
		await expectRefusal(ENV, await makeServiceToken(), target, 'service token outside the export');
	});

	it.each(NOT_THE_EXPORT)(
		"refuses Terry's token for the export application on %s",
		async (_, target) => {
			const token = await makeToken({ audience: EXPORT_AUD });
			await expectRefusal(ENV, token, target, 'export audience outside the export');
		}
	);

	it.each(EXPORT_PATHS)(
		"admits Terry's token for the export application on GET %s",
		async (path) => {
			const token = await makeToken({ audience: EXPORT_AUD });
			const { response, locals } = await runHandle(ENV, token, { url: path, routeId: path });
			expect(response.status).toBe(200);
			expect(locals.identity).toEqual({ subject: SUBJECT, email: EMAIL });
		}
	);

	it.each([...NOT_THE_EXPORT, ['the export', { url: EXPORT_JSON, routeId: EXPORT_JSON }] as const])(
		"admits Terry's main token on %s, as before the export",
		async (_, target) => {
			const { response, locals } = await runHandle(ENV, await makeToken(), target);
			expect(response.status).toBe(200);
			expect(locals.identity).toEqual({ subject: SUBJECT, email: EMAIL });
		}
	);

	it('refuses a service token with another Client ID on the export', async () => {
		const token = await makeServiceToken({ commonName: OTHER_CLIENT_ID });
		const target = { url: EXPORT_JSON, routeId: EXPORT_JSON };
		await expectRefusal(ENV, token, target, 'another service token');
	});

	it.each([
		['empty', ''],
		['missing', undefined]
	])('refuses the service token on the export when the Client ID is %s', async (_, value) => {
		const token = await makeServiceToken();
		const target = { url: EXPORT_JSON, routeId: EXPORT_JSON };
		const env = { ...ENV, ACCESS_EXPORT_CLIENT_ID: value };
		await expectRefusal(env, token, target, 'no service token is configured');
	});

	it('refuses a service token for the main application on the export', async () => {
		const token = await makeServiceToken({ audience: AUD });
		await expectRefusal(ENV, token, { url: EXPORT_JSON, routeId: EXPORT_JSON }, 'no subject');
	});

	it.each([
		['empty', ''],
		['malformed', 'not-an-aud']
	])(
		'refuses every export token, and still admits the main one, when the export AUD tag is %s',
		async (_, value) => {
			const env = { ...ENV, ACCESS_EXPORT_AUD: value };
			const target = { url: EXPORT_JSON, routeId: EXPORT_JSON };
			await expectRefusal(env, await makeServiceToken(), target, /invalid-token.*aud/);
			vi.restoreAllMocks();
			const person = await makeToken({ audience: EXPORT_AUD });
			await expectRefusal(env, person, target, /invalid-token.*aud/);
			const { response } = await runHandle(env, await makeToken(), target);
			expect(response.status).toBe(200);
		}
	);
});
