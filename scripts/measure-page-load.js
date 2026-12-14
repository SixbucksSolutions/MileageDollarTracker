// Times how long `/pace` and `/flights` take to show, on a phone's connection, against the built
// Worker in workerd (card #120).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// Usage: node scripts/measure-page-load.js [--runs <n>] [--json <file>] [--label <text>]
//        [--rtt <ms>] [--down <kbit/s>] [--up <kbit/s>]
//
// Run it after `npm run build`, `npm run db:migrate:local` and `npm run e2e:seed`, with WebKit
// installed (`npx playwright install webkit`). CI does not run it: its timings depend on the
// machine, so it measures a change, and the README's "Page-load speed" records what it found.
//
// What it runs, from the browser inwards:
//
// - WebKit, Safari's engine, at the phone guard's iPhone size (`playwright.config.ts`).
// - A stand-in for Cloudflare's edge, an HTTP/2 server over TLS on a free port in this process,
//   with a certificate made for the run by `openssl`, which WebKit is told to accept. It adds a
//   fictional Access token to every request as Access does, compresses text with Brotli or gzip as
//   Cloudflare does, and throttles. It is the browser's only way to the app. It holds each request
//   back by half the round trip and each answer by the other half, holds each new connection's
//   first request back by two round trips more, for TCP's and TLS 1.3's handshakes, and sends every
//   answer's body through one shared downlink of the given speed, in turn and without priorities.
//   The defaults, 150 ms, 1,638.4 kbit/s down and 675 kbit/s up, are Lighthouse's mobile
//   throttling. It cannot slow the phone's processor; WebKit runs at this host's speed. The summary
//   names the HTTP versions the browser used, and the run fails unless it used HTTP/2 alone, as
//   it does with Cloudflare.
// - `vite preview`, as `npm run preview` runs it: the built Worker and its static assets in
//   workerd, with the local D1 database. The Worker's Access check stays on. This process gives
//   that Worker a fictional team domain and AUD tags, and answers its fetch of the team's signing
//   keys with the public half of a key made for the run, by wrapping the Miniflare that Cloudflare's
//   Vite plugin starts. Any other outgoing fetch from the Worker MUST fail the run. Nothing in the
//   build is changed, so no way past the check can ship.
//
// Each run is one visit to a page in a new browser profile, because Playwright's WebKit keeps no
// HTTP cache in a context made by `newContext`. A cold visit starts with an empty cache. A warm
// visit comes after one visit to the same page in the same profile, which is not timed, as when
// Terry opens the app again. The time is from the start of navigation to the html element losing
// `mdt-loading`, read in the page. A run fails if the page was shown without its
// footer, its main content or Inter, which means the 3-second fallback showed it rather than the
// reveal. The cases are interleaved, run by run, so that a slow spell on the host spreads over all
// of them. For each case it prints the median, the quartiles, the extremes, the number of requests
// that reached the edge and the bytes they carried, and when the font and the API reads started.
//
// - Every value here MUST be fictional: the team domain, the AUD tags and the email. The local
//   database MUST hold only fictional rows, such as `e2e/seed.sql`'s.
// - It prints paths, counts, sizes and times, and nothing from an answer's body.
import { execFileSync } from 'node:child_process';
import { request as httpRequest } from 'node:http';
import { createSecureServer } from 'node:http2';
import { createRequire, registerHooks } from 'node:module';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { brotliCompressSync, constants as zlibConstants, gzipSync } from 'node:zlib';
import { SignJWT, exportJWK, generateKeyPair } from 'jose';
import { flightsPath, statusPath, yearsPath } from '../src/lib/api.ts';

/** @param {string} name @param {string} fallback */
function option(name, fallback) {
	const index = process.argv.indexOf(`--${name}`);
	return index === -1 ? fallback : (process.argv[index + 1] ?? fallback);
}

