import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { Adapter, Builder } from '@sveltejs/kit';
import { afterEach, describe, expect, it } from 'vitest';
import {
	addShellPreloads,
	checkPaths,
	errorNodeModule,
	errorNodeStylesheets,
	insertPreloads,
	preloadLink,
	shellBeforeMarker,
	shellPreloads,
	SHELL_PRELOADS_MARKER,
	withShellPreloads
} from './shell-preloads.ts';
import { WORKER_DIR } from './scheduled-adapter.ts';

const ERROR_NODE = '_app/immutable/nodes/1.AbCd1234.js';
const ERROR_STYLES = '_app/immutable/assets/1.EfGh5678.css';
const errorPage = {
	index: 1,
	imports: [ERROR_NODE, '_app/immutable/chunks/Shared.js'],
	stylesheets: [ERROR_STYLES]
};
const MODULE = { file: ERROR_NODE, as: 'script' as const };
const STYLE = { file: ERROR_STYLES, as: 'style' as const };

/** SvelteKit's record of the built error node, as `server/nodes/1.js`. */
const recordFile = (record: Record<string, unknown> = errorPage) =>
	Object.entries(record)
		.map(([name, value]) => `export const ${name} = ${JSON.stringify(value)};\n`)
		.join('');

/**
 * Built server code holding a shell as SvelteKit's does: double-quoted string literals joined with
 * its placeholders, after `app: ({ ... }) =>`.
 */
function codeFor(beforeMarker: string, afterMarker = '\n\t\t'): string {
	const literal = (text: string) => JSON.stringify(text);
	return `const options = {\n\ttemplates: {\n\t\tapp: ({ head, body, assets, nonce, env }) => ${literal(
		beforeMarker + SHELL_PRELOADS_MARKER + afterMarker
	)} + head + ${literal('\n</head><body>')} + body + ${literal('</body>')}\n\t}\n};\n`;
}

