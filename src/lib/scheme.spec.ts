import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	applyScheme,
	currentScheme,
	FADE_ANIMATION,
	FADE_MS,
	LOADING_CLASS,
	otherScheme,
	PAGE_FONT,
	pageIsSettled,
	revealWhenStable,
	schemeFromStored,
	SETTLED_NAMES,
	type FontsToWaitFor
} from './scheme.ts';

function root(theme: string | null = null) {
	const attributes = new Map<string, string>();
	if (theme !== null) attributes.set('data-theme', theme);
	const classes = new Set([LOADING_CLASS]);
	return {
		attributes,
		classes,
		getAttribute: (name: string) => attributes.get(name) ?? null,
		setAttribute: (name: string, value: string) => void attributes.set(name, value),
		classList: { remove: (name: string) => void classes.delete(name) }
	};
}

describe('the schemes', () => {
	it.each([
		['light', 'light'],
		['dark', 'dark'],
		[null, 'dark'],
		[undefined, 'dark'],
		['', 'dark'],
		['Light', 'dark'],
		['blue', 'dark']
	] as const)('reads %j as %s', (value, scheme) => {
		expect(schemeFromStored(value)).toBe(scheme);
	});

	it('reads the scheme from the html element, dark when it has no attribute', () => {
		expect(currentScheme(root('light'))).toBe('light');
		expect(currentScheme(root('dark'))).toBe('dark');
		expect(currentScheme(root())).toBe('dark');
	});

	it('switches each scheme to the other', () => {
		expect(otherScheme('dark')).toBe('light');
		expect(otherScheme('light')).toBe('dark');
	});
});

describe('applyScheme', () => {
	it('sets the attribute and the stored choice together', () => {
		const html = root('dark');
		const setItem = vi.fn();
		applyScheme(html, () => ({ setItem }), 'light');
		expect(html.attributes.get('data-theme')).toBe('light');
		expect(setItem).toHaveBeenCalledWith('mdt-theme', 'light');
	});

	it('still switches the page when storing throws, or reading localStorage throws', () => {
		const html = root('dark');
		const full = () => ({
			setItem: () => {
				throw new Error('The storage is full.');
			}
		});
		expect(() => applyScheme(html, full, 'light')).not.toThrow();
		expect(html.attributes.get('data-theme')).toBe('light');
		const blocked = () => {
			throw new Error('The browser blocks storage.');
		};
		expect(() => applyScheme(html, blocked, 'dark')).not.toThrow();
		expect(html.attributes.get('data-theme')).toBe('dark');
	});
});

describe('revealWhenStable', () => {
	it('keeps the page hidden until Inter has loaded and every font is ready', async () => {
		const html = root();
		let loaded!: () => void;
		let ready!: () => void;
		const load = vi.fn(() => new Promise<FontFace[]>((resolve) => (loaded = () => resolve([]))));
		const fonts = {
			load,
			ready: new Promise<FontFaceSet>((resolve) => (ready = () => resolve({} as FontFaceSet)))
		} as unknown as FontsToWaitFor;
		const reveal = revealWhenStable(html, fonts);
		expect(load).toHaveBeenCalledWith(PAGE_FONT);
		expect(PAGE_FONT).toContain('Inter');
		await Promise.resolve();
		expect(html.classes.has(LOADING_CLASS)).toBe(true);
		loaded();
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(html.classes.has(LOADING_CLASS)).toBe(true);
		ready();
		await reveal;
		expect(html.classes.has(LOADING_CLASS)).toBe(false);
	});

	it('shows the page in the fallback font when Inter fails to load', async () => {
		const html = root();
		const fonts = {
			load: () => Promise.reject(new Error('The font failed.')),
			ready: Promise.resolve()
		} as unknown as FontsToWaitFor;
		await revealWhenStable(html, fonts);
		expect(html.classes.has(LOADING_CLASS)).toBe(false);
	});

	it('shows the page at once in a browser without the font loading API', async () => {
		const html = root();
		await revealWhenStable(html, undefined);
		expect(html.classes.has(LOADING_CLASS)).toBe(false);
	});
});

