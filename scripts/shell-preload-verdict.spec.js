import { describe, expect, it } from 'vitest';
import { judgeModule, judgeShell, scanHidden } from './shell-preload-verdict.js';

const EXPECTED = '/_app/immutable/nodes/1.AbCd1234.js';
const OURS = `<link rel="modulepreload" href="${EXPECTED}" />`;
/** SvelteKit's own links, relative to the page. */
const KIT = '<link href="./_app/immutable/entry/start.XyZ.js" rel="modulepreload">';

/** A shell with the given links in its head. */
const shell = (/** @type {string} */ links) =>
	`<!doctype html><html><head><script>var a = 1;</script>${links}</head><body></body></html>`;

/** Judges a shell served at `path` with status 200. */
const judge = (/** @type {string} */ html, path = '/pace') =>
	judgeShell({ path, status: 200, expectedStatus: 200, html, expected: EXPECTED });

describe('a served shell', () => {
	it("passes with the link once beside SvelteKit's own", () => {
		expect(judge(shell(OURS + KIT))).toEqual({ reasons: [], count: 1, rootHrefs: [EXPECTED] });
	});

	it('fails without the link', () => {
		const verdict = judge(shell(KIT));
		expect(verdict.count).toBe(0);
		expect(verdict.reasons).toEqual(["/pace preloads the error node's module 0 times, not once."]);
	});

	it('fails with the link twice', () => {
		expect(judge(shell(OURS + KIT + OURS)).reasons).toEqual([
			"/pace preloads the error node's module 2 times, not once."
		]);
	});

	it('counts a relative link to the same module, as a later SvelteKit might add one', () => {
		const relative = '<link href="../_app/immutable/nodes/1.AbCd1234.js" rel="modulepreload">';
		expect(judge(shell(OURS + relative), '/flights/new').count).toBe(2);
	});

	it('fails with a link from the site root to another module', () => {
		const dead = '<link rel="modulepreload" href="/_app/immutable/nodes/1.DeadBeef.js" />';
		const verdict = judge(shell(dead + KIT));
		expect(verdict.rootHrefs).toEqual(['/_app/immutable/nodes/1.DeadBeef.js']);
		expect(verdict.reasons).toEqual([
			"/pace preloads the error node's module 0 times, not once.",
			"/pace preloads /_app/immutable/nodes/1.DeadBeef.js, which is not the error node's module."
		]);
	});

	it.each([
		['a commented-out link', `<!-- ${OURS} -->${KIT}`],
		['a comment opened before the link and never closed', `<!-- A note left open\n${OURS}${KIT}`],
		["a link in a script's text", `<script>document.write('${OURS}');</script>${KIT}`],
		["a link in a style's text", `<style>/* ${OURS} */</style>${KIT}`]
	])('counts %s as absent', (_, links) => {
		expect(judge(shell(links)).reasons).toEqual([
			"/pace preloads the error node's module 0 times, and once where the browser does not load it, not once."
		]);
	});

	it('counts the link after a comment, a script and a style that are closed', () => {
		const before = '<!-- <link> --><script>var a = "<!--";</script><style>a{}</style>';
		expect(judge(shell(before + OURS)).count).toBe(1);
	});

	it('ignores a link that is not a modulepreload', () => {
		const stylesheet = `<link rel="stylesheet" href="${EXPECTED}">`;
		expect(judge(shell(OURS + stylesheet)).count).toBe(1);
	});

	it('fails on a status other than the expected one', () => {
		const verdict = judgeShell({
			path: '/no-such-page',
			status: 200,
			expectedStatus: 404,
			html: shell(OURS),
			expected: EXPECTED
		});
		expect(verdict.reasons).toEqual(['/no-such-page answered 200, not 404.']);
	});
});

describe('a preloaded module', () => {
	it('passes when it answers 200 with a JavaScript type', () => {
		for (const type of ['text/javascript; charset=utf-8', 'application/javascript']) {
			expect(judgeModule({ href: EXPECTED, status: 200, type })).toBeNull();
		}
	});

	it('fails on any other status or type', () => {
		expect(judgeModule({ href: EXPECTED, status: 404, type: 'text/plain' })).toBe(
			`${EXPECTED} answered 404, not 200.`
		);
		expect(judgeModule({ href: EXPECTED, status: 200, type: 'text/html' })).toBe(
			`${EXPECTED} answered with type text/html, not JavaScript.`
		);
		expect(judgeModule({ href: EXPECTED, status: 200, type: null })).toBe(
			`${EXPECTED} answered with type none, not JavaScript.`
		);
	});
});

describe('the scan for what the browser does not read', () => {
	it('keeps the markup and names what is left open', () => {
		expect(scanHidden('<a><!-- x --><b>')).toEqual({ visible: '<a><b>', open: null });
		expect(scanHidden('<a><!-- x')).toEqual({ visible: '<a>', open: 'comment' });
		expect(scanHidden('<a><SCRIPT type="module">x</Script ><b>')).toEqual({
			visible: '<a><b>',
			open: null
		});
		expect(scanHidden('<a><script>x')).toEqual({ visible: '<a>', open: 'script' });
		expect(scanHidden('<a><style>x')).toEqual({ visible: '<a>', open: 'style' });
	});

	it('reads a comment opener inside a script as script text', () => {
		expect(scanHidden('<script>"<!--"</script><b>')).toEqual({ visible: '<b>', open: null });
	});
});
