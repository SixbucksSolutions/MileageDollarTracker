// Checks in WebKit that the chosen scheme draws on the first frame and that the page stays hidden
// until it is stable (card #113).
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
import { expect, test, type Page } from '@playwright/test';
import { REVEAL_FALLBACK_MS } from '../src/lib/scheme.ts';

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
}

/** Installs the recorder. It runs in the page, before the page's own scripts. */
function recorder({
	stored,
	holdFallback,
	fallbackMs
}: {
	stored: string | null;
	holdFallback: boolean;
	fallbackMs: number;
}) {
	if (stored !== null) window.localStorage.setItem('mdt-theme', stored);
	const record = {
		order: [] as string[],
		frames: [] as unknown[],
		reveals: [] as unknown[],
		hides: [] as unknown[],
		fallbackHeld: false
	};
	(window as unknown as { __mdtRecord: typeof record }).__mdtRecord = record;

	const moment = () => {
		const root = document.documentElement as HTMLElement | null;
		const footer = document.querySelector('footer');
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
			footer: footer !== null && (footer.textContent ?? '').includes('Latest backup:')
		};
	};

	const frame = () => {
		record.frames.push(moment());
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

	if (holdFallback) {
		// The fallback is the inline script's timer of `REVEAL_FALLBACK_MS`, so only that is held
		// back, and every other timer runs as usual.
		const setTimer = window.setTimeout.bind(window);
		window.setTimeout = ((handler: TimerHandler, ms?: number, ...rest: unknown[]) => {
			const script = document.currentScript;
			if (
				ms === fallbackMs &&
				script instanceof HTMLScriptElement &&
				script.src === '' &&
				script.type === ''
			) {
				record.fallbackHeld = true;
				return 0;
			}
			return setTimer(handler, ms, ...rest);
		}) as typeof window.setTimeout;
	}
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
		fallbackMs: REVEAL_FALLBACK_MS
	});
	await delayStatus(page);
	await page.goto('/pace');
	await expect(page.getByText(FOOTER_LINE)).toBeAttached();
	await expect.poll(async () => (await htmlState(page)).loading).toBe(false);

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
	await expect(page).toHaveURL(/\/years$/);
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
		fallbackMs: REVEAL_FALLBACK_MS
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
		fallbackMs: REVEAL_FALLBACK_MS
	});
	await delayStatus(page);
	// A flight that the seed does not have, so its page is the error page.
	await page.goto('/flights/00000000-0000-4000-8000-000000000001');
	await expect(page.getByRole('heading', { name: 'Error 404' })).toBeAttached();
	await expect.poll(async () => (await htmlState(page)).loading).toBe(false);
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
		fallbackMs: REVEAL_FALLBACK_MS
	});
	// Every script the shell asks for fails, as a failed chunk would.
	await page.route('**/*', (route) =>
		route.request().resourceType() === 'script' ? route.abort() : route.continue()
	);
	await page.goto('/pace', { waitUntil: 'domcontentloaded' });
	await expect.poll(async () => (await htmlState(page)).loading, { timeout: 10_000 }).toBe(false);
	const { hides, reveals } = await readRecord(page);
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

test('the toggle switches the scheme and keeps the choice, with no reload', async ({ page }) => {
	await page.goto('/pace');
	await expect(page.getByText(FOOTER_LINE)).toBeVisible();
	await expect.poll(async () => (await htmlState(page)).loading).toBe(false);
	expect((await htmlState(page)).theme).toBe('dark');
	await page.evaluate(() => {
		(window as unknown as { __sameDocument: boolean }).__sameDocument = true;
	});

	await page.getByRole('button', { name: 'Switch to light' }).click();
	expect(await htmlState(page)).toEqual({ theme: 'light', loading: false });
	expect(await page.evaluate(() => localStorage.getItem('mdt-theme'))).toBe('light');
	await expect(page.getByRole('button', { name: 'Switch to dark' })).toBeVisible();
	expect(
		await page.evaluate(() => (window as unknown as { __sameDocument?: boolean }).__sameDocument)
	).toBe(true);

	await page.reload();
	await expect(page.getByRole('button', { name: 'Switch to dark' })).toBeVisible();
	expect((await htmlState(page)).theme).toBe('light');

	await page.getByRole('button', { name: 'Switch to dark' }).click();
	expect((await htmlState(page)).theme).toBe('dark');
	expect(await page.evaluate(() => localStorage.getItem('mdt-theme'))).toBe('dark');
});

test('a refused browser keeps its notice visible, and nothing is hidden', async ({ page }) => {
	await page.addInitScript(() => {
		window.localStorage.setItem('mdt-theme', 'light');
		delete (Promise as { try?: unknown }).try;
	});
	await page.goto('/pace');
	await expect(page.getByRole('alert')).toContainText('This app needs a current version of');
	expect(await htmlState(page)).toEqual({ theme: null, loading: false });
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
