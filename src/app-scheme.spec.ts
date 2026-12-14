import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';
import { parse } from 'acorn';
import { describe, expect, it } from 'vitest';
import {
	FADE_ANIMATION,
	FADE_MS,
	LOADING_CLASS,
	REVEAL_FALLBACK_MS,
	SCHEME_ATTRIBUTE,
	SCHEME_KEY
} from '#lib/scheme.ts';
import { GLOBAL_CSS, readPalette, withoutComments } from '#lib/styles/palette-support.ts';

// The scheme script is the second inline script in src/app.html, after the ES2025 check. These
// tests read both from there and run them, in order, in a fresh V8 context with a stand-in for the
// document, `localStorage` and `setTimeout`, so that each case starts clean (card #113).
const appHtml = readFileSync(new URL('./app.html', import.meta.url), 'utf8');
const scripts = [...appHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)];
const check = scripts[0]?.[1] ?? '';
const script = scripts[1]?.[1] ?? '';

type Timer = { run: () => void; ms: number };

interface Page {
	attributes: Map<string, string>;
	classes: Set<string>;
	timers: Timer[];
	writes: string[];
}

interface Options {
	/** Statements run in the context before the scripts, such as one that removes a built-in. */
	setup?: string;
	/** The stored value of `mdt-theme`, or null for none. */
	stored?: string | null;
	/** True for a storage whose read throws. */
	throws?: boolean;
	/** True for a `localStorage` that throws as soon as the page reads the name, as Safari can. */
	blocked?: boolean;
	/** False to run the scheme script without the ES2025 check before it. */
	withCheck?: boolean;
}

function run({
	setup = '',
	stored = null,
	throws = false,
	blocked = false,
	withCheck = true
}: Options = {}): Page {
	const page: Page = { attributes: new Map(), classes: new Set(), timers: [], writes: [] };
	const documentElement = {
		setAttribute: (name: string, value: string) => page.attributes.set(name, value),
		getAttribute: (name: string) => page.attributes.get(name) ?? null,
		classList: {
			add: (name: string) => page.classes.add(name),
			remove: (name: string) => page.classes.delete(name)
		}
	};
	const sandbox: Record<string, unknown> = {
		document: { documentElement, write: (text: string) => page.writes.push(text) },
		setTimeout: (run: () => void, ms: number) => page.timers.push({ run, ms })
	};
	const storage = {
		getItem: (key: string) => {
			if (throws) throw new Error('The storage refused the read.');
			return key === SCHEME_KEY ? stored : null;
		}
	};
	if (blocked) {
		Object.defineProperty(sandbox, 'localStorage', {
			get: () => {
				throw new Error('The browser blocks storage.');
			}
		});
	} else {
		sandbox.localStorage = storage;
	}
	const context = createContext(sandbox);
	runInContext(setup, context);
	if (withCheck) runInContext(check, context);
	runInContext(script, context);
	return page;
}