const builtCode = codeFor('<head>\n\t\t<script>var a = 1;</script>\n\t\t');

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
		expect(errorNodeModule(errorPage, '_app')).toBe(ERROR_NODE);
	});

	it('follows the configured app directory', () => {
		const record = { index: 1, imports: ['assets-dir/immutable/nodes/1.AbCd1234.js'] };
		expect(errorNodeModule(record, 'assets-dir')).toBe(record.imports[0]);
		expect(() => errorNodeModule(errorPage, 'assets-dir')).toThrow(/node 1's own module/);
	});

	it("is refused when the record is not node 1's", () => {
		expect(() => errorNodeModule({ ...errorPage, index: 0 }, '_app')).toThrow(/not node 1's/);
		expect(() => errorNodeModule({ imports: errorPage.imports }, '_app')).toThrow(/not node 1's/);
	});

	it("is refused when the first import is not node 1's own module", () => {
		const first = (path: string) => ({ index: 1, imports: [path, ERROR_NODE] });
		for (const record of [
			{ index: 1 },
			{ index: 1, imports: [] },
			first('https://example.test/x.js'),
			first('_app/immutable/assets/x.css'),
			// A shared chunk or another node, as a reordered list would put first.
			first('_app/immutable/chunks/Shared.js'),
			first('_app/immutable/nodes/0.AbCd1234.js'),
			first('_app/immutable/nodes/10.AbCd1234.js'),
			first('_app/immutable/entry/app.AbCd1234.js')
		]) {
			expect(() => errorNodeModule(record, '_app')).toThrow(/node 1's own module/);
		}
	});
});

describe('the stylesheets the shell preloads', () => {
	it("are the stylesheets in the error node's record, which may be none", () => {
		expect(errorNodeStylesheets(errorPage, '_app')).toEqual([ERROR_STYLES]);
		expect(errorNodeStylesheets({ ...errorPage, stylesheets: [] }, '_app')).toEqual([]);
	});

	it('are refused when the record has no list of them', () => {
		expect(() => errorNodeStylesheets({ index: 1, imports: [ERROR_NODE] }, '_app')).toThrow(
			/no list of stylesheets/
		);
	});

	it('are refused when one is not a built stylesheet under the app directory', () => {
		for (const stylesheet of [
			'https://example.test/x.css',
			'_app/immutable/assets/x.js',
			'_app/immutable/chunks/x.css',
			'other/immutable/assets/x.css',
			3
		]) {
			expect(() =>
				errorNodeStylesheets({ ...errorPage, stylesheets: [stylesheet] }, '_app')
			).toThrow(/not a built stylesheet/);
		}
	});

	it("come after the error node's module", () => {
		expect(shellPreloads(errorPage, '_app')).toEqual([MODULE, STYLE]);
		expect(shellPreloads({ ...errorPage, stylesheets: [] }, '_app')).toEqual([MODULE]);
	});
});

describe("the site's paths", () => {
	it('MUST be empty, because the link is an href from the site root', () => {
		expect(() => checkPaths({ base: '', assets: '' })).not.toThrow();
		expect(() => checkPaths({ base: '/tracker', assets: '' })).toThrow(/MUST stay empty/);
		expect(() => checkPaths({ base: '', assets: 'https://cdn.example.test' })).toThrow(
			/MUST stay empty/
		);
	});
});

describe('the link', () => {
	it('is a modulepreload from the site root for the module', () => {
		expect(preloadLink(MODULE)).toBe(`<link rel="modulepreload" href="/${ERROR_NODE}" />`);
	});

	it('is a preload as a style from the site root for a stylesheet, never a stylesheet link', () => {
		expect(preloadLink(STYLE)).toBe(`<link rel="preload" as="style" href="/${ERROR_STYLES}" />`);
	});

	it("takes the marker's place in the built shell, escaped as its string literal", () => {
		const code = insertPreloads(builtCode, preloadLink(MODULE));
		expect(code).not.toContain(SHELL_PRELOADS_MARKER);
		const shell = JSON.parse(/=> (".*?[^\\]") \+ head/.exec(code)?.[1] ?? '""') as string;
		expect(shell).toBe(`<head>\n\t\t<script>var a = 1;</script>\n\t\t${preloadLink(MODULE)}\n\t\t`);
	});

	it.each([
		['an HTML comment', '<head>\n<!-- A note left open\n'],
		['a <script> element', '<head><script>var a = "'],
		['a <style> element', '<head><style>\n'],
		['a <template> element', '<head><template>\n'],
		['a <noscript> element', '<head><noscript>\n'],
		['a <title> element', '<head><title>\n'],
		['a <textarea> element', '<head><textarea>\n']
	])('is refused when the marker sits inside %s left open before it', (_, before) => {
		const code = codeFor(before);
		expect(() => insertPreloads(code, 'x')).toThrow(/sits inside .* left open before it/);
	});

	it('is refused when a comment opened before a placeholder is still open at the marker', () => {
		const code = codeFor('').replace(
			`=> "${SHELL_PRELOADS_MARKER}`,
			`=> "<head><!--" + assets + "/x.png\\n${SHELL_PRELOADS_MARKER}`
		);
		expect(() => insertPreloads(code, 'x')).toThrow(/sits inside an HTML comment/);
	});

	it('is allowed after comments, scripts and styles that are closed', () => {
		const before = '<head><!-- a <link> --><script>var a = "<!--";</script><style>a{}</style>\n';
		expect(insertPreloads(codeFor(before), 'x')).toContain(`<style>a{}</style>\\nx`);
	});

	it("reads the shell across SvelteKit's placeholders", () => {
		const code = codeFor('').replace(
			`=> "${SHELL_PRELOADS_MARKER}`,
			`=> "<head><!--" + assets + "-->${SHELL_PRELOADS_MARKER}`
		);
		expect(shellBeforeMarker(code)).toBe('<head><!---->');
	});

	it('is refused when the code holds no shell, or more than one, before the marker', () => {
		expect(() => insertPreloads(`const a = "${SHELL_PRELOADS_MARKER}";`, 'x')).toThrow(
			/0 app shells/
		);
		const two = `${codeFor('')}`.replace(
			'templates: {',
			'templates: {\n\t\tapp: ({ head }) => "x",'
		);
		expect(() => insertPreloads(two, 'x')).toThrow(/2 app shells/);
	});

	it('is refused when the shell before the marker cannot be read', () => {
		const code = codeFor('').replace('=> "', '=> "<head>" + f() + "');
		expect(() => insertPreloads(code, 'x')).toThrow(/could not be read/);
	});

	it('reads the literals as the bundler writes them, with raw tabs and JavaScript escapes', () => {
		// Raw tabs, `\n`, `\'`, `\/` and `\x41`, as in the built shell.
		const body = "<head>\\n\t\t<script>var a = \\'\\x41\\';<\\/script>\\n\t\t";
		const code = `\t\tapp: ({ head, body }) => "${body}${SHELL_PRELOADS_MARKER}" + head + "</head>"`;
		expect(shellBeforeMarker(code)).toBe("<head>\n\t\t<script>var a = 'A';</script>\n\t\t");
		expect(insertPreloads(code, 'x')).toContain('<\\/script>\\n\t\tx" + head');
		const open = code.replace('<\\/script>', '');
		expect(() => insertPreloads(open, 'x')).toThrow(/sits inside a <script> element/);
	});

	it('is refused for code that holds the marker twice or not at all', () => {
		expect(() => insertPreloads('const app = "";', 'x')).toThrow(/0 times/);
		const twice = `${SHELL_PRELOADS_MARKER}${SHELL_PRELOADS_MARKER}`;
		expect(() => insertPreloads(twice, 'x')).toThrow(/2 times/);
	});
});

describe('addShellPreloads', () => {
	const built: Record<string, string> = {
		'bundle/server/nodes/1.js': recordFile(),
		'bundle/server/chunks/internal.js': builtCode,
		'bundle/server/index.js': 'export const server = 1;\n',
		[`assets/${ERROR_NODE}`]: '',
		[`assets/${ERROR_STYLES}`]: ''
	};

	it('writes the links into the one built file that holds the marker', async () => {
		const dir = workerDir(built);
		await expect(addShellPreloads(dir)).resolves.toEqual([MODULE, STYLE]);
		const code = readFileSync(join(dir, 'bundle/server/chunks/internal.js'), 'utf8');
		expect(code).toContain(
			`<link rel=\\"modulepreload\\" href=\\"/${ERROR_NODE}\\" />\\n\\t\\t<link rel=\\"preload\\" as=\\"style\\" href=\\"/${ERROR_STYLES}\\" />`
		);
		expect(code).not.toContain(SHELL_PRELOADS_MARKER);
	});

	it('writes the module alone when the error node has no stylesheet', async () => {
		const dir = workerDir({
			...built,
			'bundle/server/nodes/1.js': recordFile({ ...errorPage, stylesheets: [] })
		});
		await expect(addShellPreloads(dir)).resolves.toEqual([MODULE]);
	});

	it('fails when the stylesheet was not built', async () => {
		const missing = { ...built };
		delete missing[`assets/${ERROR_STYLES}`];
		await expect(addShellPreloads(workerDir(missing))).rejects.toThrow(
			`${ERROR_STYLES} is not among the built client files.`
		);
	});

	it('fails when the site has a base path, before it writes anything', async () => {
		const dir = workerDir(built);
		const config = { appDir: '_app', paths: { base: '/tracker', assets: '' } };
		await expect(addShellPreloads(dir, config)).rejects.toThrow(/MUST stay empty/);
		expect(readFileSync(join(dir, 'bundle/server/chunks/internal.js'), 'utf8')).toBe(builtCode);
	});

	it("fails when the record's first import is not node 1's own module", async () => {
		const reordered = [...errorPage.imports].reverse();
		const dir = workerDir({
			...built,
			'bundle/server/nodes/1.js': recordFile({ ...errorPage, imports: reordered })
		});
		await expect(addShellPreloads(dir)).rejects.toThrow(/node 1's own module/);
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

describe('withShellPreloads', () => {
	/** Runs the wrapped adapter against a project in a temp directory, with the given paths. */
	function adapt(base: string) {
		const root = workerDir({});
		const files = {
			'bundle/index.js': 'export default {};\n',
			'bundle/server/nodes/1.js': recordFile(),
			'bundle/server/chunks/internal.js': builtCode,
			[`assets/${ERROR_NODE}`]: '',
			[`assets/${ERROR_STYLES}`]: ''
		};
		const inner: Adapter = {
			name: 'stand-in',
			adapt() {
				for (const [path, text] of Object.entries(files)) {
					mkdirSync(dirname(join(root, WORKER_DIR, path)), { recursive: true });
					writeFileSync(join(root, WORKER_DIR, path), text);
				}
			}
		};
		const logged: string[] = [];
		const builder = {
			config: { appDir: '_app', paths: { base, assets: '' } },
			log: { minor: (message: string) => logged.push(message) }
		} as unknown as Builder;
		const outcome = withShellPreloads(inner, { root }).adapt(builder);
		return { root, logged, outcome };
	}

	it('adds the link after the adapter has written the Worker', async () => {
		const { root, logged, outcome } = adapt('');
		await outcome;
		expect(
			readFileSync(join(root, WORKER_DIR, 'bundle/server/chunks/internal.js'), 'utf8')
		).toContain(`href=\\"/${ERROR_NODE}\\"`);
		expect(logged).toEqual([
			`Preloaded the error node's ${ERROR_NODE} and ${ERROR_STYLES} from the shell.`
		]);
	});

	it("fails the build and removes the Worker's entry when it cannot", async () => {
		const { root, outcome } = adapt('/tracker');
		await expect(outcome).rejects.toThrow(/MUST stay empty/);
		expect(existsSync(join(root, WORKER_DIR, 'bundle/index.js'))).toBe(false);
	});
});
