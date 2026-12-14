// Wraps the adapter so that the built app shell starts the root error page's module with the rest
// of the app's code, instead of one round trip later (card #120).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// With server-side rendering off, SvelteKit's shell already preloads the entry, the root layout, the
// page and their stylesheets. It leaves out the root error page's module, `nodes[1]`, which
// SvelteKit's client imports beside the root layout before it runs any load, so every first visit's
// API reads waited one round trip more for it. scripts/measure-page-load.js measured the gain, and
// that a preload of the Inter file made the page slower (README, "Page-load speed").
//
// The module's name carries the build's hash, so src/app.html cannot spell it out. It holds only the
// marker `SHELL_PRELOADS_MARKER`, which MUST appear in it once, after the scheme script and before
// SvelteKit's head placeholder (`shell-preloads.spec.ts` checks both). After the adapter has written
// the Worker, this wrapper replaces the marker in the built Worker's copy of the shell with a
// `modulepreload` link:
//
//   1. It reads the module's name from SvelteKit's own record of the built error node,
//      `server/nodes/1.js` in the Worker's bundle. The record MUST be node 1's, and the first of its
//      `imports` MUST be node 1's own module under the configured `appDir`, or the build fails. The
//      file MUST exist among the built client files.
//   2. The link's href is absolute, from the site root, because the template is the same for every
//      page while SvelteKit's own links are relative to each page. So SvelteKit's `paths.base` and
//      `paths.assets` MUST stay empty, or the build fails.
//   3. The marker MUST appear exactly once in the bundle's server code, or the build fails.
//
// Under `npm run dev` the marker stays an HTML comment and nothing is preloaded. The link names a
// built file and carries no personal data. A failure fails the build and removes the Worker's
// entry, so that a shell without its preload, or with a wrong one, cannot be deployed.
// scripts/check-built-shell-preload.js checks the served shell of every page in CI.

import { existsSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Adapter } from '@sveltejs/kit';
import { WORKER_DIR } from './scheduled-adapter.ts';

/** The comment in src/app.html that the built shell's preload link replaces. */
export const SHELL_PRELOADS_MARKER = '<!-- mdt-shell-preloads -->';

/** The SvelteKit settings the link depends on. */
export interface ShellPreloadConfig {
	appDir: string;
	paths: { base: string; assets: string };
}

/** SvelteKit's defaults, which this app uses. */
export const DEFAULT_CONFIG: ShellPreloadConfig = {
	appDir: '_app',
	paths: { base: '', assets: '' }
};

/** Throws unless the site's paths let an href from the site root reach the built client files. */
export function checkPaths(paths: { base: string; assets: string }): void {
	if (paths.base !== '' || paths.assets !== '') {
		throw new Error(
			"The shell's preload link is an href from the site root, so SvelteKit's paths.base and paths.assets MUST stay empty."
		);
	}
}

/**
 * Returns the error node's own module from SvelteKit's record of the built node 1, and throws
 * unless the record is node 1's and the first of its imports is node 1's own module.
 */
export function errorNodeModule(
	record: { index?: unknown; imports?: unknown },
	appDir: string
): string {
	if (record.index !== 1) {
		throw new Error("SvelteKit's record of the error node is not node 1's.");
	}
	const imports = Array.isArray(record.imports) ? (record.imports as unknown[]) : [];
	const module = imports[0];
	const escaped = appDir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	const ownModule = new RegExp(`^${escaped}/immutable/nodes/1\\.[A-Za-z0-9_-]+\\.js$`);
	if (typeof module !== 'string' || !ownModule.test(module)) {
		throw new Error(
			"The first module in SvelteKit's record of the error node is not node 1's own module."
		);
	}
	return module;
}

/** The link that takes the marker's place. */
export function preloadLink(module: string): string {
	return `<link rel="modulepreload" href="/${module}" />`;
}

/**
 * Replaces the marker in one built server file's code, where the shell is a JavaScript string
 * literal, and returns the new code. It throws unless the marker appears exactly once.
 */
export function insertPreloads(code: string, links: string): string {
	const parts = code.split(SHELL_PRELOADS_MARKER);
	if (parts.length !== 2) {
		throw new Error(
			`The shell's preload marker appears ${parts.length - 1} times in the built server code, not once.`
		);
	}
	// The links are escaped as the inside of a double-quoted string literal, which is how the
	// built code holds the shell.
	return parts.join(JSON.stringify(links).slice(1, -1));
}

/** Every `.js` file under `dir`, recursively. */
function scripts(dir: string): string[] {
	return readdirSync(dir).flatMap((name) => {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) return scripts(path);
		return name.endsWith('.js') ? [path] : [];
	});
}

/** Reads SvelteKit's record of the built error node in the Worker in `workerDir`. */
export async function errorNodeRecord(
	workerDir: string
): Promise<{ index?: unknown; imports?: unknown }> {
	const path = join(workerDir, 'bundle', 'server', 'nodes', '1.js');
	return (await import(pathToFileURL(path).href)) as { index?: unknown; imports?: unknown };
}

/** Adds the preload link to the built shell in the Worker in `workerDir`, and returns its module. */
export async function addShellPreloads(
	workerDir: string,
	config: ShellPreloadConfig = DEFAULT_CONFIG
): Promise<string> {
	checkPaths(config.paths);
	const serverDir = join(workerDir, 'bundle', 'server');
	const module = errorNodeModule(await errorNodeRecord(workerDir), config.appDir);
	if (!existsSync(join(workerDir, 'assets', module))) {
		throw new Error(`${module} is not among the built client files.`);
	}
	const holders = scripts(serverDir).filter((path) =>
		readFileSync(path, 'utf8').includes(SHELL_PRELOADS_MARKER)
	);
	if (holders.length !== 1) {
		throw new Error(
			`${holders.length} built server files hold the shell's preload marker, not one.`
		);
	}
	writeFileSync(holders[0], insertPreloads(readFileSync(holders[0], 'utf8'), preloadLink(module)));
	return module;
}

/** Wraps the adapter so that the built shell preloads the error node's module. */
export function withShellPreloads(adapter: Adapter, options: { root: string }): Adapter {
	return {
		...adapter,
		async adapt(builder) {
			const workerDir = resolve(options.root, WORKER_DIR);
			await adapter.adapt(builder);
			try {
				const { appDir, paths } = builder.config;
				const module = await addShellPreloads(workerDir, { appDir, paths });
				builder.log.minor(`Preloaded the error node's module, ${module}, from the shell.`);
			} catch (error) {
				// Leave no entry behind, so that a failed build's output cannot be deployed by hand.
				rmSync(join(workerDir, 'bundle', 'index.js'), { force: true });
				throw error;
			}
		}
	};
}
