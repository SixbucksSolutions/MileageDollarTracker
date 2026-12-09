import { describe, expect, it } from 'vitest';
import {
	MARKS,
	NATIVE_SYNTAX,
	findDownlevelling,
	findMissingNativeSyntax
} from './downlevel-helpers.js';

// Fixtures with a known helper, so that the scanner is shown to find something. The first is the
// minified class-field helper that a build with an older target produced from this project's own
// code; the others are the shapes that esbuild and Babel produce.
const FIXTURES = {
	'a minified class field helper from a build that targeted es2015':
		'function i(e){var t=r(e,`string`);return n(t)==`symbol`?t:t+``}function a(e,t,n){return(t=i(t))in e?Object.defineProperty(e,t,{value:n,enumerable:!0,configurable:!0,writable:!0}):e[t]=n,e}',
	'a Babel helper directive': 'function n(e){"@babel/helpers - typeof";return typeof e}',
	'the toPrimitive helper': 'throw TypeError(`@@toPrimitive must return a primitive value.`)',
	'an esbuild helper for class fields': 'var __publicField = (obj, key, value) => {};',
	'an esbuild helper for private fields': 'var __privateAdd = (obj, member, value) => {};',
	'a helper for optional chaining': 'var _optionalChain = (ops) => {};',
	'a helper for object spread': 'var __spreadValues = (a, b) => {};'
};

const CLEAN = {
	'Svelte proxy descriptor': 'return{enumerable:!0,configurable:!0,value:a,writable:!0}',
	'optional chaining and nullish assignment': 'var o=a?.b??c;n??=t(()=>import(`./x.js`));',
	'private class fields': 'class A{#a=1;static{A.x=2}get a(){return this.#a}}',
	'the word helpers in a string': 'console.warn(`https://svelte.dev/e/derived_inert`)'
};

describe('the down-levelling scanner', () => {
	it.each(Object.entries(FIXTURES))('flags %s', (_name, text) => {
		expect(findDownlevelling(text).length).toBeGreaterThan(0);
	});

	it.each(Object.entries(CLEAN))('does not flag %s', (_name, text) => {
		expect(findDownlevelling(text)).toEqual([]);
	});

	it('has a fixture that each mark finds, so that no mark is untested', () => {
		for (const mark of MARKS) {
			const hit = Object.values(FIXTURES).some((text) => mark.pattern.test(text));
			expect(hit, `No fixture matches the mark for ${mark.name}.`).toBe(true);
		}
	});
});

describe('the native syntax control', () => {
	const NATIVE = 'var o=a?.b;n??=t();class A{#a=1;get a(){return this.#a}}';
	// What an older target produces: the same code with each construct lowered inline.
	const LOWERED = 'var o=a==null?void 0:a.b;n??(n=t());class A{constructor(){_a.set(this,1)}}';

	it('passes on code that has all of the native syntax', () => {
		expect(findMissingNativeSyntax(NATIVE)).toEqual([]);
	});

	it('fails on code that has none of it, and names each missing construct', () => {
		expect(findMissingNativeSyntax(LOWERED)).toEqual(NATIVE_SYNTAX.map((syntax) => syntax.name));
	});

	it.each([
		['optional chaining', 'n??=t();this.#a'],
		['logical nullish assignment', 'a?.b;this.#a'],
		['private field access', 'a?.b;n??=t()']
	])('names %s when only it is missing', (name, text) => {
		expect(findMissingNativeSyntax(text)).toEqual([name]);
	});

	it('does not take a conditional expression for optional chaining', () => {
		expect(findMissingNativeSyntax('a?.5:1;n??=t();this.#a')).toEqual(['optional chaining']);
	});
});
