// Wraps the adapter so that the built app shell starts the root error page's module and its
// stylesheet with the rest of the app's code, instead of later (card #120).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// With server-side rendering off, SvelteKit's shell already preloads the entry, the root layout, the
// page and their stylesheets. It leaves out the root error page, `nodes[1]`, which SvelteKit's
// client loads beside the root layout before it runs any load: its module, and since the error page
// has scoped styles, its stylesheet, which the client waits for too. So every first visit's API
// reads waited for both, discovered only once the client was running. scripts/measure-page-load.js
// measured that preloading the module alone or the stylesheet alone saves nothing, and both
// together do, and that a preload of the Inter file made the page slower (README, "Page-load
// speed").
//
// The files' names carry the build's hash, so src/app.html cannot spell them out. It holds only the
// marker `SHELL_PRELOADS_MARKER`, which MUST appear in it once, after the scheme script and before
// SvelteKit's head placeholder (`shell-preloads.spec.ts` checks both). After the adapter has written
// the Worker, this wrapper replaces the marker in the built Worker's copy of the shell with a
// `modulepreload` link for the module and a `preload` link as a style for each stylesheet. A
// stylesheet MUST NOT be linked with `rel="stylesheet"`, which would change the cascade.
//
//   1. It reads the files from SvelteKit's own record of the built error node, `server/nodes/1.js`
//      in the Worker's bundle. The record MUST be node 1's, the first of its `imports` MUST be node
//      1's own module under the configured `appDir`, and each of its `stylesheets` MUST be a built
//      stylesheet under it, or the build fails. A record that lists no stylesheet preloads the
//      module alone. Each file MUST exist among the built client files.
//   2. The links' hrefs are absolute, from the site root, because the template is the same for
//      every page while SvelteKit's own links are relative to each page. So SvelteKit's
//      `paths.base` and `paths.assets` MUST stay empty, or the build fails.
//   3. The marker MUST appear exactly once in the bundle's server code, or the build fails.
//   4. The marker MUST NOT sit inside an HTML comment, or a `<script>`, `<style>`, `<template>`,
//      `<noscript>`, `<title>` or `<textarea>` element, that is still open before it in the built
//      shell, or the build fails, because the browser would not load the links. Comments do not
//      nest, so an unclosed comment above the marker closes at the marker under `npm run dev` and
//      works there, while in the build it hides the links and the whole of SvelteKit's head.
//
// Under `npm run dev` the marker stays an HTML comment and nothing is preloaded. Each link names a
// built file and carries no personal data. A failure fails the build and removes the Worker's
// entry, so that a shell without its preloads, or with a wrong one, cannot be deployed.
// scripts/check-built-shell-preload.js checks the served shell of every page in CI, and that the
// client uses each preloaded stylesheet on every visit.

import { existsSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Adapter } from '@sveltejs/kit';
import { WORKER_DIR } from './scheduled-adapter.ts';
import { scanHidden } from './shell-preload-verdict.js';

/** The comment in src/app.html that the built shell's preload links replace. */
export const SHELL_PRELOADS_MARKER = '<!-- mdt-shell-preloads -->';

/** The SvelteKit settings the links depend on. */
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
			"The shell's preload links are hrefs from the site root, so SvelteKit's paths.base and paths.assets MUST stay empty."
		);
	}
}

/**
 * Returns the error node's own module from SvelteKit's record of the built node 1, and throws
 * unless the record is node 1's and the first of its imports is node 1's own module.
 */
export function errorNodeModule(record: NodeRecord, appDir: string): string {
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

/** SvelteKit's record of a built node, as `server/nodes/<n>.js` exports it. */
export interface NodeRecord {
	index?: unknown;
	imports?: unknown;
	stylesheets?: unknown;
}

/**
 * Returns the stylesheets in SvelteKit's record of the built error node, which may be none, and
 * throws unless the record lists them and each is a built stylesheet under `appDir`.
 */
export function errorNodeStylesheets(record: NodeRecord, appDir: string): string[] {
	if (!Array.isArray(record.stylesheets)) {
		throw new Error("SvelteKit's record of the error node has no list of stylesheets.");
	}
	const escaped = appDir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	const builtStylesheet = new RegExp(`^${escaped}/immutable/assets/[A-Za-z0-9._-]+\\.css$`);
	return (record.stylesheets as unknown[]).map((stylesheet) => {
		if (typeof stylesheet !== 'string' || !builtStylesheet.test(stylesheet)) {
			throw new Error(
				"A stylesheet in SvelteKit's record of the error node is not a built stylesheet."
			);
		}
		return stylesheet;
	});
}

/** A file the shell preloads: a module, or a stylesheet. */
export interface ShellPreload {
	file: string;
	as: 'script' | 'style';
}

/** The files the shell preloads, from SvelteKit's record of the built error node. */
export function shellPreloads(record: NodeRecord, appDir: string): ShellPreload[] {
	return [
		{ file: errorNodeModule(record, appDir), as: 'script' },
		...errorNodeStylesheets(record, appDir).map((file) => ({ file, as: 'style' as const }))
	];
}

/** The link that preloads one file: a `modulepreload`, or a `preload` as a style. */
export function preloadLink({ file, as }: ShellPreload): string {
	return as === 'script'
		? `<link rel="modulepreload" href="/${file}" />`
		: `<link rel="preload" as="style" href="/${file}" />`;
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
	const { open } = scanHidden(shellBeforeMarker(code));
	if (open !== null) {
		const where = open === 'comment' ? 'an HTML comment' : `a <${open}> element`;
		throw new Error(
			`The shell's preload marker sits inside ${where} left open before it, so the browser would not load the links.`
		);
	}
	// The links are escaped as the inside of a double-quoted string literal, which is how the
	// built code holds the shell.
	return parts.join(JSON.stringify(links).slice(1, -1));
}

/** Where SvelteKit's built code starts the shell: `app: ({ head, body, ... }) => "`. */
const APP_TEMPLATE = /\bapp:\s*\(\{[^}]*\}\)\s*=>\s*"/g;

