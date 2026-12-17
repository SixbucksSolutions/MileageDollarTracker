// Checks in WebKit that the chosen scheme draws on the first frame, that the page stays hidden
// until it is stable (card #113), and that it then fades in once (card #123).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - It runs under the phone guard's configuration, `playwright.config.ts`, against `npm run dev`,
//   with the local database migrated and seeded, and reads no secret.
// - What it checks is what src/app.html and src/lib/scheme.ts control: the html element's
//   `data-theme` attribute and `mdt-loading` class, the html element's background, which the
//   first-paint style in src/app.html draws before the app's stylesheet arrives, and the
//   no-JavaScript notice in each page's raw HTML. The colours inside the page belong to the global
//   stylesheet and are checked with it.
// - A recorder runs before any of the page's scripts. It notes the order in which the parser adds
//   elements and the scripts change the html element; the scheme and the class at every frame,
//   and the html element's computed background, just before the frame paints; and, at the moment
//   of the call, every call that adds the class or takes it off, with its time and whether the
//   footer's `Latest backup:` line was drawn by then.
// - The status read, which draws that footer line, is held back by `STATUS_DELAY_MS`, so that a
//   reveal that comes before the footer has frames in which to show, and the test fails on it.
//   That test holds back the inline script's 3-second fallback too, so that a slow dev server
//   cannot pass the fallback off as the app's reveal, or blame the app for it. Another test checks
//   the fallback on its own. The years read is held back the same way before a later navigation,
//   so that a page hidden again until that load ends would have frames to show in. Another test
//   holds back the Inter file past the status read, so that a reveal that skips the font wait
//   would have frames to show in.
// - The recorder also notes, at every frame, the body's and the html element's computed opacity
//   and the body's background, and every CSS animation that starts, ends or is cancelled, so that
//   the fade's tests see each frame of it and count its runs. A test that reads the page once it is
//   stable waits for `pageIsSettled` from src/lib/scheme.ts, which is false until the fade has ended.
// - The fade is judged by `fadeFaults`, which MUST count the fade's starts and compare its start time
//   in each frame, and MUST NOT take a falling opacity for a restart by itself (card #157). WebKit
//   runs the fade off the page's main thread. While it does, the computed opacity is worked out from
//   the clock, but once the fade's 200 ms are up, and until WebKit has handled the end of the
//   animation, a script reads the opacity of the fade's first frame again, such as 0.03, though the
//   picture on screen stays opaque. So `fadeFaults` leaves out an opacity read in that gap. One test
//   holds the page's thread across the fade's end to bring that reading about, and another restarts
//   the fade on purpose, so that the judgement is shown to pass the one and fail the other.
// - The fade's main test holds the 3-second fallback back and watches for about 2 seconds after the
//   reveal. Another test lets the fallback run and watches until 400 ms after it, so that a fade that
//   the fallback starts again fails. No test of the fade watches for longer.
// - The toggle's tests (card #127) check its icon, its name, its size and its contrast on the header
//   in each scheme, and its cross-fade: a view transition, which this WebKit supports. Each test
//   that clicks it waits for `pageIsSettled`, which is false while a view transition is under way,
//   before it reads the page, so that nothing is read from the transition's pictures. A listener on
//   the window, which runs after the toggle's own handler in the same task, notes what the click set
//   at once.
// - The held press's tests (card #140) press the toggle during its cross-fade and release it later. The
//   two presses that WebKit lost past the fade's end run at the real `FADE_MS`. On a busy host a press
//   can come too late for the moment a test needs, so `holdPress` presses again until the page itself
//   has noted one that came at that moment, and fails when none did. The other tests act in a
//   cross-fade made longer and end it themselves, so that no time can spoil them. Playwright cannot
//   hold a touch, so that test sends the events of one, in WebKit's order.
import { expect, test, type Page } from '@playwright/test';
import {
	CLICK_WAIT_MS,
	FADE_ANIMATION,
	FADE_MS,
	pageIsSettled,
	REVEAL_FALLBACK_MS,
	SETTLED_NAMES
} from '../src/lib/scheme.ts';
import { contrast } from '../src/lib/styles/palette-support.ts';

/** How long the status read is held back, in milliseconds. */
const STATUS_DELAY_MS = 800;

/** How long the Inter file is held back, in milliseconds: well past the status read. */
const FONT_DELAY_MS = STATUS_DELAY_MS + 1200;

const FOOTER_LINE = /^Latest backup:/;

/** The html element's background, as the first-paint style in src/app.html draws each scheme. */
const BACKGROUND = { dark: 'rgb(11, 20, 36)', light: 'rgb(255, 255, 255)' } as const;

/** The no-JavaScript notice, as each page's raw HTML MUST carry it. */
const NOSCRIPT_NOTICE =
	/<noscript>\s*<p\b[^>]*role="alert"[^>]*>\s*This app needs JavaScript\. Turn it on and reload the page\.\s*<\/p>\s*<\/noscript>/;

/** Every page, with the seed's own ids for the edit pages, as scripts/check-shell.js lists them. */
const PAGES = [
	'/pace',
	'/years',
	'/flights',
	'/flights/new',
	'/flights/00000000-0000-4000-8000-000000009990',
	'/flights/import',
	'/activity',
	'/activity/new',
	'/activity/00000000-0000-4000-8000-000000009890',
	'/export'
];

/** The html element's scheme and class, and what else is on the page, at one moment. */
interface Moment {
	/** False before the html element exists. */
	root: boolean;
	theme: string | null;
	loading: boolean;
	/** The html element's computed background colour, or null before it exists. */
	background: string | null;
	/** `performance.now()` at this moment. */
	at: number;
	/** True once an Inter font face has loaded. */
	font: boolean;
	body: boolean;
	sheets: number;
	footer: boolean;
	/** The body's computed opacity, or null before it exists. */
	opacity: string | null;
	/** The html element's computed opacity, or null before it exists. */
	rootOpacity: string | null;
	/** The body's computed background colour, or null before it exists. */
	bodyBackground: string | null;
	/** The fade on the body, or null when it has none, such as once its end was handled. */
	fade: {
		/** When the fade started, on the clock of `at`, or null while it waits to start. */
		start: number | null;
		/** `performance.now()` just after `opacity` was read. */
		readAt: number;
	} | null;
}

/** A CSS animation event, as the recorder notes it. */
interface AnimationNote {
	type: 'animationstart' | 'animationend' | 'animationcancel';
	name: string;
	target: string;
	elapsed: number;
	at: number;
}

/** What the recorder keeps, on `window.__mdtRecord`. */
interface Record {
	/** `attr:<name>` for a change to the html element, and `add:<tag>` for an element added. */
	order: string[];
	/** The state at each frame, just before it paints. */
	frames: Moment[];
	/** Each call that took the class off, with the state just after it. */
	reveals: (Moment & { via: string })[];
	/** Each call that put the class on, with the state just after it. */
	hides: (Moment & { via: string })[];
	/** True once the inline script armed its fallback while the recorder held it back. */
	fallbackHeld: boolean;
	/** `performance.now()` just before the inline script's fallback ran, or null until it has. */
	fallbackAt: number | null;
	/** Every CSS animation that started, ended or was cancelled, in order. */
	animations: AnimationNote[];
}