describe('the scheme script in src/app.html', () => {
	it('comes after the ES2025 check and before every stylesheet, app script and the body', () => {
		expect(scripts).toHaveLength(2);
		expect(check).toContain('function mdtSupportsEcmaScript2025');
		const at = (text: string) => appHtml.indexOf(text);
		const own = at(script);
		expect(own).toBeGreaterThan(at(check));
		expect(own).toBeLessThan(at('%sveltekit.head%'));
		expect(own).toBeLessThan(at('<body'));
		// The only style before it is the first-paint style, which is keyed on its attribute.
		expect(appHtml.slice(0, own).match(/<link|<style[^>]*>/g)).toEqual([
			'<style id="mdt-first-paint">'
		]);
	});

	it('is plain ES5 syntax, so that a browser the check refuses can parse it', () => {
		expect(() => parse(script, { ecmaVersion: 5 })).not.toThrow();
		// The parser can refuse what it is meant to refuse, so the test is not vacuous.
		expect(() => parse('let a = 1;', { ecmaVersion: 5 })).toThrow();
	});

	it('carries no personal data and no network call, and only reads the stored scheme', () => {
		expect(script).not.toMatch(
			/@|https?:|fetch|XMLHttpRequest|document\.cookie|sessionStorage|setItem|removeItem/
		);
		expect(script.match(/localStorage\.\w+/g)).toEqual(['localStorage.getItem']);
	});

	it("uses src/lib/scheme.ts's key, attribute, class and fallback time", () => {
		expect(script).toContain(`'${SCHEME_KEY}'`);
		expect(script).toContain(`'${SCHEME_ATTRIBUTE}'`);
		expect(script).toContain(`'${LOADING_CLASS}'`);
		expect(script).toContain(`}, ${REVEAL_FALLBACK_MS});`);
	});

	it('draws light when the stored scheme is light, and hides the page', () => {
		const page = run({ stored: 'light' });
		expect(page.attributes.get('data-theme')).toBe('light');
		expect([...page.classes]).toEqual(['mdt-loading']);
	});

	it.each([
		['dark', 'dark'],
		['no value', null],
		['an empty value', ''],
		['upper case', 'LIGHT'],
		['a capital', 'Light'],
		['a space', ' light'],
		['another word', 'blue'],
		['JSON', '"light"']
	])('draws dark for %s', (_name, stored) => {
		const page = run({ stored });
		expect(page.attributes.get('data-theme')).toBe('dark');
		expect([...page.classes]).toEqual(['mdt-loading']);
	});

	it('draws dark, and throws nothing, when the storage read throws', () => {
		const page = run({ stored: 'light', throws: true });
		expect(page.attributes.get('data-theme')).toBe('dark');
		expect([...page.classes]).toEqual(['mdt-loading']);
	});

	it('draws dark, and throws nothing, when reading localStorage itself throws', () => {
		const page = run({ blocked: true });
		expect(page.attributes.get('data-theme')).toBe('dark');
		expect([...page.classes]).toEqual(['mdt-loading']);
	});

	it('draws dark, and throws nothing, when there is no localStorage at all', () => {
		const page = run({ setup: 'delete globalThis.localStorage' });
		expect(page.attributes.get('data-theme')).toBe('dark');
	});

	it('shows the page after 3 seconds whatever happens, by a timer of its own', () => {
		const page = run({ stored: 'light' });
		expect(page.timers).toHaveLength(1);
		expect(page.timers[0].ms).toBe(3000);
		page.timers[0].run();
		expect(page.classes.has('mdt-loading')).toBe(false);
		// The fallback changes nothing but the class.
		expect(page.attributes.get('data-theme')).toBe('light');
	});

	it.each([
		['Promise.try', 'delete Promise.try'],
		['RegExp.escape', 'delete RegExp.escape'],
		['globalThis', 'delete globalThis.globalThis']
	])('does nothing in a browser the check refused for lacking %s', (_name, setup) => {
		const page = run({ setup, stored: 'light' });
		// The check wrote its notice, and the scheme script left the page alone, so it shows.
		expect(page.writes).toHaveLength(1);
		expect(page.attributes.size).toBe(0);
		expect(page.classes.size).toBe(0);
		expect(page.timers).toHaveLength(0);
	});

	it('does nothing if the ES2025 check is not there to ask', () => {
		const page = run({ withCheck: false, stored: 'light' });
		expect(page.attributes.size).toBe(0);
		expect(page.classes.size).toBe(0);
		expect(page.timers).toHaveLength(0);
	});
});

