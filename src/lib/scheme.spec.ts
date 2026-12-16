import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	CLICK_WAIT_MS,
	currentScheme,
	FADE_ANIMATION,
	FADE_MS,
	LOADING_CLASS,
	otherScheme,
	PAGE_FONT,
	pageIsSettled,
	REDUCED_MOTION,
	revealWhenStable,
	routeClicksDuring,
	schemeCrossFade,
	schemeFromStored,
	SETTLED_NAMES,
	switchScheme,
	type FadingDocument,
	type FontsToWaitFor,
	type Scheme,
	type SchemeTransition
} from './scheme.ts';

/** A stand-in view transition, whose `finished` the test settles. */
function transition() {
	let end!: () => void;
	const finished = new Promise<undefined>((resolve) => (end = () => resolve(undefined)));
	const fake: SchemeTransition = {
		ready: Promise.reject(new Error('Skipped.')),
		finished,
		skipTransition: vi.fn()
	};
	fake.ready.catch(() => {});
	return { fake, end };
}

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

describe('switchScheme (card #127)', () => {
	it('with no cross-fade, sets the attribute, the stored choice and the drawing at once', () => {
		const html = root('dark');
		const order: string[] = [];
		const setItem = vi.fn(() => void order.push('stored'));
		switchScheme(
			html,
			() => ({ setItem }),
			() => 'light',
			(scheme) => void order.push(`drawn ${scheme} on ${html.attributes.get('data-theme')}`),
			undefined
		);
		expect(html.attributes.get('data-theme')).toBe('light');
		expect(setItem).toHaveBeenCalledWith('mdt-theme', 'light');
		expect(order).toEqual(['stored', 'drawn light on light']);
	});

	it('with a cross-fade, stores the choice at once and redraws only in its update callback', () => {
		const html = root('dark');
		const setItem = vi.fn();
		const draw = vi.fn();
		let update: (() => void) | undefined;
		const { fake } = transition();
		const started = switchScheme(
			html,
			() => ({ setItem }),
			() => 'light',
			draw,
			(callback) => {
				update = callback;
				return fake;
			}
		);
		expect(started).toBe(fake);
		expect(setItem).toHaveBeenCalledWith('mdt-theme', 'light');
		expect(html.attributes.get('data-theme')).toBe('dark');
		expect(draw).not.toHaveBeenCalled();
		update!();
		expect(html.attributes.get('data-theme')).toBe('light');
		expect(draw).toHaveBeenCalledWith('light');
	});

	it('draws the latest choice in each callback, so that the last of two quick clicks wins', () => {
		const html = root('dark');
		const setItem = vi.fn();
		const updates: (() => void)[] = [];
		let chosen: Scheme = 'light';
		const click = () =>
			switchScheme(
				html,
				() => ({ setItem }),
				() => chosen,
				() => {},
				(callback) => {
					updates.push(callback);
					return transition().fake;
				}
			);
		click();
		chosen = 'dark';
		click();
		expect(setItem.mock.calls).toEqual([
			['mdt-theme', 'light'],
			['mdt-theme', 'dark']
		]);
		// Whichever order the browser runs the two callbacks in, the page ends dark.
		updates[1]();
		updates[0]();
		expect(html.attributes.get('data-theme')).toBe('dark');
	});

	it('still switches the page when storing throws, or reading localStorage throws', () => {
		const html = root('dark');
		const full = () => ({
			setItem: () => {
				throw new Error('The storage is full.');
			}
		});
		expect(() =>
			switchScheme(
				html,
				full,
				() => 'light',
				() => {},
				undefined
			)
		).not.toThrow();
		expect(html.attributes.get('data-theme')).toBe('light');
		const blocked = () => {
			throw new Error('The browser blocks storage.');
		};
		expect(() =>
			switchScheme(
				html,
				blocked,
				() => 'dark',
				() => {},
				undefined
			)
		).not.toThrow();
		expect(html.attributes.get('data-theme')).toBe('dark');
	});
});

