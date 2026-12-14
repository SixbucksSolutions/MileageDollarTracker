import { describe, expect, it } from 'vitest';
import {
	clientEntries,
	judgeAsset,
	judgeShell,
	judgeEntryStylesheets,
	scanHidden
} from './shell-preload-verdict.js';

const MODULE = '/_app/immutable/nodes/1.AbCd1234.js';
const STYLESHEET = '/_app/immutable/assets/1.EfGh5678.css';
const MODULE_LINK = `<link rel="modulepreload" href="${MODULE}" />`;
const STYLE_LINK = `<link rel="preload" as="style" href="${STYLESHEET}" />`;
/** SvelteKit's own links, relative to the page. */
const KIT =
	'<link href="./_app/immutable/entry/app.XyZ.js" rel="modulepreload">' +
	'<link href="./_app/immutable/assets/0.Css.css" rel="stylesheet">';

/** @type {import('./shell-preload-verdict.js').Preload[]} */
const BOTH = [
	{ href: MODULE, as: 'script' },
	{ href: STYLESHEET, as: 'style' }
];

/** A shell with the given links in its head. */
const shell = (/** @type {string} */ links) =>
	`<!doctype html><html><head><script>var a = 1;</script>${links}</head><body></body></html>`;

/** Judges a shell served at `path` with status 200, for the given expected files. */
const judge = (/** @type {string} */ html, path = '/pace', expected = BOTH) =>
	judgeShell({ path, status: 200, expectedStatus: 200, html, expected });

describe('a served shell', () => {
	it("passes with each link once beside SvelteKit's own", () => {
		expect(judge(shell(MODULE_LINK + STYLE_LINK + KIT))).toEqual({
			reasons: [],
			counts: [1, 1],
			rootLinks: BOTH
		});
	});

	it('passes with the stylesheet alone when that is all the build preloads', () => {
		const expected = [BOTH[1]];
		expect(judge(shell(STYLE_LINK + KIT), '/pace', expected).reasons).toEqual([]);
	});

	it.each([
		['the module', STYLE_LINK, MODULE],
		['the stylesheet', MODULE_LINK, STYLESHEET]
	])('fails without the link to %s', (_, links, missing) => {
		expect(judge(shell(links + KIT)).reasons).toEqual([
			`/pace preloads ${missing} 0 times, not once.`
		]);
	});

	it.each([
		['the module', MODULE_LINK + STYLE_LINK + MODULE_LINK, MODULE],
		['the stylesheet', MODULE_LINK + STYLE_LINK + STYLE_LINK, STYLESHEET]
	])('fails with the link to %s twice', (_, links, doubled) => {
		expect(judge(shell(links)).reasons).toEqual([`/pace preloads ${doubled} 2 times, not once.`]);
	});

	it('counts a relative link to the same file, as a later SvelteKit might add one', () => {
		const relative = '<link href="../_app/immutable/nodes/1.AbCd1234.js" rel="modulepreload">';
		expect(judge(shell(MODULE_LINK + STYLE_LINK + relative), '/flights/new').counts).toEqual([
			2, 1
		]);
	});

	it('does not take a stylesheet link, or a preload as another type, for the style preload', () => {
		const others = `<link rel="stylesheet" href="${STYLESHEET}"><link rel="preload" as="font" href="${STYLESHEET}">`;
		expect(judge(shell(MODULE_LINK + others)).counts).toEqual([1, 0]);
	});

	it.each([
		['module', '<link rel="modulepreload" href="/_app/immutable/nodes/1.DeadBeef.js" />'],
		['stylesheet', '<link rel="preload" as="style" href="/_app/immutable/assets/1.DeadBeef.css" />']
	])('fails with a %s link from the site root to another file', (_, dead) => {
		const verdict = judge(shell(MODULE_LINK + STYLE_LINK + dead));
		const href = /href="([^"]+)"/.exec(dead)?.[1];
		expect(verdict.reasons).toEqual([`/pace preloads ${href}, which is not one the build chose.`]);
		expect(verdict.rootLinks.map((link) => link.href)).toContain(href);
	});

	it.each([
		['a commented-out link', (/** @type {string} */ link) => `<!-- ${link} -->`],
		['a comment opened before the link', (/** @type {string} */ link) => `<!-- Open\n${link}`],
		[
			'a link in a script',
			(/** @type {string} */ link) => `<script>document.write('${link}');</script>`
		],
		['a link in a style', (/** @type {string} */ link) => `<style>/* ${link} */</style>`],
		['a link in a template', (/** @type {string} */ link) => `<template>${link}</template>`],
		['a link in a noscript', (/** @type {string} */ link) => `<noscript>${link}</noscript>`],
		['a link in a title', (/** @type {string} */ link) => `<title>${link}</title>`],
		['a link in a textarea', (/** @type {string} */ link) => `<textarea>${link}</textarea>`]
	])('counts %s as absent', (_, wrap) => {
		expect(judge(shell(MODULE_LINK + KIT + wrap(STYLE_LINK))).reasons).toEqual([
			`/pace preloads ${STYLESHEET} 0 times, and once where the browser does not load it, not once.`
		]);
		expect(judge(shell(STYLE_LINK + KIT + wrap(MODULE_LINK))).reasons).toEqual([
			`/pace preloads ${MODULE} 0 times, and once where the browser does not load it, not once.`
		]);
	});

	it('counts the links after regions that are closed', () => {
		const before =
			'<!-- <link> --><script>var a = "<!--";</script><style>a{}</style><title>MDT</title>' +
			'<noscript>x</noscript><template><p></p></template>';
		expect(judge(shell(before + MODULE_LINK + STYLE_LINK)).counts).toEqual([1, 1]);
	});

	it('fails on a status other than the expected one', () => {
		const verdict = judgeShell({
			path: '/no-such-page',
			status: 200,
			expectedStatus: 404,
			html: shell(MODULE_LINK + STYLE_LINK),
			expected: BOTH
		});
		expect(verdict.reasons).toEqual(['/no-such-page answered 200, not 404.']);
	});
});