describe('the first-paint style in src/app.html', () => {
	const style = /<style id="mdt-first-paint">([\s\S]*?)<\/style>/.exec(appHtml)?.[1] ?? '';
	const squeeze = (text: string) => text.replace(/\s+/g, '');
	const rules = squeeze(style);

	it('is the only inline style, after the ES2025 check and before the scheme script', () => {
		expect(appHtml.match(/<style/g)).toHaveLength(1);
		const at = (text: string) => appHtml.indexOf(text);
		expect(at('<style id="mdt-first-paint">')).toBeGreaterThan(at(check));
		expect(at('<style id="mdt-first-paint">')).toBeLessThan(at(script));
	});

	it('draws dark with no scheme and light for light, and hides the body while loading', () => {
		expect(rules).toContain(squeeze('html { background: #0b1424; color-scheme: dark; }'));
		expect(rules).toContain(
			squeeze("html[data-theme='light'] { background: #fff; color-scheme: light; }")
		);
		expect(rules).toContain(squeeze('html.mdt-loading body { visibility: hidden; }'));
	});

	it('carries no personal data and loads nothing', () => {
		// The only at-rules are the fade's keyframes and its reduced-motion query (card #123).
		expect(style.replace(/@keyframes |@media \(prefers-reduced-motion: reduce\)/g, '')).not.toMatch(
			/@|https?:|url\(/
		);
	});

	describe('the fade (card #123)', () => {
		/** The fade's three rules, as src/lib/scheme.ts names its time and keyframes. */
		const fade = squeeze(`
			html[data-theme]:not(.${LOADING_CLASS}) body {
				animation: ${FADE_ANIMATION} ${FADE_MS}ms ease-out;
			}
			@keyframes ${FADE_ANIMATION} {
				from {
					opacity: 0;
				}
			}
			@media (prefers-reduced-motion: reduce) {
				html[data-theme]:not(.${LOADING_CLASS}) body {
					animation-duration: 0s;
				}
			}
		`);

		it("fades the body in over scheme.ts's FADE_MS, ease-out, once the class is off", () => {
			expect(FADE_MS).toBe(200);
			expect(rules).toContain(fade);
		});

		it('is the same in the global stylesheet, so that a late stylesheet changes nothing', () => {
			const css = squeeze(withoutComments(readFileSync(GLOBAL_CSS, 'utf8')));
			expect(css).toContain(fade);
			expect(css.split(FADE_ANIMATION)).toHaveLength(3);
		});

		it('fades only the body, from the start alone, with no fill, so it ends on its own opacity', () => {
			// One animation and one keyframe block, and opacity only in that block.
			expect(rules.split(FADE_ANIMATION)).toHaveLength(3);
			expect(rules.match(/animation/g)).toEqual(['animation', 'animation']);
			expect(rules.match(/opacity/g)).toEqual(['opacity']);
			expect(rules).not.toMatch(/forwards|backwards|both|infinite|alternate|\bto\{|%\{/);
			// The page colour is the html element's, which no rule makes transparent.
			expect(rules).not.toMatch(/html(?:\[[^\]]*\])?\{[^}]*(?:opacity|animation)/);
		});

		it('is keyed on data-theme being present, never on its value, which the toggle changes', () => {
			const selectors = [...rules.matchAll(/([^{};]*)\{animation/g)].map((m) => m[1]);
			// The fade's rule, and the same selector again under reduced motion.
			expect(selectors).toEqual([
				`html[data-theme]:not(.${LOADING_CLASS})body`,
				`html[data-theme]:not(.${LOADING_CLASS})body`
			]);
			expect(rules).not.toMatch(/data-theme=[^\]]*\][^{]*\{animation/);
		});
	});

	it("draws each scheme on global.css's --mdt-page, so the first frame matches the app's", () => {
		const hex = (value: string | undefined) => {
			const digits = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value?.trim() ?? '')?.[1];
			if (digits === undefined) return `not a hex colour: ${String(value)}`;
			const full = digits.length === 3 ? [...digits].map((d) => d + d).join('') : digits;
			return `#${full.toLowerCase()}`;
		};
		const background = (selector: string) =>
			new RegExp(`${selector}\\s*\\{[^}]*background:\\s*([^;]+);`).exec(style)?.[1];
		const palette = readPalette();
		expect(hex(palette.dark['--mdt-page'])).toMatch(/^#[0-9a-f]{6}$/);
		expect(hex(palette.light['--mdt-page'])).toMatch(/^#[0-9a-f]{6}$/);
		expect(hex(background('html'))).toBe(hex(palette.dark['--mdt-page']));
		expect(hex(background("html\\[data-theme='light'\\]"))).toBe(hex(palette.light['--mdt-page']));
	});
});

describe('the no-JavaScript notice in src/app.html', () => {
	const body = appHtml.slice(appHtml.indexOf('<body'));
	const notice = /<noscript>([\s\S]*?)<\/noscript>/.exec(body)?.[1] ?? '';

	it('is in the body of the shell, outside the part SvelteKit draws', () => {
		expect(notice).toContain('This app needs JavaScript. Turn it on and reload the page.');
		expect(notice).toContain('role="alert"');
		expect(body.indexOf('<noscript>')).toBeLessThan(body.indexOf('%sveltekit.body%'));
		expect(appHtml.indexOf('<noscript>')).toBeGreaterThan(appHtml.indexOf('<body'));
	});
});
