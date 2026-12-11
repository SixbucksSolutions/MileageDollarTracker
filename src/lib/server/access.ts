// Verifies the Cloudflare Access token that Access adds to every request it lets through.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - Every request MUST carry a Cf-Access-Jwt-Assertion token that verifies against the team's
//   signing keys, with the team domain as issuer and the application's AUD tag as audience.
// - A missing or invalid token, or a missing or malformed team domain or AUD tag, MUST get 403,
//   so a Worker deployed before Access is set up serves nothing.
// - A verified token is admitted only by one of these three rules, and every other token MUST get
//   403 (card #79):
//   a. Its audience is the main application's AUD tag (`ACCESS_AUD`) and it names a person, with a
//      non-empty subject (`sub`), on every path, as before the export.
//   b. Its audience is the export application's AUD tag (`ACCESS_EXPORT_AUD`) and it names a person,
//      only on an export resource. This is Terry's browser on the export's paths, where Access
//      issues a token for the export application.
//   c. Its audience is the export application's AUD tag, its subject is the empty string and its
//      `common_name` equals the configured Client ID (`ACCESS_EXPORT_CLIENT_ID`), only on an
//      export resource. This is the export's service token: Cloudflare's application token
//      documentation says `common_name` carries a service token's Client ID and `sub` is empty.
// - An export resource is a `GET` or `HEAD` of exactly one of the served date's export paths,
//   `EXPORT_PATHS` in src/lib/api.ts, with no `?` at all, that SvelteKit routed to that path's own
//   route (`event.route.id`) and that is not a data or remote function request. It is matched on
//   the parsed `event.url.pathname`, never on the raw URL or a pattern, because Access lets the
//   service token through on more paths than these.
// - An empty or malformed export AUD tag MUST turn rules b and c off without affecting rule a, and
//   an empty or malformed Client ID MUST turn rule c off.
// - Rule c tells the service token apart only by its empty subject and its `common_name`, so the
//   export's Access application MUST NOT get an mTLS Service Auth policy, whose certificate's common
//   name could equal the Client ID.
// - This module MUST NOT have a way past the check. The bypass for `npm run dev` lives in
//   dev-access.ts, which hooks.server.ts uses only when `dev` from `$app/env` is true, so
//   `vite build` leaves it out of the built Worker.
// - The 403 body and the log MUST NOT contain the token, the signed-in email or the Client ID.

import { createRemoteJWKSet, jwtVerify, type JWTPayload, type JWTVerifyGetKey } from 'jose';
import type { Handle } from '@sveltejs/kit/hooks';
import { EXPORT_PATHS } from '#lib/api.ts';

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

/**
 * A service token's Client ID, as provision.yml also requires it: one word of letters, digits,
 * dots, underscores and hyphens, such as Cloudflare's `<32 hexadecimal digits>.access`.
 */
const CLIENT_ID_PATTERN = /^[A-Za-z0-9._-]{1,256}$/;

/** Who the verified token says is signed in. */
export interface AccessIdentity {
	/** The person's subject, or the empty string for the export's service token. */
	subject: string;
	email: string | null;
	/** True only for the export's service token, which names no person. */
	serviceToken?: true;
}

/** The Worker variables the check reads. */
export interface AccessEnv {
	ACCESS_TEAM_DOMAIN?: unknown;
	ACCESS_AUD?: unknown;
	ACCESS_EXPORT_AUD?: unknown;
	ACCESS_EXPORT_CLIENT_ID?: unknown;
}

/** A team domain and AUD tags that have passed validation. */
export interface AccessConfig {
	teamDomain: string;
	aud: string;
	/** The export application's AUD tag, or null, which turns rules b and c off. */
	exportAud: string | null;
	/** The export service token's Client ID, or null, which turns rule c off. */
	exportClientId: string | null;
}

/** What the check needs to know about the request beyond its token. */
export interface AccessScope {
	/** Whether the request is for an export resource, as `isExportResource` decides. */
	exportResource: boolean;
}

const OUTSIDE_THE_EXPORT: AccessScope = { exportResource: false };

/** Why a request was refused. It is logged, never sent to the client. */
export type RefusalReason = 'config' | 'missing-token' | 'invalid-token' | 'error';

export type AccessResult =
	{ ok: true; identity: AccessIdentity } | { ok: false; reason: RefusalReason; detail?: string };