const RUNS = Number(option('runs', '9'));
const JSON_FILE = option('json', '');
const LABEL = option('label', 'This build');
const RTT_MS = Number(option('rtt', '150'));
const DOWN_BITS_PER_MS = Number(option('down', '1638.4'));
const UP_BITS_PER_MS = Number(option('up', '675'));
// About eight TCP segments, so that answers sent at once share the downlink in turn.
const CHUNK_BYTES = 1460 * 8;
// What an answer's status line and headers are taken to weigh on the wire.
const HEADER_BYTES = 300;
const REVEAL_TIMEOUT_MS = 20_000;

const TEAM = 'example-team.cloudflareaccess.com';
const AUD = '0123456789abcdef'.repeat(4);
const EXPORT_AUD = 'abcdef0123456789'.repeat(4);
const EMAIL = 'traveller@example.test';
const CERTS = `https://${TEAM}/cdn-cgi/access/certs`;

/** The pages measured, and the API read each one's own load makes besides the footer's. */
const PAGES = [
	{ path: '/pace', read: yearsPath() },
	{ path: '/flights', read: flightsPath() }
];

const root = new URL('../', import.meta.url);
if (!existsSync(new URL('.cloudflare/output/v1/workers/default/bundle/index.js', root))) {
	console.error('There is no build: run npm run build first.');
	process.exit(1);
}
if (![RUNS, RTT_MS, DOWN_BITS_PER_MS, UP_BITS_PER_MS].every((n) => Number.isFinite(n) && n > 0)) {
	console.error('Each of --runs, --rtt, --down and --up MUST be a positive number.');
	process.exit(2);
}

// The key that signs the run's token, and the signing keys the Worker is given for the team.
const { publicKey, privateKey } = await generateKeyPair('RS256');
const jwk = { ...(await exportJWK(publicKey)), kid: 'run-key', alg: 'RS256', use: 'sig' };
const token = await new SignJWT({ type: 'app', sub: 'fictional-subject-0001', email: EMAIL })
	.setProtectedHeader({ alg: 'RS256', kid: 'run-key' })
	.setIssuer(`https://${TEAM}`)
	.setAudience([AUD])
	.setIssuedAt()
	.setExpirationTime('2h')
	.sign(privateKey);

// Cloudflare's Vite plugin imports Miniflare itself, so its import is pointed at a wrapper that
// passes every option through `withFictionalAccess`. Only this process sees the wrapper.
const require = createRequire(root);
const miniflareUrl = pathToFileURL(require.resolve('miniflare')).href;
/** @type {unknown} */
const miniflareModule = await import(miniflareUrl);
const MiniflareResponse = /** @type {{ Response: typeof Response }} */ (miniflareModule).Response;

/** @type {string[]} */
const strayFetches = [];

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

const { preview } = await import('vite');
const { webkit } = await import('@playwright/test');

/**
 * @typedef {{ path: string, status: number, wireBytes: number }} EdgeRequest
 * @typedef {{
 *   page: string, warm: boolean, revealMs: number, footer: boolean, main: boolean, inter: boolean,
 *   requests: number, wireBytes: number, paths: string[], starts: Record<string, number | null>,
 *   timeline: { path: string, start: number, end: number }[]
 * }} Visit
 */

/** The requests that reached the edge during the current visit. */
/** @type {EdgeRequest[]} */
let edgeLog = [];
let linkFreeAt = 0;

/** Sends `bytes` over the shared downlink, waiting for its turn and its time on the link. */
async function downlink(/** @type {number} */ bytes) {
	const now = performance.now();
	linkFreeAt = Math.max(now, linkFreeAt) + (bytes * 8) / DOWN_BITS_PER_MS;
	await sleep(linkFreeAt - now);
}

const COMPRESSIBLE = /^(text\/|application\/(json|javascript|problem\+json)|image\/svg\+xml)/;

/**
 * Compresses a body as Cloudflare's edge would for a client that accepts it.
 *
 * @param {Buffer} body
 * @param {string | undefined} type
 * @param {string} accepted
 * @returns {{ body: Buffer, encoding?: string }}
 */
