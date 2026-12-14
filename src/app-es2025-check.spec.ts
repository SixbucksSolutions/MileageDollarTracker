import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';
import { parse } from 'acorn';
import { describe, expect, it } from 'vitest';

// The check is the first inline script in src/app.html. These tests read it from there and run it in
// a fresh V8 context, which has its own built-ins, so deleting one touches nothing outside the
// context. The second inline script, which sets the colour scheme, has its own tests in
// src/app-scheme.spec.ts.
const appHtml = readFileSync(new URL('./app.html', import.meta.url), 'utf8');
const scripts = [...appHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)];
const script = scripts[0]?.[1] ?? '';

const NOTICE =
	'This app needs a current version of Chrome, or iOS 27.2 or later on an iPhone or iPad.';

// Each built-in that the check tests, and the statement that removes it from a context.
const BUILT_INS = [
	['Promise.try', 'delete Promise.try'],
	['Iterator.prototype.map', 'delete Iterator.prototype.map'],
	['Set.prototype.union', 'delete Set.prototype.union'],
	['RegExp.escape', 'delete RegExp.escape']
] as const;

type Context = { writes: string[]; supports: (scope: unknown) => boolean; context: object };

// Runs the script in a fresh context, after `setup` has changed the context's built-ins.
function run(setup = ''): Context {
	const writes: string[] = [];
	const context = createContext({ document: { write: (text: string) => writes.push(text) } });
	runInContext(setup, context);
	runInContext(script, context);
	const supports = runInContext('mdtSupportsEcmaScript2025', context) as Context['supports'];
	return { writes, supports, context };
}

describe('the ECMAScript 2025 check in src/app.html', () => {
	it('is the first of the two inline scripts, before the SvelteKit placeholders', () => {
		expect(scripts).toHaveLength(2);
		expect(script).toContain('function mdtSupportsEcmaScript2025');
		const at = (text: string) => appHtml.indexOf(text);
		expect(at('<script>')).toBeGreaterThan(at('<head>'));
		expect(at('<script>')).toBeLessThan(at('%sveltekit.head%'));
		expect(at('<script>')).toBeLessThan(at('%sveltekit.body%'));
	});

	it('is plain ES5 syntax, so that the browsers it refuses can run it', () => {
		expect(() => parse(script, { ecmaVersion: 5 })).not.toThrow();
		// The parser can refuse what it is meant to refuse, so the test is not vacuous.
		expect(() => parse('const a = () => 1;', { ecmaVersion: 5 })).toThrow();
	});

	it('carries no personal data and no network call', () => {
		expect(script).not.toMatch(/@|https?:|fetch|XMLHttpRequest|localStorage|document\.cookie/);
	});

	it('returns true and shows nothing when all four built-ins are present', () => {
		const { writes, supports, context } = run();
		expect(supports(runInContext('globalThis', context))).toBe(true);
		expect(writes).toEqual([]);
	});

	it.each(BUILT_INS)('returns false when %s is missing', (_name, remove) => {
		const { supports, context } = run(remove);
		expect(supports(runInContext('globalThis', context))).toBe(false);
	});

	it.each(BUILT_INS)('shows the notice and stops the page when %s is missing', (_name, remove) => {
		const { writes } = run(remove);
		expect(writes).toHaveLength(1);
		const written = writes[0];
		expect(written).toContain(NOTICE);
		expect(written).toContain('role="alert"');
		// The open plaintext element is last, so the parser reads the rest of the document as text.
		expect(written.endsWith('<plaintext hidden>')).toBe(true);
	});

	it('returns false for a scope that lacks a whole built-in object', () => {
		const { supports } = run();
		expect(supports({})).toBe(false);
		expect(supports({ Promise: {}, Iterator: {}, Set: {}, RegExp: {} })).toBe(false);
	});

	it('shows the notice when globalThis itself is missing', () => {
		const { writes } = (() => {
			const writes: string[] = [];
			const context = createContext({ document: { write: (text: string) => writes.push(text) } });
			runInContext('delete globalThis.globalThis', context);
			runInContext(script, context);
			return { writes };
		})();
		expect(writes).toHaveLength(1);
		expect(writes[0]).toContain(NOTICE);
	});

	it("uses the noscript notice's alert styling", () => {
		const notice = /<noscript>([\s\S]*?)<\/noscript>/.exec(appHtml)?.[1] ?? '';
		expect(notice).toContain('role="alert"');
		const colors = ['#8b0000', '#fff0f0', '#5c0000'];
		for (const color of colors) {
			expect(notice).toContain(color);
			expect(script).toContain(color);
		}
	});
});