/** Installs the recorder. It runs in the page, before the page's own scripts. */
function recorder({
	stored,
	holdFallback,
	fallbackMs,
	fadeAnimation
}: {
	stored: string | null;
	holdFallback: boolean;
	fallbackMs: number;
	fadeAnimation: string;
}) {
	if (stored !== null) window.localStorage.setItem('mdt-theme', stored);
	const record = {
		order: [] as string[],
		frames: [] as unknown[],
		reveals: [] as unknown[],
		hides: [] as unknown[],
		fallbackHeld: false,
		fallbackAt: null as number | null,
		animations: [] as unknown[]
	};
	(window as unknown as { __mdtRecord: typeof record }).__mdtRecord = record;

	const moment = () => {
		const root = document.documentElement as HTMLElement | null;
		const footer = document.querySelector('footer');
		const opacity = document.body === null ? null : getComputedStyle(document.body).opacity;
		const readAt = performance.now();
		const fade = (document.body?.getAnimations() ?? []).find(
			(animation) => (animation as CSSAnimation).animationName === fadeAnimation
		);
		return {
			root: root !== null,
			theme: root === null ? null : root.getAttribute('data-theme'),
			loading: root === null ? false : root.classList.contains('mdt-loading'),
			background: root === null ? null : getComputedStyle(root).backgroundColor,
			at: performance.now(),
			font: [...document.fonts].some(
				(face) => face.family.replace(/["']/g, '') === 'Inter' && face.status === 'loaded'
			),
			body: document.body !== null,
			sheets: document.styleSheets.length,
			footer: footer !== null && (footer.textContent ?? '').includes('Latest backup:'),
			opacity,
			rootOpacity: root === null ? null : getComputedStyle(root).opacity,
			bodyBackground:
				document.body === null ? null : getComputedStyle(document.body).backgroundColor,
			fade: fade === undefined ? null : { start: fade.startTime as number | null, readAt }
		};
	};

	for (const type of ['animationstart', 'animationend', 'animationcancel']) {
		window.addEventListener(
			type,
			(event) => {
				const animation = event as AnimationEvent;
				record.animations.push({
					type,
					name: animation.animationName,
					target: animation.target instanceof Element ? animation.target.localName : '',
					elapsed: animation.elapsedTime,
					at: performance.now()
				});
			},
			true
		);
	}

	const note = () => record.frames.push(moment());
	(window as unknown as { __mdtNote: typeof note }).__mdtNote = note;
	const frame = () => {
		note();
		requestAnimationFrame(frame);
	};
	requestAnimationFrame(frame);

	new MutationObserver((changes) => {
		for (const change of changes) {
			if (change.type === 'attributes' && change.target === document.documentElement) {
				record.order.push(`attr:${change.attributeName}`);
			} else if (change.type === 'childList') {
				for (const node of change.addedNodes) {
					if (node instanceof Element) {
						record.order.push(`add:${node.localName}${node.id === '' ? '' : `#${node.id}`}`);
					}
				}
			}
		}
	}).observe(document, {
		subtree: true,
		childList: true,
		attributes: true,
		attributeFilter: ['class', 'data-theme']
	});

	// Every way a script can change the html element's class, wrapped so that a call that puts
	// `mdt-loading` on or takes it off is noted at the moment it is made.
	const isRoot = (target: unknown) =>
		document.documentElement !== null &&
		(target === document.documentElement || target === document.documentElement.classList);
	const watch = (owner: object, name: string, kind: 'value' | 'set') => {
		const descriptor = Object.getOwnPropertyDescriptor(owner, name);
		if (descriptor === undefined) return;
		const original = Reflect.get(descriptor, kind === 'value' ? 'value' : 'set') as (
			...args: unknown[]
		) => unknown;
		const wrapped = function (this: unknown, ...args: unknown[]) {
			const watched = isRoot(this);
			const before = watched && document.documentElement.classList.contains('mdt-loading');
			const result = original.apply(this, args);
			const after = watched && document.documentElement.classList.contains('mdt-loading');
			if (before && !after) record.reveals.push({ ...moment(), via: name });
			if (!before && after) record.hides.push({ ...moment(), via: name });
			return result;
		};
		Object.defineProperty(
			owner,
			name,
			kind === 'value' ? { ...descriptor, value: wrapped } : { ...descriptor, set: wrapped }
		);
	};
	for (const name of ['add', 'remove', 'toggle', 'replace']) {
		watch(DOMTokenList.prototype, name, 'value');
	}
	watch(DOMTokenList.prototype, 'value', 'set');
	for (const name of ['setAttribute', 'removeAttribute', 'toggleAttribute', 'setAttributeNS']) {
		watch(Element.prototype, name, 'value');
	}
	watch(Element.prototype, 'className', 'set');

	// The fallback is the inline script's timer of `REVEAL_FALLBACK_MS`, so only that is held back, or
	// noted when it runs, and every other timer runs as usual.
	const setTimer = window.setTimeout.bind(window);
	window.setTimeout = ((handler: TimerHandler, ms?: number, ...rest: unknown[]) => {
		const script = document.currentScript;
		if (
			ms === fallbackMs &&
			typeof handler === 'function' &&
			script instanceof HTMLScriptElement &&
			script.src === '' &&
			script.type === ''
		) {
			if (holdFallback) {
				record.fallbackHeld = true;
				return 0;
			}
			return setTimer(() => {
				record.fallbackAt = performance.now();
				(handler as (...args: unknown[]) => void)(...rest);
			}, ms);
		}
		return setTimer(handler, ms, ...rest);
	}) as typeof window.setTimeout;
}

async function readRecord(page: Page): Promise<Record> {
	return page.evaluate(() => (window as unknown as { __mdtRecord: Record }).__mdtRecord);
}

async function htmlState(page: Page) {
	return page.evaluate(() => ({
		theme: document.documentElement.getAttribute('data-theme'),
		loading: document.documentElement.classList.contains('mdt-loading')
	}));
}

/** Waits until the page is shown and its fade has ended (src/lib/scheme.ts). */
async function settled(page: Page): Promise<void> {
	await page.waitForFunction(pageIsSettled, SETTLED_NAMES);
}

/** Lets the page draw frames for `ms` milliseconds, measured in the page. */
async function frames(page: Page, ms: number): Promise<void> {
	await page.evaluate(
		(wait) =>
			new Promise<void>((resolve) => {
				const start = performance.now();
				const next = () =>
					performance.now() - start >= wait ? resolve() : requestAnimationFrame(next);
				requestAnimationFrame(next);
			}),
		ms
	);
}

/** Holds back every request that `pattern` matches by `ms`, `STATUS_DELAY_MS` unless given. */
async function delay(page: Page, pattern: string, ms = STATUS_DELAY_MS): Promise<void> {
	await page.route(pattern, async (route) => {
		await new Promise((resolve) => setTimeout(resolve, ms));
		await route.continue();
	});
}

/** Holds back every status read, which draws the footer, by `STATUS_DELAY_MS`. */
async function delayStatus(page: Page): Promise<void> {
	await delay(page, '**/api/*/status');
}

/**
 * The frames up to the first one drawn after the class came off, that is, every frame before the
 * reveal, from the first one that had an html element.
 */
function framesBeforeReveal(frames: Moment[]): Moment[] {
	const hidden = frames.findIndex((frame) => frame.loading);
	const shown = frames.findIndex((frame, index) => index > hidden && !frame.loading);
	return frames.slice(0, shown < 0 ? frames.length : shown).filter((frame) => frame.root);
}

// The first visit to a page makes the dev server compile its modules, which can take longer than
// the fallback on a busy host, so each test starts with the modules already compiled.
test.beforeAll(async ({ browser }) => {
	const page = await browser.newPage();
	for (const path of ['/pace', '/years', '/flights/00000000-0000-4000-8000-000000000001']) {
		await page.goto(path);
		await expect(page.getByText(FOOTER_LINE)).toBeAttached({ timeout: 60_000 });
	}
	await page.close();
});

test('a stored light scheme draws light on the first frame, and the page shows only once it is stable', async ({
	page
}) => {
	await page.addInitScript(recorder, {
		stored: 'light',
		holdFallback: true,
		fallbackMs: REVEAL_FALLBACK_MS,
		fadeAnimation: FADE_ANIMATION
	});
	await delayStatus(page);
	await page.goto('/pace');
	await expect(page.getByText(FOOTER_LINE)).toBeAttached();
	await expect.poll(async () => (await htmlState(page)).loading).toBe(false);
	await settled(page);

	const record = await readRecord(page);
	expect(record.fallbackHeld, 'The inline script did not arm its fallback').toBe(true);

	// The scheme and the class are set before the body or any stylesheet is in the document, but for
	// the first-paint style, which is keyed on the attribute and recorded as `add:style#mdt-first-paint`.
	const at = (entry: string) => record.order.indexOf(entry);
	const first = (pattern: RegExp) => record.order.findIndex((entry) => pattern.test(entry));
	expect(at('attr:data-theme'), 'The scheme was never set').toBeGreaterThanOrEqual(0);
	expect(at('attr:class'), 'The loading class was never added').toBeGreaterThanOrEqual(0);
	for (const entry of ['attr:data-theme', 'attr:class']) {
		expect(at(entry), `${entry} came after the body was added`).toBeLessThan(first(/^add:body$/));
		const sheet = first(/^add:(link|style)$/);
		if (sheet >= 0) expect(at(entry), `${entry} came after a stylesheet`).toBeLessThan(sheet);
	}

	// Every frame before the reveal draws the light page colour, from the first.
	const early = framesBeforeReveal(record.frames);
	expect(early.length, 'No frame came before the reveal').toBeGreaterThan(2);
	expect(
		[
			...new Set(
				early.filter((frame) => frame.background !== BACKGROUND.light).map((f) => f.background)
			)
		],
		'Frames before the reveal were not drawn on the light page colour'
	).toEqual([]);

	// Every frame that could paint anything is light, from the first.
	const paintable = record.frames.filter((frame) => frame.body || frame.sheets > 0);
	expect(paintable.length, 'No frame was recorded').toBeGreaterThan(0);
	expect(
		paintable.filter((frame) => frame.theme !== 'light').length,
		'Frames that could paint were not light'
	).toBe(0);

	// The page stays hidden in every frame before the footer's line has drawn. The delayed status
	// read makes such frames, so that an early reveal would have been seen.
	const waiting = paintable.filter((frame) => !frame.footer);
	expect(
		waiting.length,
		'No frame came before the footer, so the test proved nothing'
	).toBeGreaterThan(2);
	expect(
		waiting.filter((frame) => !frame.loading).length,
		'Frames showed the page before the footer had drawn'
	).toBe(0);

	// The one call that took the class off came after the footer's line had drawn.
	expect(record.reveals).toHaveLength(1);
	expect(record.reveals[0].footer, 'The class came off before the footer had drawn').toBe(true);

	// A later navigation never hides the page again, even while the next page's read is held back.
	await delay(page, '**/api/*/years*');
	const before = record.frames.length;
	await page.getByRole('link', { name: 'Years' }).click();
	await expect(page).toHaveURL(/\/years\/\d{4}$/);
	await expect(page.getByText(FOOTER_LINE)).toBeAttached();
	await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
	const after = (await readRecord(page)).frames.slice(before);
	expect(after.length).toBeGreaterThan(0);
	expect(after.filter((frame) => frame.loading).length, 'A navigation hid the page again').toBe(0);
	expect((await readRecord(page)).hides, 'The class was put on more than once').toHaveLength(1);
});

test('the page stays hidden until Inter has loaded, and shows once it has', async ({ page }) => {
	await page.addInitScript(recorder, {
		stored: null,
		holdFallback: true,
		fallbackMs: REVEAL_FALLBACK_MS,
		fadeAnimation: FADE_ANIMATION
	});
	await delayStatus(page);
	await delay(page, '**/*.woff2', FONT_DELAY_MS);
	await page.goto('/pace');
	await expect(page.getByText(FOOTER_LINE)).toBeVisible({ timeout: 10_000 });
	const record = await readRecord(page);

	// The footer drew well before the font arrived, so a reveal that skipped the font wait would
	// have shown in these frames.
	const fontOnly = record.frames.filter((frame) => frame.footer && !frame.font);
	expect(
		fontOnly.length,
		'No frame waited on the font alone, so the test proved nothing'
	).toBeGreaterThan(2);
	expect(
		record.frames
			.slice(record.frames.findIndex((frame) => frame.loading))
			.filter((frame) => !frame.font && !frame.loading).length,
		'Frames showed the page before Inter had loaded'
	).toBe(0);
	expect(record.reveals).toHaveLength(1);
	expect(record.reveals[0].font, 'The class came off before Inter had loaded').toBe(true);
	expect(record.reveals[0].footer).toBe(true);
});

test('with no stored choice the page draws dark, and the error page shows once drawn', async ({
	page
}) => {
	await page.addInitScript(recorder, {
		stored: null,
		holdFallback: true,
		fallbackMs: REVEAL_FALLBACK_MS,
		fadeAnimation: FADE_ANIMATION
	});
	await delayStatus(page);
	// A flight that the seed does not have, so its page is the error page.
	await page.goto('/flights/00000000-0000-4000-8000-000000000001');
	await expect(page.getByRole('heading', { name: 'Error 404' })).toBeAttached();
	await expect.poll(async () => (await htmlState(page)).loading).toBe(false);
	await settled(page);
	expect(await htmlState(page)).toEqual({ theme: 'dark', loading: false });
	const record = await readRecord(page);
	const early = framesBeforeReveal(record.frames);
	expect(early.length, 'No frame came before the reveal').toBeGreaterThan(2);
	expect(
		[
			...new Set(
				early.filter((frame) => frame.background !== BACKGROUND.dark).map((f) => f.background)
			)
		],
		'Frames before the reveal were not drawn on the dark page colour'
	).toEqual([]);
	expect(record.reveals).toHaveLength(1);
	expect(record.reveals[0].footer, 'The class came off before the footer had drawn').toBe(true);
});

test('the page shows after 3 seconds even when the app never loads', async ({ page }) => {
	await page.addInitScript(recorder, {
		stored: 'light',
		holdFallback: false,
		fallbackMs: REVEAL_FALLBACK_MS,
		fadeAnimation: FADE_ANIMATION
	});
	// Every script the shell asks for fails, as a failed chunk would.
	await page.route('**/*', (route) =>
		route.request().resourceType() === 'script' ? route.abort() : route.continue()
	);
	await page.goto('/pace', { waitUntil: 'domcontentloaded' });
	await expect.poll(async () => (await htmlState(page)).loading, { timeout: 10_000 }).toBe(false);
	// The first-paint style fades the page in at the fallback too, with no app stylesheet, and it
	// ends opaque.
	await settled(page);
	const { hides, reveals, animations } = await readRecord(page);
	expect(animations.filter((note) => note.type === 'animationstart')).toMatchObject([
		{ name: FADE_ANIMATION, target: 'body' }
	]);
	expect(hides).toHaveLength(1);
	expect(reveals.map((reveal) => reveal.footer)).toEqual([false]);
	// Measured in the page, from the moment the inline script put the class on. A timer never fires
	// early, and a little lateness is allowed for a busy host.
	const waited = reveals[0].at - hides[0].at;
	expect(waited).toBeGreaterThanOrEqual(REVEAL_FALLBACK_MS - 5);
	expect(waited).toBeLessThan(REVEAL_FALLBACK_MS + 1500);
	expect(hides[0].theme).toBe('light');
	await expect(page.getByText(FOOTER_LINE)).toHaveCount(0);
});

/** The frames from the first one drawn after the one call that took the class off. */
function framesAfterReveal(record: Record): Moment[] {
	expect(record.reveals).toHaveLength(1);
	return record.frames.filter((frame) => frame.at >= record.reveals[0].at);
}

/** The starts of the fade, on any element. */
function fadeStarts(record: Record): AnimationNote[] {
	return record.animations.filter(
		(note) => note.type === 'animationstart' && note.name === FADE_ANIMATION
	);
}

/**
 * How close to the fade's end an opacity is left out, in milliseconds. WebKit rounds the page's clock
 * to a millisecond, so a fade that has just ended can look up to that much short of its end at each
 * of the two times compared.
 */
const END_MARGIN_MS = 2;

/** True for a frame whose opacity was read while the fade still had time to run. */
function readMidFade({ fade }: Moment): boolean {
	return (
		fade !== null && (fade.start === null || fade.readAt - fade.start < FADE_MS - END_MARGIN_MS)
	);
}

/**
 * What is wrong with the fade after the reveal, and nothing for one fade that rises to opaque. A
 * fault about the opacity says how many fades had started, so that a log tells a fade that restarted
 * from a wrong reading (card #157). An opacity read between the end of the fade's time and WebKit's
 * handling of that end is not judged, as this file's header says. The fade's starts and its start time
 * are judged in every frame, so a restart in that gap still shows.
 */
function fadeFaults(record: Record): string[] {
	const reveals = record.reveals.length;
	if (reveals === 0) return ['The page was never revealed'];
	const shown = record.frames.filter((frame) => frame.at >= record.reveals[0].at);
	const starts = fadeStarts(record).length;
	const faults: string[] = [];
	if (reveals !== 1) faults.push(`The page was revealed ${reveals} times`);
	if (starts !== 1) faults.push(`The fade started ${starts} times`);
	const startTimes = [...new Set(shown.map((frame) => frame.fade?.start ?? null))].filter(
		(start) => start !== null
	);
	if (startTimes.length > 1) {
		faults.push(`The fade's start time changed: ${startTimes.join(', ')}`);
	}
	const judged = shown.filter((frame) => frame.fade === null || readMidFade(frame));
	for (const [i, frame] of judged.entries()) {
		const before = i === 0 ? 0 : Number(judged[i - 1].opacity);
		const ended = frame.fade === null && i > 0;
		const opacity = Number(frame.opacity);
		if (opacity < before || (ended && opacity !== 1)) {
			faults.push(
				`The opacity was ${before} and then ${opacity}, ` +
					`${Math.round(frame.at - record.reveals[0].at)} ms after the reveal, ` +
					`with ${starts} fade(s) started in all`
			);
		}
	}
	return faults;
}

/**
 * Shows SvelteKit's new-version notice, as a newer deployment would. `npm run dev` never checks
 * for a new version, so this calls, in the page, the same module instance of SvelteKit's state that
 * the app uses, which a response's `x-sveltekit-version` header calls in production.
 */
async function showNewVersionNotice(page: Page): Promise<void> {
	await page.evaluate(async () => {
		const url = performance
			.getEntriesByType('resource')
			.map((entry) => entry.name)
			.find((name) => /\/runtime\/app\/state\/client\.svelte\.js(\?|$)/.test(name));
		if (url === undefined) throw new Error("SvelteKit's state module was not loaded.");
		const state = (await import(/* @vite-ignore */ url)) as {
			notify_version: (version: string) => void;
		};
		state.notify_version('a-newer-version');
	});
	await expect(page.getByText('A newer version of this app is available.')).toBeVisible();
}

/** The most times a fade's test loads the page. */
const FADE_LOADS = 13;

/** How many frames were drawn while the fade still had time to run. */
function fadingFrames(record: Record): number {
	return record.frames.filter(readMidFade).length;
}

/**
 * Loads `/pace`, twice or more and at most `FADE_LOADS` times, until the loads' records are `enough` to
 * judge the fade by, and gives them, the last load's last. A frame is drawn only when the page's
 * thread is free, so a busy host or a cold cache can leave one load with a single frame, or none,
 * inside the 200 ms. A test MUST check for itself that the records were enough.
 */
async function loadsWithFade(
	page: Page,
	enough: (records: Record[]) => boolean
): Promise<Record[]> {
	const records: Record[] = [];
	while (records.length < 2 || (records.length < FADE_LOADS && !enough(records))) {
		await page.goto('/pace');
		await expect(page.getByText(FOOTER_LINE)).toBeVisible();
		await settled(page);
		await frames(page, FADE_MS);
		records.push(await readRecord(page));
	}
	return records;
}

/** True when the loads together drew enough frames mid-fade to see it rise. */
function sawFade(records: Record[]): boolean {
	return records.reduce((sum, record) => sum + fadingFrames(record), 0) > 5;
}

test('the page fades in once over 200 ms, on its own colour, and never again', async ({ page }) => {
	await page.addInitScript(recorder, {
		stored: null,
		holdFallback: true,
		fallbackMs: REVEAL_FALLBACK_MS,
		fadeAnimation: FADE_ANIMATION
	});
	const records = await loadsWithFade(page, sawFade);
	expect(sawFade(records), 'Too few frames were drawn mid-fade, so the test proved nothing').toBe(
		true
	);

	// In every load, one fade, rising, and exactly 1 from its end on.
	expect(records.map(fadeFaults)).toEqual(records.map(() => []));
	for (const { frames: seen, reveals } of records) {
		expect(Number(reveals[0].opacity), 'The page was not faded at the reveal').toBeLessThan(1);
		const over = seen.find((frame) => frame.at > reveals[0].at && frame.fade === null);
		if (over === undefined) throw new Error('No frame came after the fade.');
		expect(over.at - reveals[0].at).toBeLessThan(FADE_MS + 1000);
		// The fade lasts FADE_MS on its own clock, which WebKit can start a frame before the reveal.
		const start = seen.find((frame) => typeof frame.fade?.start === 'number')?.fade?.start;
		if (typeof start === 'number') {
			expect(over.at - start).toBeGreaterThanOrEqual(FADE_MS - END_MARGIN_MS);
		}
	}
	let record = records[records.length - 1];
	expect(fadeStarts(record)).toMatchObject([{ target: 'body' }]);
	expect(
		record.animations.filter((note) => note.type === 'animationend' && note.name === FADE_ANIMATION)
	).toMatchObject([{ target: 'body', elapsed: FADE_MS / 1000 }]);

	// No white frame: in every frame the page colour, the html element's background, is the dark
	// one and opaque, and the body's own background is the same colour or none, so only the content
	// fades.
	for (const frame of record.frames.filter((f) => f.root && f.body)) {
		expect(frame.background).toBe(BACKGROUND.dark);
		expect(frame.rootOpacity).toBe('1');
		expect([BACKGROUND.dark, 'rgba(0, 0, 0, 0)']).toContain(frame.bodyBackground);
	}

	// Nothing starts it again: a scheme change by the toggle, a navigation inside the app, and the
	// new-version notice, each followed by twice the fade's time.
	const settledAt = record.frames.length;
	await page.getByRole('button', { name: 'Switch to light' }).click();
	await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
	await frames(page, 2 * FADE_MS);
	await page.getByRole('link', { name: 'Years' }).click();
	await expect(page).toHaveURL(/\/years\/\d{4}$/);
	await expect(page.getByText(FOOTER_LINE)).toBeVisible();
	await frames(page, 2 * FADE_MS);
	await showNewVersionNotice(page);
	await frames(page, 2 * FADE_MS);
	record = await readRecord(page);
	const later = record.frames.slice(settledAt);
	expect(later.length).toBeGreaterThan(10);
	expect(
		later.filter((frame) => frame.opacity !== '1').map((frame) => frame.opacity),
		'The page faded again'
	).toEqual([]);
	expect(fadeStarts(record), 'The fade started more than once').toHaveLength(1);
	expect(await page.evaluate(() => document.body.getAnimations().length)).toBe(0);
});

test('the page fades in once, and not again when the 3-second fallback runs later (card #157)', async ({
	page
}) => {
	// Each load is watched for more than 3 seconds, and a busy host can need more than one.
	test.setTimeout(60_000);
	await page.addInitScript(recorder, {
		stored: null,
		holdFallback: false,
		fallbackMs: REVEAL_FALLBACK_MS,
		fadeAnimation: FADE_ANIMATION
	});
	// The app's own reveal MUST come first, with its fade over, or the fallback is the reveal itself.
	const revealedFirst = ({ reveals, fallbackAt }: Record) =>
		reveals.length > 0 && fallbackAt !== null && fallbackAt - reveals[0].at > 2 * FADE_MS;
	const records: Record[] = [];
	while (records.length < 5 && !records.some(revealedFirst)) {
		await page.goto('/pace');
		await expect
			.poll(async () => (await readRecord(page)).fallbackAt, { timeout: 10_000 })
			.not.toBeNull();
		await frames(page, 2 * FADE_MS);
		records.push(await readRecord(page));
	}
	expect(
		records.some(revealedFirst),
		'In no load did the app show the page before the fallback ran, so the test proved nothing'
	).toBe(true);
	expect(records.map(fadeFaults)).toEqual(records.map(() => []));
	for (const record of records) expect(record.hides).toHaveLength(1);
});

/**
 * Runs `act` in the page once, at a frame 20 ms or more into the fade, in every load after this call.
 * The recorder's own frame callback comes first, so it has noted that frame before `act` runs. It
 * has the recorder note the moment after `act` as a frame too, in the same task.
 */
async function duringFade(page: Page, act: 'restart' | 'hold past its end'): Promise<void> {
	await page.addInitScript(
		({ act, fadeAnimation, fadeMs }) => {
			const look = () => {
				const fade = (document.body?.getAnimations() ?? []).find(
					(animation) => (animation as CSSAnimation).animationName === fadeAnimation
				);
				const start = fade?.startTime as number | null | undefined;
				if (typeof start !== 'number' || performance.now() - start < 20) {
					requestAnimationFrame(look);
					return;
				}
				if (act === 'restart') {
					document.body.style.animationName = 'none';
					void getComputedStyle(document.body).animationName;
					document.body.style.animationName = '';
				} else {
					// Nothing else can run in this task, so WebKit cannot have handled the fade's end yet.
					while (performance.now() - start < fadeMs + 20);
				}
				(window as unknown as { __mdtNote: () => void }).__mdtNote();
			};
			requestAnimationFrame(look);
		},
		{ act, fadeAnimation: FADE_ANIMATION, fadeMs: FADE_MS }
	);
}

/** The frames whose opacity was below 1 although the fade's time was up. */
function misreadFrames(record: Record): Moment[] {
	return record.frames.filter(
		(frame) => frame.fade !== null && !readMidFade(frame) && frame.opacity !== '1'
	);
}

test('a fade that restarts is a fault, with how many fades started (card #157)', async ({
	page
}) => {
	await page.addInitScript(recorder, {
		stored: null,
		holdFallback: true,
		fallbackMs: REVEAL_FALLBACK_MS,
		fadeAnimation: FADE_ANIMATION
	});
	await duringFade(page, 'restart');
	const fell = /^The opacity was [\d.]+ and then [\d.]+, \d+ ms after the reveal, with 2 fade/;
	const found = (record: Record) => fadeFaults(record).some((fault) => fell.test(fault));
	const records = await loadsWithFade(page, (seen) => seen.some(found));
	const faults = fadeFaults(records.find(found) ?? records[records.length - 1]);
	expect(faults).toContain('The fade started 2 times');
	expect(faults).toContainEqual(expect.stringMatching(fell));
});

test("WebKit's old opacity at the end of one fade is not taken for a restart (card #157)", async ({
	page
}) => {
	await page.addInitScript(recorder, {
		stored: null,
		holdFallback: true,
		fallbackMs: REVEAL_FALLBACK_MS,
		fadeAnimation: FADE_ANIMATION
	});
	await duringFade(page, 'hold past its end');
	const misread = (seen: Record[]) => seen.some((record) => misreadFrames(record).length > 0);
	const records = await loadsWithFade(page, misread);
	expect(
		misread(records),
		'No load read an old opacity. If this WebKit no longer gives one, fadeFaults can judge every frame'
	).toBe(true);
	expect(records.map(fadeFaults)).toEqual(records.map(() => []));
});

test('with reduced motion the page appears at once, and a later change of it starts no fade', async ({
	page
}) => {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.addInitScript(recorder, {
		stored: 'light',
		holdFallback: true,
		fallbackMs: REVEAL_FALLBACK_MS,
		fadeAnimation: FADE_ANIMATION
	});
	await page.goto('/pace');
	await expect(page.getByText(FOOTER_LINE)).toBeVisible();
	await settled(page);
	await frames(page, 2 * FADE_MS);
	const shown = framesAfterReveal(await readRecord(page));
	expect(shown.length).toBeGreaterThan(5);
	expect(
		shown.filter((frame) => frame.opacity !== '1').map((frame) => frame.opacity),
		'The page faded under reduced motion'
	).toEqual([]);

	// Turning reduced motion off once the fade's time has passed does not start the fade.
	const before = (await readRecord(page)).frames.length;
	await page.emulateMedia({ reducedMotion: 'no-preference' });
	await frames(page, 2 * FADE_MS);
	const later = (await readRecord(page)).frames.slice(before);
	expect(later.length).toBeGreaterThan(5);
	expect(later.filter((frame) => frame.opacity !== '1').map((frame) => frame.opacity)).toEqual([]);
});

/** A computed colour, `rgb(r, g, b)`, as a hex value for `contrast`. */
function hex(colour: string): string {
	const parts = /^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/.exec(colour);
	if (parts === null) throw new Error(`Not a computed colour: ${colour}`);
	if (parts[4] !== undefined && Number(parts[4]) !== 1) throw new Error(`Not opaque: ${colour}`);
	return `#${parts
		.slice(1, 4)
		.map((part) => Number(part).toString(16).padStart(2, '0'))
		.join('')}`;
}

/** Opens `/pace` and waits until it is shown and still. */
async function openPace(page: Page): Promise<void> {
	await page.goto('/pace');
	await expect(page.getByText(FOOTER_LINE)).toBeVisible();
	await settled(page);
}

/** What a click on the toggle set by the end of its own task, and what the transition then did. */
interface ClickNote {
	/** `performance.now()` when the toggle's handler had returned. */
	at: number;
	stored: string | null;
	theme: string | null;
	/** True when a view transition was active once the handler had returned. */
	transition: boolean;
	/** When the html element's `data-theme` changed, by a mutation observer. */
	themeAt: number[];
	/** When the transition's pictures were taken and its animations started, or null with none. */
	readyAt: number | null;
	/** `data-theme` once the transition's update callback had run. */
	themeWhenUpdated: string | null;
	/** The transition's animations, while it ran. */
	animations: { pseudo: string; duration: string; easing: string }[];
	/** When the transition ended, or null with none. */
	finishedAt: number | null;
}

/**
 * Arms a listener that notes what the next click on the toggle set within its own task, and follows
 * the view transition it started, if any, to its end. Read it with `readClick`.
 */
async function noteNextClick(page: Page): Promise<void> {
	await page.evaluate(() => {
		const note: Partial<ClickNote> & { themeAt: number[]; done?: Promise<void> } = {
			themeAt: [],
			readyAt: null,
			finishedAt: null,
			themeWhenUpdated: null,
			animations: []
		};
		(window as unknown as { __mdtClick: typeof note }).__mdtClick = note;
		new MutationObserver(() => note.themeAt.push(performance.now())).observe(
			document.documentElement,
			{ attributes: true, attributeFilter: ['data-theme'] }
		);
		window.addEventListener(
			'click',
			() => {
				note.at = performance.now();
				note.stored = localStorage.getItem('mdt-theme');
				note.theme = document.documentElement.getAttribute('data-theme');
				const transition = document.activeViewTransition;
				note.transition = transition !== null;
				if (transition === null) return;
				note.done = (async () => {
					await transition.updateCallbackDone;
					note.themeWhenUpdated = document.documentElement.getAttribute('data-theme');
					await transition.ready;
					note.readyAt = performance.now();
					// A CSS animation's curve is its keyframes' easing, which the computed style names.
					note.animations = document
						.getAnimations()
						.map((animation) => (animation.effect as KeyframeEffect).pseudoElement ?? '')
						.filter((pseudo) => pseudo.startsWith('::view-transition'))
						.map((pseudo) => {
							const style = getComputedStyle(document.documentElement, pseudo);
							return {
								pseudo,
								duration: style.animationDuration,
								easing: style.animationTimingFunction
							};
						});
					await transition.finished;
					note.finishedAt = performance.now();
				})();
			},
			{ once: true }
		);
	});
}

/** The note of the last click, once its transition, if any, has ended. */
async function readClick(page: Page): Promise<ClickNote> {
	return page.evaluate(async () => {
		const note = (window as unknown as { __mdtClick: ClickNote & { done?: Promise<void> } })
			.__mdtClick;
		await note.done;
		// The promise itself cannot be sent back to the test.
		return { ...note, done: undefined };
	});
}

/** True while a view transition is active or any of its pictures is still animating. */
async function transitioning(page: Page): Promise<boolean> {
	return page.evaluate(
		() =>
			document.activeViewTransition !== null ||
			document
				.getAnimations()
				.some((animation) =>
					((animation.effect as KeyframeEffect).pseudoElement ?? '').startsWith('::view-transition')
				)
	);
}

test('the toggle shows a sun while dark and a moon while light, as an inline SVG, at 44 by 44 and 3:1 on the header', async ({
	page
}) => {
	await openPace(page);
	for (const [scheme, next, shape] of [
		['dark', 'light', 'sun'],
		['light', 'dark', 'moon']
	] as const) {
		const button = page.getByRole('button', { name: `Switch to ${next}`, exact: true });
		await expect(button).toBeVisible();
		await expect(button).toHaveAttribute('title', `Switch to ${next}`);
		await expect(button).not.toHaveAttribute('aria-pressed');
		const look = await button.evaluate((element) => {
			const svgs = element.querySelectorAll('svg');
			const svg = svgs[0];
			const header = element.closest('header');
			const parts = [...svg.querySelectorAll('circle, path')].map((shape) => {
				const style = getComputedStyle(shape);
				return { fill: style.fill, stroke: style.stroke };
			});
			const box = element.getBoundingClientRect();
			const style = getComputedStyle(element);
			return {
				svgs: svgs.length,
				shape: ['sun', 'moon'].filter((name) => svg.classList.contains(name)),
				hidden: svg.getAttribute('aria-hidden'),
				focusable: svg.getAttribute('focusable'),
				text: element.textContent,
				elements: [...svg.querySelectorAll('*')].map((child) => child.localName),
				parts,
				width: box.width,
				height: box.height,
				border: [style.borderTopWidth, style.borderTopStyle, style.borderTopColor],
				background: style.backgroundColor,
				header: header === null ? '' : getComputedStyle(header).backgroundColor
			};
		});
		expect(look.svgs).toBe(1);
		expect(look.shape).toEqual([shape]);
		expect(look.hidden).toBe('true');
		expect(look.focusable).toBe('false');
		// The icon is drawn by shapes, so the button holds no character of any font, emoji or not.
		expect(look.text).toMatch(/^\s*$/);
		expect(look.elements.every((name) => name === 'circle' || name === 'path')).toBe(true);
		expect(look.width).toBeGreaterThanOrEqual(44);
		expect(look.height).toBeGreaterThanOrEqual(44);
		expect(look.border.slice(0, 2)).toEqual(['2px', 'solid']);
		expect(hex(look.background), `${scheme}: the button's fill is not the header's`).toBe(
			hex(look.header)
		);
		const colours = [
			look.border[2],
			...look.parts.flatMap((part) => [part.fill, part.stroke].filter((c) => c !== 'none'))
		];
		expect(colours.length).toBeGreaterThan(1);
		for (const colour of colours) {
			expect(
				contrast(hex(colour), hex(look.header)),
				`${scheme}: ${colour} on ${look.header}`
			).toBeGreaterThanOrEqual(3);
		}
		await button.click();
		await settled(page);
		await expect(page.locator('html')).toHaveAttribute('data-theme', next);
	}
});

test('a click keeps the choice at once, redraws within a frame, and cross-fades over 200 ms', async ({
	page
}) => {
	await openPace(page);
	await noteNextClick(page);
	await page.getByRole('button', { name: 'Switch to light' }).click();
	const note = await readClick(page);

	// By the end of the click's own task the choice is stored and the transition has begun; the page
	// is still the old one, from which the browser takes its first picture.
	expect(note.stored).toBe('light');
	expect(note.transition, 'The click started no view transition').toBe(true);
	expect(note.theme).toBe('dark');
	// The attribute changed once, in the update callback, before the cross-fade's first frame, and
	// within a frame or so of the click (a little more is allowed for a busy host).
	expect(note.themeAt).toHaveLength(1);
	expect(note.themeWhenUpdated).toBe('light');
	expect(note.readyAt).not.toBeNull();
	expect(note.themeAt[0]).toBeLessThanOrEqual(note.readyAt!);
	expect(note.themeAt[0] - note.at).toBeLessThan(100);
	// The old picture fades out as the new one fades in, over FADE_MS with an ease curve.
	for (const pseudo of ['::view-transition-old(root)', '::view-transition-new(root)']) {
		const fades = note.animations.filter((animation) => animation.pseudo === pseudo);
		expect(fades.length, `No animation on ${pseudo}`).toBeGreaterThan(0);
		// Each value is repeated once for each of the picture's animations.
		for (const fade of fades) {
			expect(new Set(fade.duration.split(', '))).toEqual(new Set([`${FADE_MS / 1000}s`]));
			expect(new Set(fade.easing.split(', '))).toEqual(new Set(['ease']));
		}
	}
	for (const animation of note.animations) {
		expect(new Set(animation.duration.split(', ')), animation.pseudo).toEqual(
			new Set([`${FADE_MS / 1000}s`])
		);
	}
	expect(note.finishedAt! - note.readyAt!).toBeGreaterThanOrEqual(FADE_MS - 5);

	// Settled after it, in the new scheme, with the new icon.
	await settled(page);
	expect(await transitioning(page)).toBe(false);
	expect(await htmlState(page)).toEqual({ theme: 'light', loading: false });
	await expect(page.getByRole('button', { name: 'Switch to dark' })).toBeVisible();
	await expect(page.locator('.theme-toggle svg.moon')).toHaveCount(1);
});

test('the page is mid-transition just after a click, and the checks wait until it has settled', async ({
	page
}) => {
	await openPace(page);
	await page.getByRole('button', { name: 'Switch to light' }).click();
	const during = await page.evaluate(async () => {
		await document.activeViewTransition?.ready;
		return {
			active: document.activeViewTransition !== null,
			pictures: document
				.getAnimations()
				.map((animation) => (animation.effect as KeyframeEffect).pseudoElement)
				.filter((pseudo) => pseudo?.startsWith('::view-transition'))
		};
	});
	expect(during.active, 'No transition was active just after the click').toBe(true);
	expect(during.pictures).toEqual(
		expect.arrayContaining(['::view-transition-old(root)', '::view-transition-new(root)'])
	);
	expect(await page.evaluate(pageIsSettled, SETTLED_NAMES)).toBe(false);
	await settled(page);
	expect(await transitioning(page)).toBe(false);
	expect((await htmlState(page)).theme).toBe('light');
});

test('a reload in the middle of the cross-fade keeps the choice', async ({ page }) => {
	await openPace(page);
	await page.getByRole('button', { name: 'Switch to light' }).click();
	await page.reload();
	await expect(page.getByRole('button', { name: 'Switch to dark' })).toBeVisible();
	await settled(page);
	expect((await htmlState(page)).theme).toBe('light');
});

test('a second click during the cross-fade leaves the page in the scheme of the last click', async ({
	page
}) => {
	await openPace(page);
	// Two clicks in one task, before the first transition has taken its picture.
	await page.locator('.theme-toggle').evaluate((button: HTMLElement) => {
		button.click();
		button.click();
	});
	await settled(page);
	expect(await htmlState(page)).toEqual({ theme: 'dark', loading: false });
	expect(await page.evaluate(() => localStorage.getItem('mdt-theme'))).toBe('dark');
	await expect(page.getByRole('button', { name: 'Switch to light' })).toBeVisible();

	// A second click while the first transition's pictures are fading.
	await page.getByRole('button', { name: 'Switch to light' }).click();
	const midway = await page.evaluate(async () => {
		await document.activeViewTransition?.ready;
		return document.activeViewTransition !== null;
	});
	expect(midway).toBe(true);
	await page.locator('.theme-toggle').click();
	await settled(page);
	expect(await htmlState(page)).toEqual({ theme: 'dark', loading: false });
	expect(await page.evaluate(() => localStorage.getItem('mdt-theme'))).toBe('dark');
	await expect(page.getByRole('button', { name: 'Switch to light' })).toBeVisible();
	await expect(page.locator('.theme-toggle svg.sun')).toHaveCount(1);
});

test('with reduced motion, or without the API, a click changes the scheme at once', async ({
	browser
}) => {
	for (const way of ['reduced motion', 'no API'] as const) {
		const context = await browser.newContext({
			viewport: { width: 402, height: 874 },
			reducedMotion: way === 'reduced motion' ? 'reduce' : 'no-preference'
		});
		try {
			const page = await context.newPage();
			if (way === 'no API') {
				await page.addInitScript(() => {
					delete (Document.prototype as Partial<Document>).startViewTransition;
				});
			}
			await openPace(page);
			if (way === 'no API') {
				expect(await page.evaluate(() => 'startViewTransition' in document)).toBe(false);
			}
			await noteNextClick(page);
			await page.getByRole('button', { name: 'Switch to light' }).click();
			const note = await readClick(page);
			expect(note, way).toMatchObject({ stored: 'light', theme: 'light', transition: false });
			await frames(page, 2 * FADE_MS);
			expect(await transitioning(page), way).toBe(false);
			await expect(page.getByRole('button', { name: 'Switch to dark' })).toBeVisible();
		} finally {
			await context.close();
		}
	}
});

test('no transition runs on page load, on a navigation, or when a check sets data-theme itself', async ({
	page
}) => {
	await page.addInitScript(watchTransitions);
	const calls = async () => (await watched(page)).transitions;
	await openPace(page);
	await page.getByRole('link', { name: 'Years' }).click();
	await expect(page).toHaveURL(/\/years\/\d{4}$/);
	await expect(page.getByText(FOOTER_LINE)).toBeVisible();
	await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
	await frames(page, 2 * FADE_MS);
	expect(await calls()).toEqual([]);
	expect(await transitioning(page)).toBe(false);
	await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
	await page.getByRole('button', { name: 'Switch to light' }).click();
	await settled(page);
	expect(await calls()).toEqual([new URL(page.url()).pathname]);
});

/**
 * Notes, from before the page's scripts run, each view transition started and how many listeners of
 * a click or a press the window has in the capture phase. Read them with `watched`.
 */
function watchTransitions() {
	const notes = { transitions: [] as string[], listeners: 0 };
	(window as unknown as { __mdtWatched: typeof notes }).__mdtWatched = notes;
	const start = Object.getOwnPropertyDescriptor(Document.prototype, 'startViewTransition')
		?.value as (this: Document, ...args: unknown[]) => ViewTransition;
	Document.prototype.startViewTransition = function (this: Document, ...args: unknown[]) {
		notes.transitions.push(location.pathname);
		return start.apply(this, args);
	};
	const capture = (options: unknown) =>
		options === true ||
		(typeof options === 'object' && options !== null && 'capture' in options && !!options.capture);
	const add = window.addEventListener.bind(window);
	const remove = window.removeEventListener.bind(window);
	const types = ['click', 'pointerdown', 'pointerup', 'pointercancel'];
	const live = new Map(types.map((type) => [type, new Set<unknown>()]));
	const count = () => {
		notes.listeners = [...live.values()].reduce((sum, listeners) => sum + listeners.size, 0);
	};
	window.addEventListener = ((type: string, listener: unknown, options?: unknown) => {
		if (capture(options)) live.get(type)?.add(listener);
		count();
		add(type, listener as EventListener, options as AddEventListenerOptions);
	}) as typeof window.addEventListener;
	window.removeEventListener = ((type: string, listener: unknown, options?: unknown) => {
		if (capture(options)) live.get(type)?.delete(listener);
		count();
		remove(type, listener as EventListener, options as EventListenerOptions);
	}) as typeof window.removeEventListener;
}

async function watched(page: Page): Promise<{ transitions: string[]; listeners: number }> {
	return page.evaluate(
		() =>
			(window as unknown as { __mdtWatched: { transitions: string[]; listeners: number } })
				.__mdtWatched
	);
}

/**
 * Makes the cross-fade last 5 seconds, so that a test can act in the middle of it on any host. The
 * test's own rule overrides the global stylesheet's time and changes nothing else. It gives a
 * function that takes the rule away again.
 */
async function lengthenCrossFade(page: Page): Promise<() => Promise<void>> {
	const style = await page.addStyleTag({
		content:
			'::view-transition-group(root), ::view-transition-old(root), ::view-transition-new(root) ' +
			'{ animation-duration: 5s !important; }'
	});
	return async () => {
		await style.evaluate((element) => element.parentNode?.removeChild(element));
	};
}

/** The centre of the toggle, in the viewport's coordinates. */
async function toggleCentre(page: Page): Promise<{ x: number; y: number }> {
	const box = await page.locator('.theme-toggle').boundingBox();
	if (box === null) throw new Error('The toggle has no box.');
	return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** The scheme drawn, the stored choice, and whether a view transition is active, read at once. */
async function now(page: Page) {
	return page.evaluate(() => ({
		theme: document.documentElement.getAttribute('data-theme'),
		stored: localStorage.getItem('mdt-theme'),
		active: document.activeViewTransition !== null
	}));
}

/** Clicks the toggle with the mouse, and waits until the cross-fade has redrawn the page. */
async function clickIntoCrossFade(page: Page, scheme: string): Promise<void> {
	const centre = await toggleCentre(page);
	await page.mouse.click(centre.x, centre.y);
	expect((await now(page)).active, 'The click started no cross-fade').toBe(true);
	await page.waitForFunction(
		(wanted) => document.documentElement.getAttribute('data-theme') === wanted,
		scheme
	);
	expect(await now(page)).toEqual({ theme: scheme, stored: scheme, active: true });
}

test('a real second click during the cross-fade changes the scheme at once, with no second fade', async ({
	page
}) => {
	await page.addInitScript(watchTransitions);
	await openPace(page);
	// The click listeners on the window in the capture phase that the page had before the toggle's.
	const base = (await watched(page)).listeners;
	await lengthenCrossFade(page);
	await clickIntoCrossFade(page, 'light');
	// WebKit hit-tests the html element during the cross-fade, so this click reaches the toggle only
	// through its capture-phase listener.
	const centre = await toggleCentre(page);
	await page.mouse.click(centre.x, centre.y);
	expect(await now(page)).toEqual({ theme: 'dark', stored: 'dark', active: false });
	expect(await watched(page)).toEqual({ transitions: ['/pace'], listeners: base });
	await expect(page.getByRole('button', { name: 'Switch to light' })).toBeVisible();
	await expect(page.locator('.theme-toggle svg.sun')).toHaveCount(1);
});

test('a key press during the cross-fade changes the scheme at once, so the last press wins', async ({
	page
}) => {
	await page.addInitScript(watchTransitions);
	await openPace(page);
	// The click listeners on the window in the capture phase that the page had before the toggle's.
	const base = (await watched(page)).listeners;
	await lengthenCrossFade(page);
	await page.locator('.theme-toggle').focus();
	await page.keyboard.press('Enter');
	expect((await now(page)).active, 'The key press started no cross-fade').toBe(true);
	await page.keyboard.press('Space');
	expect(await now(page)).toEqual({ theme: 'dark', stored: 'dark', active: false });
	await page.keyboard.press('Enter');
	expect((await now(page)).stored).toBe('light');
	expect((await watched(page)).transitions).toEqual(['/pace', '/pace']);
	// The last cross-fade may not have redrawn the page yet. Skipping it then ends it at once, so the
	// page counts as settled, but the browser runs its update callback, which sets the scheme, only in
	// a later task (card #135). So this waits for the cross-fade's own end, which follows the callback.
	await page.evaluate(async () => {
		const crossFade = document.activeViewTransition;
		crossFade?.skipTransition();
		await crossFade?.finished;
	});
	expect(await now(page)).toEqual({ theme: 'light', stored: 'light', active: false });
	expect((await watched(page)).listeners).toBe(base);
});

test('during the cross-fade a click outside the toggle changes nothing, and the listener goes when it ends', async ({
	page
}) => {
	await page.addInitScript(watchTransitions);
	await openPace(page);
	// The click listeners on the window in the capture phase that the page had before the toggle's.
	const base = (await watched(page)).listeners;
	const brand = await page.locator('.brand').boundingBox();
	if (brand === null) throw new Error('The brand has no box.');
	const clickBrand = () => page.mouse.click(brand.x + brand.width / 2, brand.y + brand.height / 2);

	// A skipped cross-fade removes the listener.
	const restore = await lengthenCrossFade(page);
	await clickIntoCrossFade(page, 'light');
	expect((await watched(page)).listeners).toBeGreaterThan(base);
	await clickBrand();
	expect(await now(page)).toEqual({ theme: 'light', stored: 'light', active: true });
	await page.evaluate(() => document.activeViewTransition?.skipTransition());
	await settled(page);
	expect((await watched(page)).listeners).toBe(base);

	// So does one that ends on its own, at its own time.
	await restore();
	await page.getByRole('button', { name: 'Switch to dark' }).click();
	await settled(page);
	expect((await watched(page)).listeners).toBe(base);
	await clickBrand();
	await frames(page, 2 * FADE_MS);
	expect(await now(page)).toEqual({ theme: 'dark', stored: 'dark', active: false });
	expect((await watched(page)).transitions).toHaveLength(2);
});

test('a click that does reach the button during the cross-fade acts once', async ({ page }) => {
	await page.addInitScript(watchTransitions);
	await openPace(page);
	await lengthenCrossFade(page);
	await clickIntoCrossFade(page, 'light');
	// A click at the toggle's centre, delivered to the button itself, as another browser might.
	const centre = await toggleCentre(page);
	await page.locator('.theme-toggle').evaluate((button, { x, y }) => {
		button.dispatchEvent(
			new MouseEvent('click', { bubbles: true, cancelable: true, clientX: x, clientY: y })
		);
	}, centre);
	expect(await now(page)).toEqual({ theme: 'dark', stored: 'dark', active: false });
	expect((await watched(page)).transitions).toEqual(['/pace']);
});

test('four presses before the browser redraws each act once, so none is lost (#135)', async ({
	page
}) => {
	await page.addInitScript(watchTransitions);
	await openPace(page);
	const base = (await watched(page)).listeners;
	// All in one task, so that the first cross-fade, which the second press skips, has not ended when
	// the third press starts another. The first three are at 0, 0, as a scripted click() is, so no
	// cross-fade's listener takes them, and the last is at the toggle's centre, where one does. A real
	// key press on the toggle is at its centre too, so this order of events needs scripted clicks.
	const centre = await toggleCentre(page);
	const presses = await page.locator('.theme-toggle').evaluate((button: HTMLElement, { x, y }) => {
		const { __mdtWatched: notes } = window as unknown as { __mdtWatched: { listeners: number } };
		const press = (clientX: number, clientY: number) => {
			button.dispatchEvent(
				new MouseEvent('click', { bubbles: true, cancelable: true, clientX, clientY })
			);
			return { stored: localStorage.getItem('mdt-theme'), listeners: notes.listeners };
		};
		return [press(0, 0), press(0, 0), press(0, 0), press(x, y)];
	}, centre);
	expect(presses.map((press) => press.stored)).toEqual(['light', 'dark', 'light', 'dark']);
	// Each press that skips a cross-fade removes its listeners at once, before the cross-fade has ended.
	expect(presses.map((press) => press.listeners > base)).toEqual([true, false, true, false]);
	await frames(page, 2 * FADE_MS);
	expect(await now(page)).toEqual({ theme: 'dark', stored: 'dark', active: false });
	expect(await watched(page)).toEqual({ transitions: ['/pace', '/pace'], listeners: base });
});

/** What the page was doing at a pointer event, as `notePointer` keeps it. */
interface PointerNote {
	type: string;
	theme: string | null;
	/** True while a view transition is active. */
	active: boolean;
}

/** Notes, from before the page's scripts run, each press and release. Read them with `lastNotes`. */
function notePointer() {
	const notes: PointerNote[] = [];
	(window as unknown as { __mdtPointer: PointerNote[] }).__mdtPointer = notes;
	for (const type of ['pointerdown', 'pointerup']) {
		window.addEventListener(
			type,
			() =>
				notes.push({
					type,
					theme: document.documentElement.getAttribute('data-theme'),
					active: document.activeViewTransition !== null
				}),
			true
		);
	}
}

async function lastPointerNote(page: Page): Promise<PointerNote | undefined> {
	return page.evaluate(() =>
		(window as unknown as { __mdtPointer: PointerNote[] }).__mdtPointer.at(-1)
	);
}

/** How many times a test presses the toggle again for a press that comes at the moment it wants. */
const PRESS_ATTEMPTS = 20;

/**
 * Clicks the toggle with the mouse and presses it again, and gives the scheme from before the click
 * once that second press, which is still held, came at the moment `when` names: `before the redraw`
 * of the icon, or `in the fade` after it. The page itself notes the moment. A press that came at
 * another moment is released and proves nothing, so it is tried again, after another delay.
 */
async function holdPress(page: Page, when: 'before the redraw' | 'in the fade'): Promise<string> {
	const centre = await toggleCentre(page);
	await page.mouse.move(centre.x, centre.y);
	for (let attempt = 0; attempt < PRESS_ATTEMPTS; attempt += 1) {
		await settled(page);
		const before = (await now(page)).theme ?? '';
		if (when === 'in the fade') {
			await page.mouse.click(centre.x, centre.y);
			// Nothing is read from the page here, because that can take longer than the fade.
			await new Promise((resolve) => setTimeout(resolve, 40 + 30 * (attempt % 5)));
			await page.mouse.down();
		} else {
			// Sent together, so that the second press comes before the browser's next frame.
			await Promise.all([page.mouse.down(), page.mouse.up(), page.mouse.down()]);
		}
		const press = await lastPointerNote(page);
		const redrawn = press?.theme !== before;
		if (press?.active === true && redrawn === (when === 'in the fade')) return before;
		await page.mouse.up();
	}
	throw new Error(`No press came ${when}, so the test proved nothing.`);
}

/** Ends the cross-fade as its own time would, by finishing its animations, and waits for its end. */
async function endCrossFade(page: Page): Promise<void> {
	await page.evaluate(async () => {
		const crossFade = document.activeViewTransition;
		await crossFade?.ready;
		for (const animation of document.getAnimations()) {
			const pseudo = (animation.effect as KeyframeEffect).pseudoElement ?? '';
			if (pseudo.startsWith('::view-transition')) animation.finish();
		}
		await crossFade?.finished;
	});
	expect((await now(page)).active).toBe(false);
}

/** A point on the header's brand, which is off the toggle and does nothing on `/pace`. */
async function brandCentre(page: Page): Promise<{ x: number; y: number }> {
	const box = await page.locator('.brand').boundingBox();
	if (box === null) throw new Error('The brand has no box.');
	return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Opens `/pace` with every watcher on, and gives the window's count of listeners at rest. */
async function openWatched(page: Page): Promise<number> {
	await page.addInitScript(notePointer);
	await page.addInitScript(watchTransitions);
	await openPace(page);
	return (await watched(page)).listeners;
}

for (const when of ['in the fade', 'before the redraw'] as const) {
	test(`a press ${when} that is held past the end of the cross-fade changes the scheme once (#140)`, async ({
		page
	}) => {
		const base = await openWatched(page);
		const before = await holdPress(page, when);
		const other = before === 'dark' ? 'light' : 'dark';
		await settled(page);
		// The press alone has changed nothing.
		expect(await now(page)).toEqual({ theme: other, stored: other, active: false });
		const started = (await watched(page)).transitions.length;
		await page.mouse.up();
		expect(await lastPointerNote(page)).toEqual({ type: 'pointerup', theme: other, active: false });
		expect((await now(page)).stored, 'The held press was lost').toBe(before);
		await settled(page);
		expect(await now(page)).toEqual({ theme: before, stored: before, active: false });
		const { transitions, listeners } = await watched(page);
		expect(transitions).toHaveLength(started + 1);
		expect(listeners).toBe(base);
	});
}

test('a press before the icon is redrawn, released during the cross-fade, changes the scheme once (#140)', async ({
	page
}) => {
	const base = await openWatched(page);
	await lengthenCrossFade(page);
	const before = await holdPress(page, 'before the redraw');
	const other = before === 'dark' ? 'light' : 'dark';
	await page.waitForFunction(
		(wanted) => document.documentElement.getAttribute('data-theme') === wanted,
		other
	);
	expect(await now(page)).toEqual({ theme: other, stored: other, active: true });
	const started = (await watched(page)).transitions.length;
	await page.mouse.up();
	expect(await lastPointerNote(page)).toEqual({ type: 'pointerup', theme: other, active: true });
	expect(await now(page)).toEqual({ theme: before, stored: before, active: false });
	const { transitions, listeners } = await watched(page);
	expect(transitions).toHaveLength(started);
	expect(listeners).toBe(base);
});

for (const released of ['during', 'after'] as const) {
	test(`a press dragged off the toggle and released ${released} the cross-fade changes nothing (#140)`, async ({
		page
	}) => {
		const base = await openWatched(page);
		await lengthenCrossFade(page);
		await clickIntoCrossFade(page, 'light');
		const brand = await brandCentre(page);
		await page.mouse.down();
		await page.mouse.move(brand.x, brand.y, { steps: 4 });
		if (released === 'after') {
			await endCrossFade(page);
			expect((await watched(page)).listeners).toBeGreaterThan(base);
		}
		await page.mouse.up();
		if (released === 'during') await endCrossFade(page);
		expect(await now(page)).toEqual({ theme: 'light', stored: 'light', active: false });
		expect(await watched(page)).toEqual({ transitions: ['/pace'], listeners: base });

		// The next click on the toggle is an ordinary one.
		const centre = await toggleCentre(page);
		await page.mouse.click(centre.x, centre.y);
		expect((await now(page)).stored).toBe('dark');
	});
}

test('a press that starts off the toggle and ends on it after the cross-fade changes nothing (#140)', async ({
	page
}) => {
	const base = await openWatched(page);
	await lengthenCrossFade(page);
	const centre = await toggleCentre(page);
	const brand = await brandCentre(page);
	await clickIntoCrossFade(page, 'light');
	await page.mouse.move(brand.x, brand.y);
	await page.mouse.down();
	await endCrossFade(page);
	expect((await watched(page)).listeners).toBe(base);
	await page.mouse.move(centre.x, centre.y, { steps: 4 });
	await page.mouse.up();
	expect(await now(page)).toEqual({ theme: 'light', stored: 'light', active: false });
});

test('a held press that the browser cancels changes nothing and leaves no listener (#140)', async ({
	page
}) => {
	const base = await openWatched(page);
	await lengthenCrossFade(page);
	await page.evaluate(() => {
		window.addEventListener('pointerdown', (event) => {
			(window as unknown as { __mdtPointerId: number }).__mdtPointerId = event.pointerId;
		});
	});
	await clickIntoCrossFade(page, 'light');
	await page.mouse.down();
	await endCrossFade(page);
	expect((await watched(page)).listeners).toBeGreaterThan(base);
	await page.evaluate(() => {
		const { __mdtPointerId: pointerId } = window as unknown as { __mdtPointerId: number };
		document.documentElement.dispatchEvent(
			new PointerEvent('pointercancel', { bubbles: true, pointerId, isPrimary: true })
		);
	});
	expect((await watched(page)).listeners).toBe(base);
	await page.mouse.up();
	expect(await now(page)).toEqual({ theme: 'light', stored: 'light', active: false });
});

test('a key held past the end of the cross-fade, or pressed while the pointer is held, acts once (#140)', async ({
	page
}) => {
	const base = await openWatched(page);
	await lengthenCrossFade(page);
	const toggle = page.locator('.theme-toggle');
	await toggle.focus();
	await page.keyboard.press('Enter');
	await page.waitForFunction(() => document.documentElement.dataset.theme === 'light');
	await page.keyboard.down('Space');
	await endCrossFade(page);
	expect((await now(page)).stored).toBe('light');
	expect((await watched(page)).listeners).toBe(base);
	await page.keyboard.up('Space');
	expect((await now(page)).stored).toBe('dark');
	await endCrossFade(page);
	expect(await now(page)).toEqual({ theme: 'dark', stored: 'dark', active: false });

	// Both the key and the pointer's click count, whichever cross-fade the release comes in or after.
	for (const keys of [1, 2]) {
		const before = (await now(page)).stored;
		const other = before === 'dark' ? 'light' : 'dark';
		await clickIntoCrossFade(page, other);
		await page.mouse.down();
		await toggle.focus();
		let expected = other;
		for (let key = 0; key < keys; key += 1) {
			await page.keyboard.press('Enter');
			expected = expected === 'dark' ? 'light' : 'dark';
			expect((await now(page)).stored).toBe(expected);
		}
		// The first key skipped the cross-fade, and a second one starts another.
		expect((await now(page)).active).toBe(keys === 2);
		await page.mouse.up();
		expected = expected === 'dark' ? 'light' : 'dark';
		expect((await now(page)).stored).toBe(expected);
		await endCrossFade(page);
		expect(await now(page)).toEqual({ theme: expected, stored: expected, active: false });
		expect((await watched(page)).listeners).toBe(base);
	}
});

test('under reduced motion a held press changes the scheme once, with no listener (#140)', async ({
	page
}) => {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	const base = await openWatched(page);
	const centre = await toggleCentre(page);
	await page.mouse.move(centre.x, centre.y);
	await Promise.all([page.mouse.down(), page.mouse.up(), page.mouse.down()]);
	expect(await now(page)).toEqual({ theme: 'light', stored: 'light', active: false });
	await frames(page, 2 * FADE_MS);
	expect(await now(page)).toEqual({ theme: 'light', stored: 'light', active: false });
	await page.mouse.up();
	expect(await now(page)).toEqual({ theme: 'dark', stored: 'dark', active: false });
	expect(await watched(page)).toEqual({ transitions: [], listeners: base });
});

test('a touch during the cross-fade, or held past its end, changes the scheme once (#140)', async ({
	page
}) => {
	const base = await openWatched(page);
	await lengthenCrossFade(page);
	const centre = await toggleCentre(page);
	const redrawn = (scheme: string) =>
		page.waitForFunction((wanted) => document.documentElement.dataset.theme === wanted, scheme);
	// Real taps: one that starts a cross-fade, and one in the middle of it.
	await page.touchscreen.tap(centre.x, centre.y);
	await redrawn('light');
	expect((await now(page)).active).toBe(true);
	await page.touchscreen.tap(centre.x, centre.y);
	expect(await now(page)).toEqual({ theme: 'dark', stored: 'dark', active: false });
	expect((await watched(page)).listeners).toBe(base);

	/**
	 * Sends an event of a touch to the html element, as WebKit does for one that began during the
	 * cross-fade. A touch's click comes after its release, as a mouse's click of another pointer id.
	 */
	const send = (type: string) =>
		page.evaluate(
			({ type, x, y }) => {
				const at = { bubbles: true, cancelable: true, clientX: x, clientY: y, isPrimary: true };
				document.documentElement.dispatchEvent(
					type === 'click'
						? new PointerEvent(type, { ...at, pointerId: 1, pointerType: 'mouse', detail: 1 })
						: new PointerEvent(type, { ...at, pointerId: 7, pointerType: 'touch' })
				);
			},
			{ type, ...centre }
		);
	await page.touchscreen.tap(centre.x, centre.y);
	await redrawn('light');
	await send('pointerdown');
	await endCrossFade(page);
	await send('pointerup');
	expect((await now(page)).stored).toBe('light');
	await send('click');
	expect((await now(page)).stored).toBe('dark');
	await redrawn('dark');
	await endCrossFade(page);
	expect((await watched(page)).listeners).toBe(base);

	// A touch whose click never comes, such as a long press, leaves no listener behind.
	await page.touchscreen.tap(centre.x, centre.y);
	await redrawn('light');
	await send('pointerdown');
	await endCrossFade(page);
	await send('pointerup');
	expect((await watched(page)).listeners).toBeGreaterThan(base);
	await frames(page, CLICK_WAIT_MS + 100);
	expect((await watched(page)).listeners).toBe(base);
	expect(await now(page)).toEqual({ theme: 'light', stored: 'light', active: false });
});

test('a click while the page is still fading in changes the scheme at once, with no cross-fade', async ({
	page
}) => {
	await page.addInitScript(watchTransitions);
	// The fade-in lasts 5 seconds, so that the click lands inside it on any host.
	await page.addInitScript(() => {
		document.addEventListener('DOMContentLoaded', () => {
			const style = document.createElement('style');
			style.textContent =
				'html[data-theme]:not(.mdt-loading) body { animation-duration: 5s !important; }';
			document.head.appendChild(style);
		});
	});
	await page.goto('/pace');
	await expect(page.getByText(FOOTER_LINE)).toBeAttached();
	await expect.poll(async () => (await htmlState(page)).loading).toBe(false);
	expect(await page.evaluate(() => document.body.getAnimations().length)).toBe(1);
	const centre = await toggleCentre(page);
	await page.mouse.click(centre.x, centre.y);
	expect(await now(page)).toEqual({ theme: 'light', stored: 'light', active: false });
	expect((await watched(page)).transitions).toEqual([]);
});

test('the toggle switches the scheme and keeps the choice, with no reload', async ({ page }) => {
	await openPace(page);
	expect((await htmlState(page)).theme).toBe('dark');
	await page.evaluate(() => {
		(window as unknown as { __sameDocument: boolean }).__sameDocument = true;
	});

	await page.getByRole('button', { name: 'Switch to light' }).click();
	await settled(page);
	expect(await htmlState(page)).toEqual({ theme: 'light', loading: false });
	expect(await page.evaluate(() => localStorage.getItem('mdt-theme'))).toBe('light');
	await expect(page.getByRole('button', { name: 'Switch to dark' })).toBeVisible();
	expect(
		await page.evaluate(() => (window as unknown as { __sameDocument?: boolean }).__sameDocument)
	).toBe(true);

	await page.reload();
	await expect(page.getByRole('button', { name: 'Switch to dark' })).toBeVisible();
	expect((await htmlState(page)).theme).toBe('light');

	await settled(page);
	await page.getByRole('button', { name: 'Switch to dark' }).click();
	await settled(page);
	expect((await htmlState(page)).theme).toBe('dark');
	expect(await page.evaluate(() => localStorage.getItem('mdt-theme'))).toBe('dark');
});

test('the header does not scroll sideways at 320, 402 or 1280 pixels, in either scheme', async ({
	page
}) => {
	for (const width of [320, 402, 1280]) {
		await page.setViewportSize({ width, height: 874 });
		for (const path of ['/pace', '/years']) {
			for (const scheme of ['dark', 'light']) {
				await page.addInitScript((wanted) => localStorage.setItem('mdt-theme', wanted), scheme);
				await page.goto(path);
				await expect(page.getByText(FOOTER_LINE)).toBeVisible();
				await settled(page);
				const { scroll, client } = await page.evaluate(() => ({
					scroll: document.documentElement.scrollWidth,
					client: document.documentElement.clientWidth
				}));
				expect(scroll, `${path}, ${scheme}, ${width}px`).toBeLessThanOrEqual(client);
			}
		}
	}
});

test('a refused browser keeps its notice visible, and nothing is hidden', async ({ page }) => {
	await page.addInitScript(() => {
		window.localStorage.setItem('mdt-theme', 'light');
		delete (Promise as { try?: unknown }).try;
	});
	await page.goto('/pace');
	await expect(page.getByRole('alert')).toContainText('This app needs a current version of');
	expect(await htmlState(page)).toEqual({ theme: null, loading: false });
	// Nothing fades: the fade's rule never applies, so the notice is opaque from the start.
	await expect(page.locator('body')).toHaveCSS('animation-name', 'none');
	await expect(page.locator('body')).toHaveCSS('opacity', '1');
	// No fallback was armed either, so nothing changes later.
	await page.waitForTimeout(REVEAL_FALLBACK_MS + 500);
	expect(await htmlState(page)).toEqual({ theme: null, loading: false });
});

test('with JavaScript off nothing is hidden, and the notice shows', async ({ browser }) => {
	const context = await browser.newContext({ javaScriptEnabled: false });
	try {
		const page = await context.newPage();
		await page.goto('/pace');
		await expect(page.getByRole('alert')).toHaveText(
			'This app needs JavaScript. Turn it on and reload the page.'
		);
		await expect(page.getByRole('alert')).toBeVisible();
		expect(await page.locator('html').getAttribute('class')).toBeNull();
		expect(await page.locator('html').getAttribute('data-theme')).toBeNull();
		// Nothing fades: the fade's rule never applies, so the notice is opaque from the start.
		await expect(page.locator('body')).toHaveCSS('animation-name', 'none');
		await expect(page.locator('body')).toHaveCSS('opacity', '1');
	} finally {
		await context.close();
	}
});

test("every page's raw HTML carries the no-JavaScript notice inside noscript", async ({
	request
}) => {
	for (const path of PAGES) {
		const response = await request.get(path, { headers: { accept: 'text/html' } });
		expect(response.status(), `${path} did not answer 200`).toBe(200);
		expect(await response.text(), `${path} lacks the notice inside noscript`).toMatch(
			NOSCRIPT_NOTICE
		);
	}
});

test('with JavaScript on the no-JavaScript notice is not shown', async ({ page }) => {
	await page.goto('/pace');
	await expect(page.getByText(FOOTER_LINE)).toBeVisible();
	await expect(page.getByText('This app needs JavaScript')).toHaveCount(0);
});