/** Returns the key set that verifies tokens from the given team domain. */
export type KeySetFor = (teamDomain: string) => JWTVerifyGetKey;

/**
 * How the team's keys are fetched and cached, at jose 6's defaults, stated here so that an
 * upgrade cannot change them unseen.
 *
 * - `timeoutDuration`: a certs fetch is abandoned, and the request refused, after 5 seconds.
 * - `cooldownDuration`: after a successful fetch, a token with an unknown key ID refetches the
 *   keys at most once every 30 seconds, which covers Access rotating its keys.
 * - `cacheMaxAge`: fetched keys are reused for 10 minutes, then fetched again.
 *
 * A failed fetch records no fetch time, so it sets no cooldown. On Workers, jose also does not
 * share a fetch in progress between requests. While the certs URL is down, every request
 * therefore makes its own fetch and waits up to `timeoutDuration` before it is refused.
 */
const REMOTE_KEY_SET_OPTIONS = {
	timeoutDuration: 5_000,
	cooldownDuration: 30_000,
	cacheMaxAge: 600_000
};

const remoteKeySets = new Map<string, JWTVerifyGetKey>();

/**
 * Returns the team's remote key set, made once per team domain and kept for the life of the
 * isolate, so jose's cache of the fetched keys carries over from one request to the next.
 */
export const remoteKeySetFor: KeySetFor = (teamDomain) => {
	let keySet = remoteKeySets.get(teamDomain);
	if (!keySet) {
		keySet = createRemoteJWKSet(
			new URL(`https://${teamDomain}/cdn-cgi/access/certs`),
			REMOTE_KEY_SET_OPTIONS
		);
		remoteKeySets.set(teamDomain, keySet);
	}
	return keySet;
};

/**
 * Returns the validated config, or null if the team domain or the main AUD tag is missing or
 * malformed. A missing or malformed export AUD tag, or one equal to the main one, becomes null, and
 * so does a missing or malformed Client ID; neither makes the whole config null.
 */
export function readAccessConfig(env: AccessEnv | undefined): AccessConfig | null {
	const teamDomain = env?.ACCESS_TEAM_DOMAIN;
	const aud = env?.ACCESS_AUD;
	if (typeof teamDomain !== 'string' || !TEAM_DOMAIN_PATTERN.test(teamDomain)) return null;
	if (typeof aud !== 'string' || !AUD_PATTERN.test(aud)) return null;
	const exportAudValue = env?.ACCESS_EXPORT_AUD;
	const exportAud =
		typeof exportAudValue === 'string' && AUD_PATTERN.test(exportAudValue) && exportAudValue !== aud
			? exportAudValue
			: null;
	const clientIdValue = env?.ACCESS_EXPORT_CLIENT_ID;
	const exportClientId =
		typeof clientIdValue === 'string' && CLIENT_ID_PATTERN.test(clientIdValue)
			? clientIdValue
			: null;
	return { teamDomain, aud, exportAud, exportClientId };
}

/** The parts of SvelteKit's request event that `isExportResource` reads. */
export interface ExportResourceEvent {
	request: Pick<Request, 'method' | 'url'>;
	url: Pick<URL, 'pathname' | 'search'>;
	route: { id: string | null };
	isDataRequest: boolean;
	isRemoteRequest: boolean;
}

/** Whether a serialized URL has a query, even an empty one. A `#` starts its fragment. */
function hasQuery(url: string): boolean {
	return url.split('#', 1)[0].includes('?');
}

/**
 * Whether the request is a `GET` or `HEAD` of exactly one of the served date's export resources.
 *
 * - `event.url.pathname` is the WHATWG-parsed path, so dot segments, `%2e%2e` included, are already
 *   resolved, and every other percent-escape is still encoded. It MUST equal an entry of
 *   `EXPORT_PATHS` exactly, so an escaped letter, a doubled or trailing slash, another case, a
 *   longer or shorter path, and another API date are all refused.
 * - `event.route.id` is set by SvelteKit before `handle` runs, from the decoded path. It MUST be
 *   the same export path, which the export's routes are, having no parameters, so a request that
 *   reached another route is refused even if its path looks right.
 * - A request whose URL has a `?` is refused, an empty query included, because the export takes
 *   none. The request's own URL is checked as well as `event.url`, whose `search` is empty for a
 *   bare `?`. A data request (`__data.json`), whose
 *   suffix SvelteKit strips from `event.url`, and a remote function request, whose `event.url`
 *   comes from a request header, are refused too.
 */
