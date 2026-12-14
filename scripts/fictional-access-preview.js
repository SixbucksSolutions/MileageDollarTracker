// Starts the built Worker under `vite preview`, with its Access check on, and a fictional Access
// token that it accepts (card #120).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// `vite preview` runs the build as `npm run preview` does: the Worker and its static assets in
// workerd, with the local D1 database. The Worker's Access check stays on. This module gives that
// Worker a fictional team domain and AUD tags, and answers its fetch of the team's signing keys with
// the public half of a key made for the run, by wrapping the Miniflare that Cloudflare's Vite plugin
// starts. Only the process that imports this module sees the wrapper, and nothing in the build is
// changed, so no way past the check can ship.
//
// - Every value here MUST be fictional: the team domain, the AUD tags and the email.
// - Any other outgoing fetch from the Worker is refused and listed in `strayFetches`, and a caller
//   MUST fail its run when that list is not empty.
// - It MUST be imported before anything imports Vite, so that its hook sees the plugin's import.
import { createRequire, registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { SignJWT, exportJWK, generateKeyPair } from 'jose';

const TEAM = 'example-team.cloudflareaccess.com';
const AUD = '0123456789abcdef'.repeat(4);
const EXPORT_AUD = 'abcdef0123456789'.repeat(4);
const EMAIL = 'traveller@example.test';
const CERTS = `https://${TEAM}/cdn-cgi/access/certs`;

const root = new URL('../', import.meta.url);

/** Whether `npm run build` has written the Worker. */
export function hasBuild() {
	return existsSync(new URL('.cloudflare/output/v1/workers/default/bundle/index.js', root));
}

// The key that signs the run's token, and the signing keys the Worker is given for the team.
const { publicKey, privateKey } = await generateKeyPair('RS256');
const jwk = { ...(await exportJWK(publicKey)), kid: 'run-key', alg: 'RS256', use: 'sig' };

/** A token for a fictional person, which the Worker under preview accepts on every path. */
export const token = await new SignJWT({ type: 'app', sub: 'fictional-subject-0001', email: EMAIL })
	.setProtectedHeader({ alg: 'RS256', kid: 'run-key' })
	.setIssuer(`https://${TEAM}`)
	.setAudience([AUD])
	.setIssuedAt()
	.setExpirationTime('2h')
	.sign(privateKey);

/** The URLs of the outgoing fetches the Worker made, other than the certs, which were refused. */
/** @type {string[]} */
export const strayFetches = [];

const require = createRequire(root);
const miniflareUrl = pathToFileURL(require.resolve('miniflare')).href;
/** @type {unknown} */
const miniflareModule = await import(miniflareUrl);
const MiniflareResponse = /** @type {{ Response: typeof Response }} */ (miniflareModule).Response;

/**
 * Gives the Worker the fictional Access settings and answers its outgoing fetches.
 *
 * @param {{ workers: { config: { env: Record<string, unknown> }, dev: Record<string, unknown> }[] }} options
 */
function withFictionalAccess(options) {
	for (const worker of options.workers) {
		const env = worker.config.env;
		if (!('ACCESS_AUD' in env)) continue;
		env.ACCESS_TEAM_DOMAIN = { type: 'text', value: TEAM };
		env.ACCESS_AUD = { type: 'text', value: AUD };
		env.ACCESS_EXPORT_AUD = { type: 'text', value: EXPORT_AUD };
		worker.dev.outboundService = {
			type: 'fetcher',
			/** @param {Request} request */
			handler: (request) => {
				if (request.url === CERTS) return MiniflareResponse.json({ keys: [jwk] });
				strayFetches.push(request.url);
				return new MiniflareResponse('Outgoing fetch blocked', { status: 599 });
			}
		};
	}
	return options;
}

// Cloudflare's Vite plugin imports Miniflare itself, so its import is pointed at a wrapper that
// passes every option through `withFictionalAccess`.
/** @type {Record<string, unknown>} */ (globalThis).__mdtWithFictionalAccess = withFictionalAccess;
const wrapper = `data:text/javascript,${encodeURIComponent(
	`import * as real from ${JSON.stringify(miniflareUrl)};
export * from ${JSON.stringify(miniflareUrl)};
export class Miniflare extends real.Miniflare {
	constructor(options) { super(globalThis.__mdtWithFictionalAccess(options)); }
	setOptions(options) { return super.setOptions(globalThis.__mdtWithFictionalAccess(options)); }
}`
)}`;
registerHooks({
	resolve(specifier, context, nextResolve) {
		if (specifier === 'miniflare' && context.parentURL?.includes('/@cloudflare/vite-plugin/')) {
			return { url: wrapper, shortCircuit: true };
		}
		return nextResolve(specifier, context);
	}
});

/**
 * Starts the preview server on a free port of 127.0.0.1, and returns its port and a way to stop it.
 *
 * @returns {Promise<{ port: number, close: () => Promise<void> }>}
 */
export async function startPreview() {
	const { preview } = await import('vite');
	const app = await preview({ preview: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
	const address = app.httpServer.address();
	if (address === null || typeof address === 'string') {
		await app.close();
		throw new Error('The preview server did not report a port.');
	}
	return { port: address.port, close: () => app.close() };
}