function compress(body, type, accepted) {
	if (body.length === 0 || type === undefined || !COMPRESSIBLE.test(type)) return { body };
	if (/\bbr\b/.test(accepted)) {
		const params = { [zlibConstants.BROTLI_PARAM_QUALITY]: 5 };
		return { body: brotliCompressSync(body, { params }), encoding: 'br' };
	}
	if (/\bgzip\b/.test(accepted)) return { body: gzipSync(body), encoding: 'gzip' };
	return { body };
}

const app = await preview({ preview: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
const appAddress = app.httpServer.address();
if (appAddress === null || typeof appAddress === 'string') throw new Error('No preview port.');
const appPort = appAddress.port;

/**
 * Sends one request on to the preview server with the token, and reads its whole answer.
 *
 * @param {{ method: string, url: string, headers: import('node:http').IncomingHttpHeaders }} incoming
 * @param {Buffer} body
 * @returns {Promise<{ status: number, headers: import('node:http').IncomingHttpHeaders, body: Buffer }>}
 */
function forward(incoming, body) {
	/** @type {import('node:http').OutgoingHttpHeaders} */
	const headers = {};
	for (const [name, value] of Object.entries(incoming.headers)) {
		if (!name.startsWith(':')) headers[name] = value;
	}
	headers.host = String(incoming.headers[':authority'] ?? incoming.headers.host ?? '');
	headers['accept-encoding'] = 'identity';
	headers['cf-access-jwt-assertion'] = token;
	return new Promise((resolve, reject) => {
		const sent = httpRequest(
			{ host: '127.0.0.1', port: appPort, method: incoming.method, path: incoming.url, headers },
			(answer) => {
				/** @type {Buffer[]} */
				const parts = [];
				answer.on('data', (/** @type {Buffer} */ part) => parts.push(part));
				answer.on('end', () =>
					resolve({
						status: answer.statusCode ?? 502,
						headers: answer.headers,
						body: Buffer.concat(parts)
					})
				);
				answer.on('error', reject);
			}
		);
		sent.on('error', reject);
		sent.end(body);
	});
}

/** Headers that belong to one HTTP/1.1 connection, which HTTP/2 forbids in an answer. */
const HOP_BY_HOP = [
	'connection',
	'keep-alive',
	'proxy-connection',
	'transfer-encoding',
	'upgrade',
	'content-length'
];

/**
 * Answers one request as the edge would, on a phone's connection.
 *
 * @param {import('node:http2').Http2ServerRequest} incoming
 * @param {import('node:http2').Http2ServerResponse} outgoing
 * @param {Buffer} body
 * @param {number} arrived
 * @param {number} readyAt
 */
async function answer(incoming, outgoing, body, arrived, readyAt) {
	const upload = ((body.length + HEADER_BYTES) * 8) / UP_BITS_PER_MS;
	await sleep(Math.max(0, readyAt - arrived) + RTT_MS / 2 + upload);
	const answered = await forward(incoming, body);
	const accepted = String(incoming.headers['accept-encoding'] ?? '');
	const sent = compress(answered.body, answered.headers['content-type'], accepted);
	const headers = { ...answered.headers };
	for (const name of HOP_BY_HOP) delete headers[name];
	if (sent.encoding !== undefined) headers['content-encoding'] = sent.encoding;
	headers['content-length'] = String(sent.body.length);
	await sleep(RTT_MS / 2);
	await downlink(HEADER_BYTES);
	outgoing.writeHead(answered.status, headers);
	for (let offset = 0; offset < sent.body.length; offset += CHUNK_BYTES) {
		const chunk = sent.body.subarray(offset, offset + CHUNK_BYTES);
		await downlink(chunk.length);
		outgoing.write(chunk);
	}
	outgoing.end();
	edgeLog.push({
		path: incoming.url.split('?')[0],
		status: answered.status,
		wireBytes: sent.body.length + HEADER_BYTES
	});
}

// The edge speaks HTTP/2 over TLS, as Cloudflare does to Safari, with a certificate made for the
// run that the browser is told to accept.
const certDir = mkdtempSync(join(tmpdir(), 'mdt-measure-cert-'));
execFileSync(
	'openssl',
	[
		'req',
		'-x509',
		'-newkey',
		'ec',
		'-pkeyopt',
		'ec_paramgen_curve:prime256v1',
		'-nodes',
		'-days',
		'1',
		'-subj',
		'/CN=127.0.0.1',
		'-keyout',
		join(certDir, 'key.pem'),
		'-out',
		join(certDir, 'cert.pem')
	],
	{ stdio: 'ignore' }
);
const tls = {
	key: readFileSync(join(certDir, 'key.pem')),
	cert: readFileSync(join(certDir, 'cert.pem'))
};
rmSync(certDir, { recursive: true, force: true });

/** When each connection's handshake is over and its first request can go out. */
/** @type {WeakMap<object, number>} */
const connectionReadyAt = new WeakMap();
/** @type {Set<string>} */
const protocols = new Set();
const edge = createSecureServer({ ...tls, allowHTTP1: true }, (incoming, outgoing) => {
	const arrived = performance.now();
	protocols.add(`HTTP/${incoming.httpVersion}`);
	const connection = incoming.stream?.session ?? incoming.socket;
	const readyAt = connectionReadyAt.get(connection) ?? arrived;
	/** @type {Buffer[]} */
	const parts = [];
	incoming.on('data', (part) => parts.push(/** @type {Buffer} */ (part)));
	incoming.on('end', () => {
		answer(incoming, outgoing, Buffer.concat(parts), arrived, readyAt).catch(
			(/** @type {unknown} */ error) => {
				console.error('The edge could not answer a request:', error);
				outgoing.stream?.destroy();
			}
		);
	});
});
// A new connection costs two round trips, TCP's and TLS 1.3's, before its first request goes out.
edge.on('session', (session) => connectionReadyAt.set(session, performance.now() + 2 * RTT_MS));
edge.on('secureConnection', (socket) =>
	connectionReadyAt.set(socket, performance.now() + 2 * RTT_MS)
);
await new Promise((resolve) => edge.listen(0, '127.0.0.1', () => resolve(undefined)));
const edgeAddress = edge.address();
if (edgeAddress === null || typeof edgeAddress === 'string') throw new Error('No edge port.');
const origin = `https://127.0.0.1:${edgeAddress.port}`;

/**
 * Records, in the page, when the html element loses `mdt-loading`, and what was drawn by then.
 * It runs before any of the page's own scripts.
 */
function watchReveal() {
	/** @type {{ revealMs: number | null, footer: boolean, main: boolean, inter: boolean }} */
	const seen = { revealMs: null, footer: false, main: false, inter: false };
	/** @type {Record<string, unknown>} */ (/** @type {unknown} */ (window)).__mdtReveal = seen;
	let hidden = false;
	new MutationObserver(() => {
		const root = document.documentElement;
		if (root.classList.contains('mdt-loading')) {
			hidden = true;
		} else if (hidden && seen.revealMs === null) {
			seen.revealMs = performance.now();
			const footer = document.querySelector('footer')?.textContent ?? '';
			seen.footer = footer.includes('Latest backup:');
			seen.main = (document.querySelector('main')?.textContent ?? '').trim().length > 0;
			seen.inter = document.fonts.check('1em Inter');
		}
	}).observe(document, { attributes: true, attributeFilter: ['class'], subtree: true });
}

// Each run gets a persistent context in a new, empty profile folder, which is deleted after it.
const CONTEXT = {
	viewport: { width: 402, height: 874 },
	deviceScaleFactor: 3,
	isMobile: true,
	hasTouch: true,
	ignoreHTTPSErrors: true
};

/**
 * Visits a page once in `context` and returns what the page and the edge saw.
 *
 * @param {import('@playwright/test').BrowserContext} context
 * @param {{ path: string, read: string }} target
 * @param {boolean} warm
 * @returns {Promise<Visit>}
 */
async function visit(context, target, warm) {
	const page = await context.newPage();
	await page.addInitScript(watchReveal);
	edgeLog = [];
	await page.goto(`${origin}${target.path}`, { waitUntil: 'load' });
	await page.waitForFunction(
		() =>
			/** @type {{ __mdtReveal?: { revealMs: number | null } }} */ (/** @type {unknown} */ (window))
				.__mdtReveal?.revealMs != null,
		undefined,
		{ timeout: REVEAL_TIMEOUT_MS }
	);
	// The requests made after the reveal, such as the favicon's, are counted too.
	await page.waitForLoadState('networkidle');
	/** @type {[string, string][]} */
	const watched = [
		['font', '.woff2'],
		['status', statusPath()],
		['read', target.read]
	];
	const result = await page.evaluate((names) => {
		const seen = /** @type {{ __mdtReveal: Record<string, unknown> }} */ (
			/** @type {unknown} */ (window)
		).__mdtReveal;
		const entries = /** @type {PerformanceResourceTiming[]} */ (
			performance.getEntriesByType('resource')
		);
		/** @type {Record<string, number | null>} */
		const starts = {};
		for (const [name, part] of names) {
			const entry = entries.find((e) => new URL(e.name).pathname.endsWith(part));
			starts[name] = entry === undefined ? null : Math.round(entry.startTime);
		}
		const timeline = entries.map((e) => ({
			path: new URL(e.name).pathname,
			start: Math.round(e.startTime),
			end: Math.round(e.responseEnd)
		}));
		const navigation = /** @type {PerformanceNavigationTiming | undefined} */ (
			performance.getEntriesByType('navigation')[0]
		);
		if (navigation !== undefined) {
			timeline.unshift({ path: 'document', start: 0, end: Math.round(navigation.responseEnd) });
		}
		return { seen, starts, timeline };
	}, watched);
	await page.close();
	const seen = /** @type {{ revealMs: number, footer: boolean, main: boolean, inter: boolean }} */ (
		result.seen
	);
	return {
		page: target.path,
		warm,
		revealMs: Math.round(seen.revealMs),
		footer: seen.footer,
		main: seen.main,
		inter: seen.inter,
		requests: edgeLog.length,
		wireBytes: edgeLog.reduce((sum, r) => sum + r.wireBytes, 0),
		paths: edgeLog.map((r) => `${r.status} ${r.path}`),
		starts: result.starts,
		timeline: result.timeline
	};
}

/** @param {number[]} values @param {number} q */
function quantile(values, q) {
	const sorted = [...values].sort((a, b) => a - b);
	const at = (sorted.length - 1) * q;
	const low = Math.floor(at);
	const high = Math.ceil(at);
	return Math.round(sorted[low] + (sorted[high] - sorted[low]) * (at - low));
}

/** @param {(number | null)[]} values */
function medianOrDash(values) {
	const present = values.filter((v) => v !== null);
	return present.length === 0 ? '-' : String(quantile(present, 0.5));
}

/** @type {Visit[]} */
const visits = [];
let failed = false;
try {
	// The seed MUST be in the database the Worker reads, or the pages would be timed without data.
	const seeded = await fetch(`http://127.0.0.1:${appPort}${flightsPath()}`, {
		headers: { accept: 'application/json', 'cf-access-jwt-assertion': token }
	});
	const flights = /** @type {unknown} */ (await seeded.json());
	if (seeded.status !== 200 || !Array.isArray(flights) || flights.length === 0) {
		throw new Error(
			`The flight list answered ${seeded.status} with no flights: run npm run db:migrate:local and npm run e2e:seed.`
		);
	}

	for (let run = 1; run <= RUNS; run += 1) {
		for (const warm of [false, true]) {
			for (const target of PAGES) {
				const profile = mkdtempSync(join(tmpdir(), 'mdt-measure-'));
				const context = await webkit.launchPersistentContext(profile, CONTEXT);
				try {
					if (warm) await visit(context, target, false);
					const result = await visit(context, target, warm);
					visits.push(result);
					const missing = [
						result.footer ? '' : 'its footer',
						result.main ? '' : 'its main content',
						result.inter ? '' : 'Inter'
					].filter((part) => part !== '');
					if (missing.length > 0) {
						failed = true;
						console.error(
							`Run ${run}, ${target.path} ${warm ? 'warm' : 'cold'}: shown at ${result.revealMs} ms without ${missing.join(', ')}.`
						);
					}
				} finally {
					await context.close();
					rmSync(profile, { recursive: true, force: true });
				}
			}
		}
		console.log(`Run ${run} of ${RUNS} done.`);
	}
} catch (error) {
	failed = true;
	console.error('The measurement could not run:', error);
} finally {
	await new Promise((resolve) => edge.close(() => resolve(undefined)));
	await app.close();
}

if ([...protocols].some((protocol) => protocol !== 'HTTP/2.0')) {
	failed = true;
	console.error(`The browser did not use HTTP/2 alone: ${[...protocols].join(', ')}.`);
}
if (strayFetches.length > 0) {
	failed = true;
	console.error(`The Worker fetched something other than the certs: ${strayFetches.join(', ')}.`);
}

const summary = [];
console.log(
	`\n${LABEL}: ${RUNS} runs a case, ${RTT_MS} ms round trip, ${DOWN_BITS_PER_MS} kbit/s down, ${UP_BITS_PER_MS} kbit/s up, over ${[...protocols].join(' and ')}.`
);
console.log(
	'Case            Median        Q1-Q3       Min-max  Requests  KB on wire  Font  Status  Read'
);
for (const warm of [false, true]) {
	for (const target of PAGES) {
		const own = visits.filter((v) => v.page === target.path && v.warm === warm);
		if (own.length === 0) continue;
		const times = own.map((v) => v.revealMs);
		const row = {
			case: `${target.path} ${warm ? 'warm' : 'cold'}`,
			median: quantile(times, 0.5),
			q1: quantile(times, 0.25),
			q3: quantile(times, 0.75),
			min: Math.min(...times),
			max: Math.max(...times),
			requests: quantile(
				own.map((v) => v.requests),
				0.5
			),
			kilobytes: Math.round(
				quantile(
					own.map((v) => v.wireBytes),
					0.5
				) / 1024
			),
			fontStart: medianOrDash(own.map((v) => v.starts.font)),
			statusStart: medianOrDash(own.map((v) => v.starts.status)),
			readStart: medianOrDash(own.map((v) => v.starts.read))
		};
		summary.push(row);
		console.log(
			[
				row.case.padEnd(15),
				`${row.median} ms`.padStart(7),
				`${row.q1}-${row.q3} ms`.padStart(13),
				`${row.min}-${row.max} ms`.padStart(13),
				String(row.requests).padStart(9),
				String(row.kilobytes).padStart(11),
				row.fontStart.padStart(5),
				row.statusStart.padStart(7),
				row.readStart.padStart(5)
			].join(' ')
		);
	}
}
console.log('Font, Status and Read are the median times, in ms, at which each request started.');

if (JSON_FILE !== '') {
	const settings = { rttMs: RTT_MS, downKbps: DOWN_BITS_PER_MS, upKbps: UP_BITS_PER_MS };
	const report = { label: LABEL, runs: RUNS, ...settings, summary, visits };
	writeFileSync(JSON_FILE, `${JSON.stringify(report, null, '\t')}\n`);
}
process.exit(failed ? 1 : 0);
