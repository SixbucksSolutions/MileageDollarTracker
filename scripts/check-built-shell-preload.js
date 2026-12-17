// Checks that the built Worker's shell preloads the root error page's files on every page
// (card #120).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// Usage: node scripts/check-built-shell-preload.js, after `npm run build`.
//
// scripts/shell-preloads.ts writes the preload links into the built Worker's copy of the shell,
// and fails the build when it cannot. This check runs the built Worker as `npm run preview` does,
// in workerd with its Access check on, and asks it for every page in scripts/page-paths.js, an
// unknown route and a year's old address, which MUST answer 404, a year's address, and a flight
// that does not exist. The files it expects are
// the ones scripts/shell-preloads.ts chooses from SvelteKit's record of the built error node. With
// scripts/shell-preload-verdict.js:
//
// - Each shell MUST carry each file's link exactly once, outside any comment, script, style or
//   other element whose content the browser does not read as markup, and each href MUST answer
//   200 with the type of what it preloads.
// - The preloaded stylesheets MUST be exactly the ones that the client entry each shell loads
//   brings in with the error node's module: none left out, so that the saving cannot be lost
//   unseen, and none extra, so that an unused preload cannot ship.
// - It sends a fictional Access token from scripts/fictional-access-preview.js, reads no secret,
//   and takes a free port. Any outgoing fetch from the Worker other than the fictional team's
//   certs MUST fail it.
// - It prints only paths, statuses and counts, and nothing else from a page.
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PATHS } from './page-paths.js';
import {
	clientEntries,
	judgeAsset,
	judgeShell,
	judgeEntryStylesheets,
	times
} from './shell-preload-verdict.js';
import {
	DEFAULT_CONFIG,
	errorNodeModule,
	errorNodeRecord,
	shellPreloads
} from './shell-preloads.ts';
import { WORKER_DIR } from './scheduled-adapter.ts';
// It MUST come before anything that imports Vite, so that its hook sees the plugin's import.
import { hasBuild, startPreview, strayFetches, token } from './fictional-access-preview.js';

/** The pages, with the status each one's shell MUST answer. */
const TARGETS = [
	...PATHS.map((path) => ({ path, status: 200 })),
	{ path: '/no-such-page', status: 404 },
	// A year's own address, and the old one, which src/hooks.ts refuses (card #160).
	{ path: '/years/2099', status: 200 },
	{ path: '/years?year=2099', status: 404 },
	// With server-side rendering off, a missing flight's page is the shell, and the page shows the
	// 404 after its read.
	{ path: '/flights/00000000-0000-4000-8000-000000000001', status: 200 }
];

if (!hasBuild()) {
	console.error('There is no build: run npm run build first.');
	process.exit(1);
}

const workerDir = join(fileURLToPath(new URL('../', import.meta.url)), WORKER_DIR);
const record = await errorNodeRecord(workerDir);
const module = `/${errorNodeModule(record, DEFAULT_CONFIG.appDir)}`;
const expected = shellPreloads(record, DEFAULT_CONFIG.appDir).map(({ file, as }) => ({
	href: `/${file}`,
	as
}));
const stylesheets = expected.filter(({ as }) => as === 'style').map(({ href }) => href);

/** @type {string[]} */
const reasons = [];
const app = await startPreview();
try {
	const headers = { 'cf-access-jwt-assertion': token };
	const get = (/** @type {string} */ href) =>
		fetch(`http://127.0.0.1:${app.port}${href}`, { headers });
	/** @type {Map<string, 'script' | 'style'>} */
	const rootLinks = new Map(expected.map(({ href, as }) => [href, as]));
	/** @type {Map<string, string>} */
	const entries = new Map();
	for (const target of TARGETS) {
		const answer = await get(target.path);
		const html = await answer.text();
		const verdict = judgeShell({
			path: target.path,
			status: answer.status,
			expectedStatus: target.status,
			html,
			expected
		});
		const counts = expected.map(({ href }, i) => `${href} ${times(verdict.counts[i])}`);
		console.log(`${target.path}: ${answer.status}, preloads ${counts.join(', ')}.`);
		reasons.push(...verdict.reasons);
		for (const { href, as } of verdict.rootLinks) rootLinks.set(href, as);
		const found = clientEntries(target.path, html);
		if (found.length !== 1) {
			reasons.push(`${target.path} loads ${found.length} client entries, not one.`);
			continue;
		}
		const entry = found[0];
		if (!entries.has(entry)) {
			const loaded = await get(entry);
			entries.set(entry, loaded.status === 200 ? await loaded.text() : '');
		}
		const code = entries.get(entry) ?? '';
		const reason = judgeEntryStylesheets({ entry, code, module, preloaded: stylesheets });
		if (reason !== null) reasons.push(`${target.path}: ${reason}`);
	}
	for (const [href, as] of rootLinks) {
		const answer = await get(href);
		await answer.arrayBuffer();
		const type = answer.headers.get('content-type');
		console.log(`${href}: ${answer.status}, ${type ?? 'no type'}.`);
		const reason = judgeAsset({ href, as, status: answer.status, type });
		if (reason !== null) reasons.push(reason);
	}
} finally {
	await app.close();
}
if (strayFetches.length > 0) {
	reasons.push(`The Worker fetched something other than the certs: ${strayFetches.join(', ')}.`);
}

if (reasons.length > 0) {
	for (const reason of reasons) console.error(reason);
	console.error(`The built shell's preload check failed: ${reasons.length} problems.`);
	process.exit(1);
}
console.log(
	`Every one of ${TARGETS.length} shells preloads ${expected.map(({ href }) => href).join(' and ')} once, and each answers.`
);