describe('the font the reveal waits for', () => {
	/**
	 * The first family of a CSS font shorthand, without quotes: what follows the size, after any
	 * style, variant, weight or stretch before it and any line height after it, up to the first
	 * comma. It is undefined when the shorthand has no size or no family.
	 */
	function familyOf(shorthand: string): string | undefined {
		const size =
			/^(?:\d*\.?\d+(?:[a-z]+|%)|0|(?:xxx-|xx-|x-)?(?:small|large)|medium|smaller|larger)(?:\/\S+)?$/i;
		const tokens = shorthand
			.trim()
			.replace(/\s*\/\s*/, '/')
			.split(/\s+/);
		const at = tokens.findIndex((token) => size.test(token));
		if (at === -1) return undefined;
		const first = tokens
			.slice(at + 1)
			.join(' ')
			.split(',')[0]
			.trim();
		if (first === '') return undefined;
		return /^(['"])(.*)\1$/.exec(first)?.[2] ?? first;
	}

	/** The family that global.css's one @font-face declares, without quotes. */
	function declaredFamily(): string | undefined {
		const css = readFileSync(new URL('./styles/global.css', import.meta.url), 'utf8').replace(
			/\/\*[\s\S]*?\*\//g,
			''
		);
		const face = /@font-face\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
		return /font-family:\s*(['"]?)([^;'"]+)\1\s*;/.exec(face)?.[2];
	}

	// The reveal also waits for `document.fonts.ready`, which waits for the real face whatever
	// PAGE_FONT names, so a wrong name would fail no other test (card #120).
	it("is the family that global.css's @font-face declares", () => {
		expect(declaredFamily()).toBe('Inter');
		expect(familyOf(PAGE_FONT)).toBe(declaredFamily());
	});

	it('tells a wrong family from the right one, quoted or not', () => {
		expect(familyOf('1em "Inter Variable"')).toBe('Inter Variable');
		expect(familyOf('1em "Inter Variable"')).not.toBe(declaredFamily());
		expect(familyOf("1em 'Inter'")).toBe('Inter');
	});

	it.each([
		['a weight before the size', 'bold 1em Inter'],
		['a fallback after the family', '1em Inter, sans-serif'],
		['a style, variant, weight and line height', 'italic small-caps 700 1em/1.5 "Inter", serif'],
		['a line height with spaces', '16px / 1.2 Inter'],
		['a size keyword', 'medium Inter']
	])('reads the first family of a shorthand with %s', (_, shorthand) => {
		expect(familyOf(shorthand)).toBe('Inter');
	});

	it('reads no family from a shorthand without a size or a family', () => {
		expect(familyOf('Inter')).toBeUndefined();
		expect(familyOf('bold Inter')).toBeUndefined();
		expect(familyOf('1em')).toBeUndefined();
	});
});

describe('pageIsSettled (card #123)', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	interface Shown {
		loading?: boolean;
		body?: boolean;
		opacity?: string;
		animations?: { animationName?: string; playState: AnimationPlayState }[];
	}

	/** Puts a stand-in page in the globals that `pageIsSettled` reads, and asks it. */
	function settled({ loading = false, body = true, opacity = '1', animations = [] }: Shown) {
		const classes = new Set(loading ? [LOADING_CLASS] : []);
		const element = { getAnimations: () => animations };
		vi.stubGlobal('document', {
			body: body ? element : null,
			documentElement: { classList: { contains: (name: string) => classes.has(name) } }
		});
		vi.stubGlobal('getComputedStyle', (target: unknown) => {
			expect(target).toBe(element);
			return { opacity };
		});
		return pageIsSettled(SETTLED_NAMES);
	}

	const fade = (playState: AnimationPlayState) => ({ animationName: FADE_ANIMATION, playState });

	it('names the fade of 200 ms and the loading class', () => {
		expect(FADE_MS).toBe(200);
		expect(SETTLED_NAMES).toEqual({ loadingClass: LOADING_CLASS, fadeAnimation: FADE_ANIMATION });
	});

	it('is true once the class is off, the fade has ended and the body is opaque', () => {
		expect(settled({})).toBe(true);
		expect(settled({ animations: [fade('finished')] })).toBe(true);
	});

	it('is false while the page is hidden, or has no body yet', () => {
		expect(settled({ loading: true })).toBe(false);
		expect(settled({ body: false })).toBe(false);
	});

	it('is false while the fade runs, even at a frame whose opacity reads 1', () => {
		expect(settled({ opacity: '0.4', animations: [fade('running')] })).toBe(false);
		expect(settled({ opacity: '0', animations: [fade('paused')] })).toBe(false);
		expect(settled({ opacity: '1', animations: [fade('running')] })).toBe(false);
	});

	it('is false while the body is not opaque for any other reason', () => {
		expect(settled({ opacity: '0.5' })).toBe(false);
	});

	it('ignores an animation that is not the fade', () => {
		expect(settled({ animations: [{ animationName: 'other', playState: 'running' }] })).toBe(true);
	});

	it('uses nothing from this file but its argument, so that it runs in the page as source', () => {
		const source = pageIsSettled.toString();
		expect(source).not.toMatch(/LOADING_CLASS|FADE_ANIMATION|FADE_MS|SETTLED_NAMES|mdt-/);
	});
});