describe('a preloaded file', () => {
	it('passes when it answers 200 with the type of what it preloads', () => {
		for (const type of ['text/javascript; charset=utf-8', 'application/javascript']) {
			expect(judgeAsset({ href: MODULE, as: 'script', status: 200, type })).toBeNull();
		}
		const css = { href: STYLESHEET, as: /** @type {const} */ ('style'), status: 200 };
		expect(judgeAsset({ ...css, type: 'text/css; charset=utf-8' })).toBeNull();
	});

	it('fails on any other status or type', () => {
		expect(judgeAsset({ href: MODULE, as: 'script', status: 404, type: 'text/plain' })).toBe(
			`${MODULE} answered 404, not 200.`
		);
		expect(judgeAsset({ href: MODULE, as: 'script', status: 200, type: 'text/css' })).toBe(
			`${MODULE} answered with type text/css, not JavaScript.`
		);
		expect(
			judgeAsset({ href: STYLESHEET, as: 'style', status: 200, type: 'text/javascript' })
		).toBe(`${STYLESHEET} answered with type text/javascript, not text/css.`);
		expect(judgeAsset({ href: STYLESHEET, as: 'style', status: 200, type: null })).toBe(
			`${STYLESHEET} answered with type none, not text/css.`
		);
	});
});

describe('the stylesheets a shell preloads', () => {
	const entry = '/_app/immutable/entry/app.XyZ.js';
	/** A client entry as Vite writes it, whose error node module has the given dependencies. */
	const entryCode = (/** @type {string} */ nodeDeps) =>
		'const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["../nodes/0.Zero.js",' +
		'"../chunks/A.js","../assets/0.Zero.css","../assets/1.EfGh5678.css"])))=>i.map(i=>d[i]);' +
		'const nodes=[()=>e(()=>import(`../nodes/0.Zero.js`),__vite__mapDeps([0,1,2]),import.meta.url),' +
		`()=>e(()=>import(\`../nodes/1.AbCd1234.js\`)${nodeDeps},import.meta.url)];`;
	const judgeEntry = (/** @type {string} */ code, /** @type {string[]} */ preloaded) =>
		judgeEntryStylesheets({ entry, code, module: MODULE, preloaded });

	it("pass when they are exactly the ones the client loads with the error node's module", () => {
		expect(judgeEntry(entryCode(',__vite__mapDeps([1,3])'), [STYLESHEET])).toBeNull();
	});

	it('pass when the error node has no stylesheet and none is preloaded', () => {
		expect(judgeEntry(entryCode(',__vite__mapDeps([1])'), [])).toBeNull();
		expect(judgeEntry(entryCode(''), [])).toBeNull();
	});

	it("fail when the record lists none but the client still loads the error node's stylesheet", () => {
		expect(judgeEntry(entryCode(',__vite__mapDeps([1,3])'), [])).toBe(
			`${entry} loads ${STYLESHEET} with the error node's module, and the shell does not preload it.`
		);
	});

	it('fail when the client no longer loads a preloaded stylesheet with the module', () => {
		expect(judgeEntry(entryCode(',__vite__mapDeps([1])'), [STYLESHEET])).toBe(
			`${entry} does not load ${STYLESHEET} with the error node's module, so no page would use its preload.`
		);
	});

	it("go by the module's dependencies, not by the stylesheet's name", () => {
		expect(judgeEntry(entryCode(',__vite__mapDeps([1,2])'), [])).toBe(
			`${entry} loads /_app/immutable/assets/0.Zero.css with the error node's module, and the shell does not preload it.`
		);
		expect(judgeEntry(entryCode(',__vite__mapDeps([1])'), [])).toBeNull();
	});

	it('fail when the entry does not import the module once, or lists a dependency it lacks', () => {
		const none = entryCode('').replace('1.AbCd1234.js', '1.Other.js');
		expect(judgeEntry(none, [])).toBe(
			`${entry} imports the error node's module 0 times, not once.`
		);
		expect(judgeEntry(entryCode(',__vite__mapDeps([9])'), [])).toBe(
			`${entry} lists a dependency of the error node's module that it does not hold.`
		);
	});

	it("is found through the shell's client entry, outside the hidden regions", () => {
		expect(clientEntries('/flights', shell(KIT))).toEqual(['/_app/immutable/entry/app.XyZ.js']);
		expect(clientEntries('/pace', shell(`<!-- ${KIT} -->`))).toEqual([]);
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
		for (const element of ['script', 'style', 'template', 'noscript', 'title', 'textarea']) {
			expect(scanHidden(`<a><${element}>x`)).toEqual({ visible: '<a>', open: element });
		}
	});

	it('reads a comment opener inside a script as script text', () => {
		expect(scanHidden('<script>"<!--"</script><b>')).toEqual({ visible: '<b>', open: null });
	});
});