describe('schemeCrossFade (card #127)', () => {
	interface Page {
		api?: boolean;
		loading?: boolean;
		animations?: { animationName?: string; playState: AnimationPlayState }[];
	}

	function page({ api = true, loading = false, animations = [] }: Page) {
		const startViewTransition = vi.fn(() => transition().fake);
		const doc: FadingDocument = {
			documentElement: { classList: { contains: (name) => loading && name === LOADING_CLASS } },
			body: { getAnimations: () => animations as unknown as Animation[] },
			...(api ? { startViewTransition } : {})
		};
		return { doc, startViewTransition };
	}

	it('names the reduced-motion query', () => {
		expect(REDUCED_MOTION).toBe('(prefers-reduced-motion: reduce)');
	});

	it('cross-fades by a view transition that runs the update', () => {
		const { doc, startViewTransition } = page({
			animations: [{ animationName: FADE_ANIMATION, playState: 'finished' }]
		});
		const fade = schemeCrossFade(doc, false);
		expect(fade).toBeDefined();
		const update = () => {};
		expect(fade!(update)).toBe(startViewTransition.mock.results[0]?.value ?? 'none');
		expect(startViewTransition).toHaveBeenCalledWith(update);
		expect(startViewTransition.mock.contexts[0]).toBe(doc);
	});

	it('changes at once in a browser without the API, and under reduced motion', () => {
		expect(schemeCrossFade(page({ api: false }).doc, false)).toBeUndefined();
		expect(schemeCrossFade(page({}).doc, true)).toBeUndefined();
	});

	it('changes at once while the page has the loading class or its fade-in runs, so the two never combine', () => {
		expect(schemeCrossFade(page({ loading: true }).doc, false)).toBeUndefined();
		for (const playState of ['running', 'paused', 'idle'] as const) {
			const animations = [{ animationName: FADE_ANIMATION, playState }];
			expect(schemeCrossFade(page({ animations }).doc, false)).toBeUndefined();
		}
		const other = [{ animationName: 'other', playState: 'running' as const }];
		expect(schemeCrossFade(page({ animations: other }).doc, false)).toBeDefined();
	});
});

