// Checks that the built Worker's shell preloads the root error page's module on every page
// (card #120).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// Usage: node scripts/check-built-shell-preload.js, after `npm run build`.
//
// scripts/shell-preloads.ts writes the preload link into the built Worker's copy of the shell, and
// fails the build when it cannot. This check runs the built Worker as `npm run preview` does, in
// workerd with its Access check on, and asks it for every page in scripts/page-paths.js, an unknown
// route, which MUST answer 404, and a flight that does not exist. Each shell MUST carry the link
// exactly once, outside any comment, script or style, and its href MUST answer 200 with a
// JavaScript type (scripts/shell-preload-verdict.js).
// The expected module is read from SvelteKit's record of the built error node.
//
// - It sends a fictional Access token from scripts/fictional-access-preview.js, reads no secret,
//   and takes a free port. Any outgoing fetch from the Worker other than the fictional team's
//   certs MUST fail it.
// - It prints only paths, statuses and counts, and nothing else from a page.
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PATHS } from './page-paths.js';
import { judgeModule, judgeShell, times } from './shell-preload-verdict.js';
import { DEFAULT_CONFIG, errorNodeModule, errorNodeRecord } from './shell-preloads.ts';
import { WORKER_DIR } from './scheduled-adapter.ts';
// It MUST come before anything that imports Vite, so that its hook sees the plugin's import.
import { hasBuild, startPreview, strayFetches, token } from './fictional-access-preview.js';

/** The pages, with the status each one's shell MUST answer. */
const TARGETS = [
	...PATHS.map((path) => ({ path, status: 200 })),
	{ path: '/no-such-page', status: 404 },
	// With server-side rendering off, a missing flight's page is the shell, and the page shows the
	// 404 after its read.
	{ path: '/flights/00000000-0000-4000-8000-000000000001', status: 200 }
];

if (!hasBuild()) {
	console.error('There is no build: run npm run build first.');
	process.exit(1);
}

const workerDir = join(fileURLToPath(new URL('../', import.meta.url)), WORKER_DIR);
const expected = `/${errorNodeModule(await errorNodeRecord(workerDir), DEFAULT_CONFIG.appDir)}`;

/** @type {string[]} */
const reasons = [];
const app = await startPreview();
try {
	const headers = { 'cf-access-jwt-assertion': token };
	/** @type {Set<string>} */
	const rootHrefs = new Set([expected]);
	for (const target of TARGETS) {
		const answer = await fetch(`http://127.0.0.1:${app.port}${target.path}`, { headers });
		const verdict = judgeShell({
			path: target.path,
			status: answer.status,
			expectedStatus: target.status,
			html: await answer.text(),
			expected
		});
		console.log(`${target.path}: ${answer.status}, error node preloaded ${times(verdict.count)}.`);
		reasons.push(...verdict.reasons);
		for (const href of verdict.rootHrefs) rootHrefs.add(href);
	}
	for (const href of rootHrefs) {
		const answer = await fetch(`http://127.0.0.1:${app.port}${href}`, { headers });
		await answer.arrayBuffer();
		const type = answer.headers.get('content-type');
		console.log(`${href}: ${answer.status}, ${type ?? 'no type'}.`);
		const reason = judgeModule({ href, status: answer.status, type });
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
console.log(`Every one of ${TARGETS.length} shells preloads ${expected} once, and it answers.`);
