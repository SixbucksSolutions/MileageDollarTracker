import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
	SignJWT,
	createLocalJWKSet,
	exportJWK,
	generateKeyPair,
	type CryptoKey,
	type JWTVerifyGetKey
} from 'jose';
import {
	ACCESS_TOKEN_HEADER,
	CLOCK_TOLERANCE_SECONDS,
	createAccessHandle,
	readAccessConfig,
	verifyAccess,
	type AccessConfig,
	type AccessEnv,
	type KeySetFor
} from './access.ts';

// Every value here is fictional: the team domain, the AUD tags and the email address.
const TEAM_DOMAIN = 'example-team.cloudflareaccess.com';
const AUD = '0123456789abcdef'.repeat(4);
const OTHER_AUD = 'fedcba9876543210'.repeat(4);
const EMAIL = 'traveller@example.test';
const SUBJECT = 'fictional-subject-0001';
const KEY_ID = 'test-key-1';
const PSS_KEY_ID = 'test-key-pss';

const CONFIG: AccessConfig = { teamDomain: TEAM_DOMAIN, aud: AUD };
const ENV: AccessEnv = { ACCESS_TEAM_DOMAIN: TEAM_DOMAIN, ACCESS_AUD: AUD };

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
	audience?: string;
	expiresAt?: number | null;
	issuedAt?: number;
	notBefore?: number;
	/** The `sub` claim, or null to leave it out. */
	subject?: unknown;
}

/** Signs a token shaped like the one Access sends, with the given fields changed. */
async function makeToken(options: TokenOptions = {}): Promise<string> {
	const now = Math.floor(Date.now() / 1000);
	const subject = options.subject === undefined ? SUBJECT : options.subject;
	const claims: Record<string, unknown> = { email: EMAIL, type: 'app' };
	if (subject !== null) claims.sub = subject;
	const jwt = new SignJWT(claims)
		.setProtectedHeader({ alg: options.alg ?? 'RS256', kid: options.kid ?? KEY_ID })
		.setIssuer(options.issuer ?? `https://${TEAM_DOMAIN}`)
		.setAudience([options.audience ?? AUD])
		.setIssuedAt(options.issuedAt ?? now);
	const expiresAt = options.expiresAt === undefined ? now + 3600 : options.expiresAt;
	if (expiresAt !== null) jwt.setExpirationTime(expiresAt);
	if (options.notBefore !== undefined) jwt.setNotBefore(options.notBefore);
	return jwt.sign(options.key ?? signingKey);
}

function requestWith(token?: string, headerName: string = ACCESS_TOKEN_HEADER): Request {
	const headers = new Headers();
	if (token !== undefined) headers.set(headerName, token);
	return new Request('https://app.example.test/', { headers });
}

describe('readAccessConfig', () => {
	it('accepts a team domain and a 64-digit hexadecimal AUD tag', () => {
		expect(readAccessConfig(ENV)).toEqual(CONFIG);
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

/** Runs a hook against one request, and reports what it returned and whether it resolved. */
async function runHandle(env: AccessEnv, token?: string) {
	const handle = createAccessHandle({ env, keySetFor });
	const event = {
		request: requestWith(token),
		url: new URL('https://app.example.test/'),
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
