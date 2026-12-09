// Verifies the Cloudflare Access token that Access adds to every request it lets through.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - Every request MUST carry a Cf-Access-Jwt-Assertion token that verifies against the team's
//   signing keys, with the team domain as issuer and the application's AUD tag as audience.
// - A missing or invalid token, or a missing or malformed team domain or AUD tag, MUST get 403,
//   so a Worker deployed before Access is set up serves nothing.
// - This module MUST NOT have a way past the check. The bypass for `npm run dev` lives in
//   dev-access.ts, which hooks.server.ts uses only when `import.meta.env.DEV` is true, so
//   `vite build` leaves it out of the built Worker.
// - The 403 body and the log MUST NOT contain the token or the signed-in email.

import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import type { Handle } from '@sveltejs/kit/hooks';

/** The header Cloudflare Access adds to each request it lets through. */
export const ACCESS_TOKEN_HEADER = 'cf-access-jwt-assertion';

/**
 * How far the token's time claims may be off, in seconds. Access and the Worker both run on
 * Cloudflare's clocks, so a small allowance covers skew between machines without keeping an
 * expired token alive for long.
 */
export const CLOCK_TOLERANCE_SECONDS = 30;

/** Access signs its tokens with RS256 only. */
const ALGORITHMS = ['RS256'];

/** A team domain is one DNS label under cloudflareaccess.com, and nothing else. */
const TEAM_DOMAIN_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.cloudflareaccess\.com$/;

/** An Access application's AUD tag is 64 hexadecimal digits. */
const AUD_PATTERN = /^[0-9a-f]{64}$/;

/** Who the verified token says is signed in. */
export interface AccessIdentity {
	subject: string;
	email: string | null;
}

/** The Worker variables the check reads. */
export interface AccessEnv {
	ACCESS_TEAM_DOMAIN?: unknown;
	ACCESS_AUD?: unknown;
}

/** A team domain and AUD tag that have passed validation. */
export interface AccessConfig {
	teamDomain: string;
	aud: string;
}

/** Why a request was refused. It is logged, never sent to the client. */
export type RefusalReason = 'config' | 'missing-token' | 'invalid-token';

export type AccessResult =
	{ ok: true; identity: AccessIdentity } | { ok: false; reason: RefusalReason; detail?: string };

/** Returns the key set that verifies tokens from the given team domain. */
export type KeySetFor = (teamDomain: string) => JWTVerifyGetKey;

const remoteKeySets = new Map<string, JWTVerifyGetKey>();

/**
 * Returns the team's remote key set, made once per team domain and kept for the life of the
 * isolate, so jose's cache of the fetched keys carries over from one request to the next.
 */
export const remoteKeySetFor: KeySetFor = (teamDomain) => {
	let keySet = remoteKeySets.get(teamDomain);
	if (!keySet) {
		keySet = createRemoteJWKSet(new URL(`https://${teamDomain}/cdn-cgi/access/certs`));
		remoteKeySets.set(teamDomain, keySet);
	}
	return keySet;
};

/** Returns the validated config, or null if either value is missing or malformed. */
export function readAccessConfig(env: AccessEnv | undefined): AccessConfig | null {
	const teamDomain = env?.ACCESS_TEAM_DOMAIN;
	const aud = env?.ACCESS_AUD;
	if (typeof teamDomain !== 'string' || !TEAM_DOMAIN_PATTERN.test(teamDomain)) return null;
	if (typeof aud !== 'string' || !AUD_PATTERN.test(aud)) return null;
	return { teamDomain, aud };
}

/** Verifies the request's Access token against the config. It never throws. */
export async function verifyAccess(
	request: Request,
	config: AccessConfig | null,
	keySetFor: KeySetFor = remoteKeySetFor
): Promise<AccessResult> {
	if (!config) return { ok: false, reason: 'config' };

	const token = request.headers.get(ACCESS_TOKEN_HEADER);
	if (!token) return { ok: false, reason: 'missing-token' };

	try {
		const { payload } = await jwtVerify(token, keySetFor(config.teamDomain), {
			issuer: `https://${config.teamDomain}`,
			audience: config.aud,
			algorithms: ALGORITHMS,
			clockTolerance: CLOCK_TOLERANCE_SECONDS,
			requiredClaims: ['exp']
		});
		return {
			ok: true,
			identity: {
				subject: typeof payload.sub === 'string' ? payload.sub : '',
				email: typeof payload.email === 'string' ? payload.email : null
			}
		};
	} catch (error) {
		return { ok: false, reason: 'invalid-token', detail: describeError(error) };
	}
}

/**
 * Names the check that failed, from jose's error code and claim name only. jose also attaches
 * the token's payload to some errors, which MUST NOT be logged because it holds the email.
 */
function describeError(error: unknown): string {
	if (typeof error !== 'object' || error === null) return 'unknown error';
	const { code, claim } = error as { code?: unknown; claim?: unknown };
	const name = typeof code === 'string' ? code : 'unknown error';
	return typeof claim === 'string' ? `${name} (${claim})` : name;
}

/** The response to every refused request. It MUST NOT say which check failed. */
function forbidden(): Response {
	return new Response('Forbidden', {
		status: 403,
		headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' }
	});
}

export interface AccessHandleOptions {
	/** The Worker's variables, read on every request. */
	env: AccessEnv;
	/** The key sets to verify with; tests pass local ones. */
	keySetFor?: KeySetFor;
}

/** Makes the `handle` hook that refuses every request without a valid Access token. */
export function createAccessHandle(options: AccessHandleOptions): Handle {
	const { env, keySetFor = remoteKeySetFor } = options;

	return async ({ event, resolve }) => {
		let result: AccessResult;
		try {
			result = await verifyAccess(event.request, readAccessConfig(env), keySetFor);
		} catch {
			result = { ok: false, reason: 'config' };
		}

		if (!result.ok) {
			const detail = result.detail ? `: ${result.detail}` : '';
			console.warn(
				`Access: refused ${event.request.method} ${event.url.pathname} (${result.reason}${detail}).`
			);
			return forbidden();
		}

		event.locals.identity = result.identity;
		return resolve(event);
	};
}