describe('routeClicksDuring (card #127)', () => {
	const box = { left: 300, right: 344, top: 10, bottom: 54 };

	const TYPES = ['click', 'pointerdown', 'pointerup', 'pointercancel'];
	const ON = [322, 32] as const;
	const OFF = [100, 32] as const;

	afterEach(() => {
		vi.useRealTimers();
	});

	/** A stand-in window that keeps its listeners, and sends them an event at a point. */
	function setUp() {
		const listeners = new Map<string, Set<EventListener>>();
		const events = {
			addEventListener: vi.fn((type: string, listener: EventListener, capture?: boolean) => {
				expect(TYPES).toContain(type);
				expect(capture).toBe(true);
				listeners.set(type, (listeners.get(type) ?? new Set()).add(listener));
			}),
			removeEventListener: vi.fn((type: string, listener: EventListener, capture?: boolean) => {
				expect(capture).toBe(true);
				listeners.get(type)?.delete(listener);
			})
		};
		/** How many listeners of any type there are. */
		const count = () => [...listeners.values()].reduce((sum, set) => sum + set.size, 0);
		const send = (type: string, [clientX, clientY]: readonly [number, number], more = {}) => {
			const event = {
				clientX,
				clientY,
				isPrimary: true,
				button: 0,
				pointerId: 1,
				...more,
				stopPropagation: vi.fn()
			};
			for (const listener of [...(listeners.get(type) ?? [])]) listener(event as unknown as Event);
			return event;
		};
		const click = (clientX: number, clientY: number) => send('click', [clientX, clientY]);
		const { fake, end: settle } = transition();
		const activate = vi.fn();
		const remove = routeClicksDuring(fake, events, () => box, activate);
		const end = async () => {
			settle();
			await Promise.resolve();
			await Promise.resolve();
		};
		return { count, events, send, click, end, activate, remove };
	}

	it('acts once on a click inside the box, and stops it so that the button does not act again', () => {
		const { count, click, activate } = setUp();
		expect(count()).toBe(TYPES.length);
		const event = click(322, 32);
		expect(activate).toHaveBeenCalledTimes(1);
		expect(event.stopPropagation).toHaveBeenCalled();
		expect(count()).toBe(0);
		click(322, 32);
		expect(activate).toHaveBeenCalledTimes(1);
	});

	it('acts on no click outside the box, such as a scripted click() at 0, 0', () => {
		const { count, click, activate } = setUp();
		for (const [x, y] of [
			[0, 0],
			[299, 32],
			[345, 32],
			[322, 9],
			[322, 55]
		]) {
			expect(click(x, y).stopPropagation).not.toHaveBeenCalled();
		}
		expect(activate).not.toHaveBeenCalled();
		expect(count()).toBe(TYPES.length);
	});

	it('is removed when the transition ends', async () => {
		const { count, click, end, activate } = setUp();
		await end();
		expect(count()).toBe(0);
		click(...ON);
		expect(activate).not.toHaveBeenCalled();
	});

	it('is removed at once by the function it gives, before a skipped transition has ended (#135)', () => {
		const { count, click, activate, remove } = setUp();
		remove();
		expect(count()).toBe(0);
		click(...ON);
		expect(activate).not.toHaveBeenCalled();
	});

	it('keeps a press held past the end, or past a skip, until its click, and acts once (#140)', async () => {
		for (const way of ['end', 'remove'] as const) {
			const { count, send, activate, ...ways } = setUp();
			send('pointerdown', ON);
			await ways[way]();
			expect(count(), way).toBe(TYPES.length);
			send('pointerup', ON);
			expect(activate).not.toHaveBeenCalled();
			send('click', ON);
			expect(activate, way).toHaveBeenCalledTimes(1);
			expect(count(), way).toBe(0);
		}
	});

	it('keeps a press released before the end whose click comes after it (#140)', async () => {
		const { count, send, end, activate } = setUp();
		send('pointerdown', ON, { pointerId: 7 });
		send('pointerup', ON, { pointerId: 7 });
		await end();
		// A touch's click carries another pointer's id.
		send('click', ON);
		expect(activate).toHaveBeenCalledTimes(1);
		expect(count()).toBe(0);
	});

	it('is removed when a held press is dragged off, cancelled or followed by another (#140)', async () => {
		for (const [type, at] of [
			['pointerup', OFF],
			['pointercancel', ON],
			['pointerdown', ON]
		] as const) {
			const { count, send, end, activate } = setUp();
			send('pointerdown', ON);
			await end();
			expect(count(), type).toBe(TYPES.length);
			send(type, at);
			expect(count(), type).toBe(0);
			send('click', at);
			expect(activate, type).not.toHaveBeenCalled();
		}
	});

	it('is removed when the click of a released press never comes (#140)', async () => {
		vi.useFakeTimers();
		const { count, send, end, activate } = setUp();
		send('pointerdown', ON);
		await end();
		// However long the press is held, its release starts the wait.
		vi.advanceTimersByTime(10 * CLICK_WAIT_MS);
		expect(count()).toBe(TYPES.length);
		send('pointerup', ON);
		vi.advanceTimersByTime(CLICK_WAIT_MS - 1);
		expect(count()).toBe(TYPES.length);
		vi.advanceTimersByTime(1);
		expect(count()).toBe(0);
		expect(activate).not.toHaveBeenCalled();
	});

	it('is kept by no press that cannot click the toggle (#140)', async () => {
		for (const [at, more] of [
			[OFF, {}],
			[ON, { button: 2 }],
			[ON, { isPrimary: false }]
		] as const) {
			const { count, send, end } = setUp();
			send('pointerdown', at, more);
			await end();
			expect(count(), JSON.stringify([at, more])).toBe(0);
		}
	});

	it("is not ended by another pointer's release or cancel (#140)", async () => {
		const { count, send, end } = setUp();
		send('pointerdown', ON);
		await end();
		send('pointerup', OFF, { pointerId: 2 });
		send('pointercancel', OFF, { pointerId: 2 });
		expect(count()).toBe(TYPES.length);
	});

	it("acts on a key's click while a press is held, and then on the press's own (#140)", () => {
		const { count, send, click, activate } = setUp();
		send('pointerdown', ON);
		click(...ON);
		expect(activate).toHaveBeenCalledTimes(1);
		send('pointerup', ON);
		click(...ON);
		expect(activate).toHaveBeenCalledTimes(2);
		expect(count()).toBe(0);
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

describe('pageIsSettled (cards #123 and #127)', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	interface Shown {
		loading?: boolean;
		body?: boolean;
		opacity?: string;
		animations?: { animationName?: string; playState: AnimationPlayState }[];
		/** The document's animations, such as a view transition's on its pseudo-elements. */
		documentAnimations?: { effect: { pseudoElement: string | null } | null }[];
		/** `document.activeViewTransition`, or absent where the browser lacks it. */
		active?: object | null;
	}

	/** Puts a stand-in page in the globals that `pageIsSettled` reads, and asks it. */
	function settled({
		loading = false,
		body = true,
		opacity = '1',
		animations = [],
		documentAnimations = [],
		active
	}: Shown) {
		const classes = new Set(loading ? [LOADING_CLASS] : []);
		const element = { getAnimations: () => animations };
		vi.stubGlobal('document', {
			body: body ? element : null,
			documentElement: { classList: { contains: (name: string) => classes.has(name) } },
			getAnimations: () => documentAnimations,
			...(active === undefined ? {} : { activeViewTransition: active })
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

	it("is false while a view transition, the toggle's cross-fade, is active or animating (#127)", () => {
		expect(settled({ active: {} })).toBe(false);
		expect(settled({ active: null })).toBe(true);
		for (const pseudoElement of [
			'::view-transition-old(root)',
			'::view-transition-new(root)',
			'::view-transition-group(root)'
		]) {
			expect(settled({ documentAnimations: [{ effect: { pseudoElement } }] })).toBe(false);
		}
		expect(
			settled({ documentAnimations: [{ effect: { pseudoElement: null } }, { effect: null }] })
		).toBe(true);
	});

	it('uses nothing from this file but its argument, so that it runs in the page as source', () => {
		const source = pageIsSettled.toString();
		expect(source).not.toMatch(/LOADING_CLASS|FADE_ANIMATION|FADE_MS|SETTLED_NAMES|mdt-/);
	});
});
