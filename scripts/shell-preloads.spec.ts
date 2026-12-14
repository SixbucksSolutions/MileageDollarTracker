import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
	addShellPreloads,
	errorNodeModule,
	insertPreloads,
	preloadLink,
	SHELL_PRELOADS_MARKER
} from './shell-preloads.ts';

const ERROR_NODE = '_app/immutable/nodes/1.AbCd1234.js';
const errorPage = { imports: [ERROR_NODE, '_app/immutable/chunks/Shared.js'] };

/** A shell as the built server code holds it: a double-quoted JavaScript string literal. */
const builtCode = `const app = () => ${JSON.stringify(
	`<head>\n\t\t<script>var a = 1;</script>\n\t\t${SHELL_PRELOADS_MARKER}\n\t\t%HEAD%\n</head>`
)};\n`;

const dirs: string[] = [];

afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** Makes a Worker output directory holding the given files. */
function workerDir(files: Record<string, string>): string {
	const dir = mkdtempSync(join(tmpdir(), 'shell-preloads-'));
	dirs.push(dir);
	for (const [path, text] of Object.entries(files)) {
		mkdirSync(dirname(join(dir, path)), { recursive: true });
		writeFileSync(join(dir, path), text);
	}
	return dir;
}

describe('src/app.html', () => {
	const html = readFileSync(new URL('../src/app.html', import.meta.url), 'utf8');

	it('holds the marker once, after the scheme script and before the head placeholder', () => {
		const head = html.indexOf('%sveltekit.head%');
		const marker = html.indexOf(SHELL_PRELOADS_MARKER);
		expect(html.split(SHELL_PRELOADS_MARKER)).toHaveLength(2);
		expect(marker).toBeGreaterThan(html.lastIndexOf('</script>', head));
		expect(marker).toBeLessThan(head);
	});
});

describe('the module the shell preloads', () => {
	it("is the error node's own module, the first of its imports", () => {
		expect(errorNodeModule(errorPage)).toBe(ERROR_NODE);
	});

	it('is refused when the record names no module, or a path outside the built modules', () => {
		expect(() => errorNodeModule({})).toThrow(/error node/);
		expect(() => errorNodeModule({ imports: [] })).toThrow(/error node/);
		expect(() => errorNodeModule({ imports: ['https://example.test/x.js'] })).toThrow(/error node/);
		expect(() => errorNodeModule({ imports: ['_app/immutable/assets/x.css'] })).toThrow(
			/error node/
		);
	});
});

describe('the link', () => {
	it('is a modulepreload from the site root', () => {
		expect(preloadLink(ERROR_NODE)).toBe(`<link rel="modulepreload" href="/${ERROR_NODE}" />`);
	});

	it("takes the marker's place in the built shell, escaped as its string literal", () => {
		const code = insertPreloads(builtCode, preloadLink(ERROR_NODE));
		expect(code).not.toContain(SHELL_PRELOADS_MARKER);
		const shell = JSON.parse(/= \(\) => (".*");/.exec(code)?.[1] ?? '""') as string;
		expect(shell).toContain(`</script>\n\t\t${preloadLink(ERROR_NODE)}\n\t\t%HEAD%`);
	});

	it('is refused for code that holds the marker twice or not at all', () => {
		expect(() => insertPreloads('const app = "";', 'x')).toThrow(/0 times/);
		const twice = `${SHELL_PRELOADS_MARKER}${SHELL_PRELOADS_MARKER}`;
		expect(() => insertPreloads(twice, 'x')).toThrow(/2 times/);
	});
});

describe('addShellPreloads', () => {
	const built: Record<string, string> = {
		'bundle/server/nodes/1.js': `export const imports = ${JSON.stringify(errorPage.imports)};\n`,
		'bundle/server/chunks/internal.js': builtCode,
		'bundle/server/index.js': 'export const server = 1;\n',
		[`assets/${ERROR_NODE}`]: ''
	};

	it('writes the link into the one built file that holds the marker', async () => {
		const dir = workerDir(built);
		await expect(addShellPreloads(dir)).resolves.toBe(ERROR_NODE);
		const code = readFileSync(join(dir, 'bundle/server/chunks/internal.js'), 'utf8');
		expect(code).toContain(`<link rel=\\"modulepreload\\" href=\\"/${ERROR_NODE}\\" />`);
		expect(code).not.toContain(SHELL_PRELOADS_MARKER);
	});

	it('fails when the module was not built', async () => {
		const missing = { ...built };
		delete missing[`assets/${ERROR_NODE}`];
		await expect(addShellPreloads(workerDir(missing))).rejects.toThrow(/not among/);
	});

	it('fails when no built file, or more than one, holds the marker', async () => {
		const none = { ...built, 'bundle/server/chunks/internal.js': 'export {};\n' };
		await expect(addShellPreloads(workerDir(none))).rejects.toThrow(/0 built server files/);
		const two = { ...built, 'bundle/server/chunks/other.js': builtCode };
		await expect(addShellPreloads(workerDir(two))).rejects.toThrow(/2 built server files/);
	});
});