export function isExportResource(event: ExportResourceEvent): boolean {
	const method = event.request.method;
	if (method !== 'GET' && method !== 'HEAD') return false;
	if (event.isDataRequest !== false || event.isRemoteRequest !== false) return false;
	if (event.url.search !== '' || hasQuery(event.request.url)) return false;
	const routeId = event.route.id;
	return routeId !== null && EXPORT_PATHS.includes(routeId) && event.url.pathname === routeId;
}

/**
 * Verifies the request's Access token against the config, and admits it by rule a, b or c of this
 * file's header. `scope` says whether the request is for an export resource; without it, the
 * request is taken to be outside the export, so only rule a can admit it. It never throws.
 */
export async function verifyAccess(
	request: Request,
	config: AccessConfig | null,
	keySetFor: KeySetFor = remoteKeySetFor,
	scope: AccessScope = OUTSIDE_THE_EXPORT
): Promise<AccessResult> {
	if (!config) return { ok: false, reason: 'config' };

	const token = request.headers.get(ACCESS_TOKEN_HEADER);
	if (!token) return { ok: false, reason: 'missing-token' };

	const audiences = config.exportAud === null ? [config.aud] : [config.aud, config.exportAud];
	let payload: JWTPayload;
	try {
		({ payload } = await jwtVerify(token, keySetFor(config.teamDomain), {
			issuer: `https://${config.teamDomain}`,
			audience: audiences,
			algorithms: ALGORITHMS,
			clockTolerance: CLOCK_TOLERANCE_SECONDS,
			requiredClaims: ['exp']
		}));
	} catch (error) {
		return { ok: false, reason: 'invalid-token', detail: describeError(error) };
	}

	// jose has checked that the token's audience includes one of `audiences`. Which one decides
	// the rule.
	const tokenAudiences =
		typeof payload.aud === 'string' ? [payload.aud] : Array.isArray(payload.aud) ? payload.aud : [];
	const forMain = tokenAudiences.includes(config.aud);
	const forExport = config.exportAud !== null && tokenAudiences.includes(config.exportAud);

	if (typeof payload.sub === 'string' && payload.sub !== '') {
		const identity = {
			subject: payload.sub,
			email: typeof payload.email === 'string' ? payload.email : null
		};
		// Rule a, then rule b.
		if (forMain) return { ok: true, identity };
		if (forExport && scope.exportResource) return { ok: true, identity };
		return { ok: false, reason: 'invalid-token', detail: 'export audience outside the export' };
	}

	// No person is named, so only rule c can admit the token. A missing or non-string subject, or
	// an empty one for the main application, is refused as before the export.
	if (payload.sub !== '' || !forExport) {
		return { ok: false, reason: 'invalid-token', detail: 'no subject' };
	}
	if (!scope.exportResource) {
		return { ok: false, reason: 'invalid-token', detail: 'service token outside the export' };
	}
	if (config.exportClientId === null) {
		return { ok: false, reason: 'invalid-token', detail: 'no service token is configured' };
	}
	// Rule c tells a service token from anything else only by its empty subject and its
	// `common_name`. An Access mTLS certificate's common name could equal the Client ID, so the
	// export's Access application MUST NOT get a Service Auth policy that admits a certificate.
	if (payload.common_name !== config.exportClientId) {
		return { ok: false, reason: 'invalid-token', detail: 'another service token' };
	}
	return { ok: true, identity: { subject: '', email: null, serviceToken: true } };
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
			const scope = { exportResource: isExportResource(event) };
			result = await verifyAccess(event.request, readAccessConfig(env), keySetFor, scope);
		} catch {
			// Reading the config or verifying threw something unexpected. The request is still
			// refused, and the error is not logged in case it holds part of the token.
			result = { ok: false, reason: 'error' };
		}

		if (!result.ok) {
			const detail = result.detail ? `: ${result.detail}` : '';
			console.warn(
				`Access: refused ${event.request.method} ${event.url.pathname} (${result.reason}${detail}).`
			);
			return forbidden();
		}

		if (result.identity.serviceToken) {
			// Each use of the service token is logged, without the Client ID, so that an unattended
			// export can be seen in the Worker's logs.
			console.info(
				`Access: admitted the export's service token for ${event.request.method} ${event.url.pathname}.`
			);
		}
		event.locals.identity = result.identity;
		return resolve(event);
	};
}