/** The text of a JavaScript string literal's body, with its escapes read. */
function decodeLiteral(body: string): string {
	const simple: Record<string, string> = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', v: '\v' };
	return body.replace(
		/\\(u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|0(?![0-9])|\r\n|[\s\S])/g,
		(_, escape: string) => {
			if (escape.startsWith('u{')) return String.fromCodePoint(parseInt(escape.slice(2, -1), 16));
			if (/^(u....|x..)$/.test(escape)) return String.fromCharCode(parseInt(escape.slice(1), 16));
			if (escape === '0') return '\0';
			// A backslash before a line break continues the literal on the next line.
			if (/^(\r\n|[\n\r\u2028\u2029])$/.test(escape)) return '';
			return simple[escape] ?? escape;
		}
	);
}

/**
 * The built shell's HTML from its start to the marker, read from the built code, where the shell
 * is double-quoted string literals joined with SvelteKit's placeholders, such as `" + head + "`.
 * The placeholders are left out. It throws when the code does not hold one shell before the
 * marker, or when anything but literals and placeholders comes between the shell's start and the
 * marker.
 */
export function shellBeforeMarker(code: string): string {
	const before = code.slice(0, code.indexOf(SHELL_PRELOADS_MARKER));
	const starts = [...before.matchAll(APP_TEMPLATE)];
	if (starts.length !== 1) {
		throw new Error(
			`The built server code holds ${starts.length} app shells before the preload marker, not one.`
		);
	}
	const expression = `${before.slice(starts[0].index + starts[0][0].length - 1)}"`;
	const literal = /"((?:[^"\\]|\\[\s\S])*)"/g;
	let shell = '';
	let end = 0;
	for (const match of expression.matchAll(literal)) {
		const between = expression.slice(end, match.index);
		if (end > 0 ? !/^\s*\+\s*[A-Za-z_$][\w$]*\s*\+\s*$/.test(between) : between !== '') {
			throw new Error('The built shell before the preload marker could not be read.');
		}
		shell += decodeLiteral(match[1]);
		end = match.index + match[0].length;
	}
	if (end !== expression.length) {
		throw new Error('The built shell before the preload marker could not be read.');
	}
	return shell;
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
export async function errorNodeRecord(workerDir: string): Promise<NodeRecord> {
	const path = join(workerDir, 'bundle', 'server', 'nodes', '1.js');
	return (await import(pathToFileURL(path).href)) as NodeRecord;
}

/**
 * Adds the preload links to the built shell in the Worker in `workerDir`, and returns the files
 * they preload.
 */
export async function addShellPreloads(
	workerDir: string,
	config: ShellPreloadConfig = DEFAULT_CONFIG
): Promise<ShellPreload[]> {
	checkPaths(config.paths);
	const serverDir = join(workerDir, 'bundle', 'server');
	const preloads = shellPreloads(await errorNodeRecord(workerDir), config.appDir);
	for (const { file } of preloads) {
		if (!existsSync(join(workerDir, 'assets', file))) {
			throw new Error(`${file} is not among the built client files.`);
		}
	}
	const holders = scripts(serverDir).filter((path) =>
		readFileSync(path, 'utf8').includes(SHELL_PRELOADS_MARKER)
	);
	if (holders.length !== 1) {
		throw new Error(
			`${holders.length} built server files hold the shell's preload marker, not one.`
		);
	}
	const links = preloads.map(preloadLink).join('\n\t\t');
	writeFileSync(holders[0], insertPreloads(readFileSync(holders[0], 'utf8'), links));
	return preloads;
}

/** Wraps the adapter so that the built shell preloads the error node's module and stylesheets. */
export function withShellPreloads(adapter: Adapter, options: { root: string }): Adapter {
	return {
		...adapter,
		async adapt(builder) {
			const workerDir = resolve(options.root, WORKER_DIR);
			await adapter.adapt(builder);
			try {
				const { appDir, paths } = builder.config;
				const preloads = await addShellPreloads(workerDir, { appDir, paths });
				const files = preloads.map(({ file }) => file).join(' and ');
				builder.log.minor(`Preloaded the error node's ${files} from the shell.`);
			} catch (error) {
				// Leave no entry behind, so that a failed build's output cannot be deployed by hand.
				rmSync(join(workerDir, 'bundle', 'index.js'), { force: true });
				throw error;
			}
		}
	};
}
