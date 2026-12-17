// The light and dark schemes, and the rule for when the page is stable enough to show (card #113).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// The shared contract of v1.02's first turn, which src/app.html, the global stylesheet and this
// file each keep:
//
// - The scheme is the `data-theme` attribute of the html element, `dark` or `light`. With no
//   attribute the page draws dark.
// - The choice is kept in the browser's `localStorage` under the key `mdt-theme`, as `light` or
//   `dark`. Anything else, no value, or a `localStorage` that throws means dark. It holds no
//   personal data.
// - The html element carries the class `mdt-loading` while the page is not yet stable, and the
//   first-paint style in src/app.html hides the body while it does.
//
// The inline script in src/app.html sets `data-theme` and adds `mdt-loading` before anything
// paints, and arms a fallback that removes the class after `REVEAL_FALLBACK_MS` whatever happens.
// That script cannot import this file, so it repeats these names and that time, and
// src/app-scheme.spec.ts fails when the two disagree.
//
// - The page is stable once the root layout and its first page, or the error page, have drawn with
//   their data, and Inter has loaded. The root layout calls `revealWhenStable` from `onMount`,
//   which runs after the layout and its page have drawn, and SvelteKit draws them only after every
//   load has ended.
// - The reveal MUST only ever remove the class. The class MUST NOT be added again after the first
//   reveal, so that a later navigation never hides the page; SvelteKit keeps the old page until the
//   new one's loads end.
// - When the class comes off, by the reveal or by the fallback, the body fades in from transparent
//   to opaque over `FADE_MS` with an ease-out curve (card #123). The fade is a CSS animation named
//   `FADE_ANIMATION` on the body under `html[data-theme]:not(.mdt-loading)`, in the first-paint
//   style in src/app.html and again in the global stylesheet, so that it runs at the fallback even
//   if the stylesheet never arrives. A CSS animation starts only when its name comes to apply to an
//   element, so it runs once: a later change to `data-theme`, a navigation inside the app or the
//   new-version notice leaves the body's animation name as it was. The rule MUST stay keyed on
//   that selector, and MUST NOT name the scheme's value, so that the toggle cannot start it again.
// - Only the scheme script sets `data-theme`, so with JavaScript off, or in a browser the ES2025
//   check refuses, the rule never applies and nothing is transparent at any moment.
// - The keyframes set only the start, and the animation fills neither way, so its end state is the
//   body's own opacity: a fade that never runs or is cut short leaves the page opaque, and no
//   script has to clean up.
// - Under `prefers-reduced-motion: reduce` the animation lasts no time, so the page appears at
//   once. Its name stays, so that a change of that setting once `FADE_MS` has passed since the reveal
//   cannot start it. Turning the setting off sooner gives the animation its full time back, so the
//   rest of the fade runs on a page already shown (found in review of card #157, and left as it is).
// - Only the body fades. The page colour is the html element's background, which never fades, so
//   the fade is of the content on its scheme's colour, never from white.
//
// A click on the toggle changes the scheme with a cross-fade of the whole page (card #127):
//
// - The cross-fade is a view transition (`document.startViewTransition`), so every colour changes
//   together and no rule lists properties. The global stylesheet times it, on
//   `::view-transition-group(root)`, `::view-transition-old(root)` and `::view-transition-new(root)`,
//   at `FADE_MS` with an ease curve, so the fade-in and the cross-fade share one named time.
// - The stored choice MUST be set at the click, before the transition starts, so that a reload in
//   the middle keeps it. The browser runs the transition's update callback only once it has taken
//   the old picture of the page, at its next frame, and `data-theme` MUST be set in that callback,
//   because a page already drawn in the new scheme would leave nothing to fade from. So the
//   attribute changes within a frame of the click, before any frame of the fade, never after it.
// - The callback MUST read the latest choice when it runs, not the one of its own click, so that a
//   second click during the transition leaves the page in the scheme of the last click.
// - A second click or key press on the toggle while a transition it started is active MUST change
//   the scheme at once, stored choice first, then skip that transition, with no second fade.
// - While such a transition is active, WebKit hit-tests the html element, so a click on the toggle
//   never reaches it. Capture-phase listeners on the window, `routeClicksDuring` below, MUST
//   therefore treat a click whose point is inside the toggle's box as a click on the toggle, and stop
//   it there, so that a click the browser does deliver to the button is not acted on twice. They MUST
//   be added when the transition starts and removed when it ends, is skipped or a click is acted on,
//   but for the held press below, and MUST act on no other click (card #127, architect's ruling).
// - The held press (card #140): a browser sends a click to the nearest element that holds both the
//   press and the release, so a pointer pressed on the toggle during the transition, on the html
//   element, and released after it, on the button, clicks the html element. A press on the toggle
//   that starts during the transition MUST change the scheme once, whenever it is released, so it
//   keeps the listeners past the transition's end, however that came, until its click. They MUST NOT
//   stay when it ends in no click: a release outside the toggle's box, a cancel or the next press
//   removes them at once, and a release inside the box whose click never comes, after
//   `CLICK_WAIT_MS`. Without this, WebKit and desktop Chromium both lose the press, so it MUST NOT be
//   limited to WebKit. The tests run in Playwright's WebKit, whose emulated touch cannot be held; a
//   press held on a real iPhone is untested.
// - The toggle's icon MUST have `pointer-events: none`, so that the button is what is pressed. The
//   update callback replaces the icon, and a press on an element that has left the page, such as the
//   old icon's shape, is lost, in desktop Chromium as in WebKit, which sends no click at all for it
//   (card #140).
// - A press that skips a transition MUST end that transition's routing itself, in the same task,
//   because the browser settles `finished` only in a later task when the update callback has not run
//   yet, and a press before that starts a new transition with listeners of its own, so that one click
//   would reach both, and the second would undo the first (card #135). A press held across two key
//   presses on the toggle does leave two transitions' listeners. The older ones then take the click,
//   and the press they make ends the newer ones' routing before the click gets to them.
// - The scheme MUST change at once, with no transition, in a browser without the API, under
//   `prefers-reduced-motion: reduce`, and while the html element has the loading class or the
//   page's fade-in still runs, so that the two never combine.
// - Only the toggle's click starts one. Page load, a navigation inside the app, and a check that
//   sets `data-theme` itself start none.

/** A colour scheme. */
export type Scheme = 'dark' | 'light';

/** The `localStorage` key that holds the chosen scheme. */
export const SCHEME_KEY = 'mdt-theme';

/** The html element's attribute that names the scheme. */
export const SCHEME_ATTRIBUTE = 'data-theme';

/** The html element's class while the page is not yet stable. */
export const LOADING_CLASS = 'mdt-loading';

/** How long the inline script in src/app.html waits before it shows the page whatever happens. */
export const REVEAL_FALLBACK_MS = 3000;

/**
 * How long the page takes to fade in when it is first shown (card #123), and how long the toggle's
 * cross-fade of the schemes lasts (card #127), in milliseconds. The first-paint style in
 * src/app.html and the global stylesheet each write it into the fade's rule, the global stylesheet
 * writes it into the cross-fade's rule, and src/app-scheme.spec.ts and
 * src/lib/styles/global-css.spec.ts fail when they disagree with it.
 */
export const FADE_MS = 200;

/** The name of the fade's keyframes, in the first-paint style and the global stylesheet. */
export const FADE_ANIMATION = 'mdt-fade-in';

/** The media query under which the scheme changes at once, with no cross-fade. */
export const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

/** The font that the reveal waits for, by the family name the global stylesheet gives Inter. */
export const PAGE_FONT = '1em Inter';

/** The part of `localStorage` that this file uses. */
export type SchemeStorage = Pick<Storage, 'setItem'>;

/** The part of the html element that this file uses. */
export interface SchemeRoot {
	getAttribute(name: string): string | null;
	setAttribute(name: string, value: string): void;
}

/** The part of the html element that the reveal uses. */
export interface LoadingRoot {
	classList: { remove(name: string): void };
}

/** The scheme that a stored value means: light only for exactly `light`, and dark otherwise. */
export function schemeFromStored(value: unknown): Scheme {
	return value === 'light' ? 'light' : 'dark';
}

/** The scheme the page is drawn in, read from the html element's attribute. */
export function currentScheme(root: Pick<SchemeRoot, 'getAttribute'>): Scheme {
	return schemeFromStored(root.getAttribute(SCHEME_ATTRIBUTE));
}

/** The scheme that the toggle switches to. */
export function otherScheme(scheme: Scheme): Scheme {
	return scheme === 'light' ? 'dark' : 'light';
}

/** The part of a view transition that the toggle uses. */
export type SchemeTransition = Pick<ViewTransition, 'ready' | 'finished' | 'skipTransition'>;

/** Starts a cross-fade that redraws the page in its update callback, and gives the transition. */
export type CrossFade = (update: () => void) => SchemeTransition;

/**
 * Keeps the latest choice and draws the page in it, for a click on the toggle. The stored choice is
 * set at once. `storage` is called inside the guard, because reading `localStorage` itself can
 * throw, such as when the browser blocks storage; a storage that throws still switches the page for
 * this visit, and nothing throws. The html element's attribute is set, and `draw` called, at once
 * with no `crossFade`, or else inside its update callback, each time with the choice that `chosen`
 * gives at that moment, so that the last click it is called for wins. It gives the transition it
 * started, if any.
 */
export function switchScheme(
	root: SchemeRoot,
	storage: () => SchemeStorage | undefined,
	chosen: () => Scheme,
	draw: (scheme: Scheme) => void,
	crossFade: CrossFade | undefined
): SchemeTransition | undefined {
	try {
		storage()?.setItem(SCHEME_KEY, chosen());
	} catch {
		// The choice lasts for this page only; the scheme is drawn all the same.
	}
	const update = () => {
		const scheme = chosen();
		root.setAttribute(SCHEME_ATTRIBUTE, scheme);
		draw(scheme);
	};
	if (crossFade !== undefined) return crossFade(update);
	update();
	return undefined;
}

/** The part of `document` that `schemeCrossFade` reads. */
export interface FadingDocument {
	documentElement: { classList: { contains(name: string): boolean } };
	body: { getAnimations(): Animation[] } | null;
	startViewTransition?: (update: () => void) => SchemeTransition;
}

/**
 * The toggle's cross-fade: a view transition, or none when the scheme MUST change at once. That is
 * in a browser without `startViewTransition`, under reduced motion, and while the html element has
 * the loading class or the page's fade-in still runs, so that the fade-in and a view transition
 * never combine.
 */
export function schemeCrossFade(
	doc: FadingDocument,
	reducedMotion: boolean
): CrossFade | undefined {
	const start = doc.startViewTransition;
	if (typeof start !== 'function' || reducedMotion) return undefined;
	if (doc.documentElement.classList.contains(LOADING_CLASS)) return undefined;
	const fadingIn = (doc.body?.getAnimations() ?? []).some(
		(animation) =>
			(animation as CSSAnimation).animationName === FADE_ANIMATION &&
			animation.playState !== 'finished'
	);
	if (fadingIn) return undefined;
	return (update) => {
		const transition = start.call(doc, update);
		// A second click skips the transition, whose `ready` then rejects. The page is drawn all the
		// same, so that is not an error.
		transition.ready.catch(() => {});
		return transition;
	};
}

/** The events that `routeClicksDuring` listens to. */
type RoutedEvent = 'click' | 'pointerdown' | 'pointerup' | 'pointercancel';

/** The part of the window that `routeClicksDuring` uses: its listeners in the capture phase. */
export interface ClickEvents {
	addEventListener(type: RoutedEvent, listener: (event: Event) => void, capture: true): void;
	removeEventListener(type: RoutedEvent, listener: (event: Event) => void, capture: true): void;
}

/**
 * How long `routeClicksDuring` waits for the click of a press that was released inside the box after
 * the transition ended, in milliseconds. A mouse's click comes with its release, and a touch's can
 * come later, after the browser has ruled out a double tap. The wait costs nothing when it is too
 * long, because the next press ends it.
 */
export const CLICK_WAIT_MS = 1000;

/** A box in the viewport's coordinates, such as `getBoundingClientRect` gives. */
export type Box = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>;

/**
 * While `transition` is active, treats a click whose point is inside `box()` as a click on the
 * toggle: it stops the click in the capture phase, so that nothing else acts on it, and calls
 * `activate` once. A click outside the box is left alone. The listeners are removed when the
 * transition's `finished` settles, or when a click is acted on, unless a press that began inside the
 * box is still waiting for its click (card #140), which keeps them until that click, or until it is
 * clear that none will come. It gives a function that ends the transition's part at once, for a
 * caller that skips the transition, whose `finished` can settle later.
 */
export function routeClicksDuring(
	transition: Pick<ViewTransition, 'finished'>,
	events: ClickEvents,
	box: () => Box,
	activate: () => void
): () => void {
	let active = true;
	/** The press that began inside the box while the transition was active, until its click. */
	let press: { pointerId: number; released: boolean } | undefined;
	let wait: ReturnType<typeof setTimeout> | undefined;

	const inside = (event: Event) => {
		const { clientX, clientY } = event as MouseEvent;
		const { left, right, top, bottom } = box();
		return clientX >= left && clientX <= right && clientY >= top && clientY <= bottom;
	};
	const listeners: Record<RoutedEvent, (event: Event) => void> = {
		pointerdown(event) {
			const { isPrimary, button, pointerId } = event as PointerEvent;
			if (!isPrimary) return;
			// Only the main button clicks. Any new press means that the one before it is over.
			press = active && button === 0 && inside(event) ? { pointerId, released: false } : undefined;
			removeIfDone();
		},
		pointerup(event) {
			if ((event as PointerEvent).pointerId !== press?.pointerId) return;
			press = inside(event) ? { ...press, released: true } : undefined;
			removeIfDone();
		},
		pointercancel(event) {
			if ((event as PointerEvent).pointerId !== press?.pointerId) return;
			press = undefined;
			removeIfDone();
		},
		click(event) {
			if (!inside(event)) return;
			event.stopPropagation();
			// A press that is still down has its own click to come, so this one is a key's.
			if (press?.released) press = undefined;
			end();
			activate();
		}
	};
	const types = Object.keys(listeners) as RoutedEvent[];

	/** Removes the listeners unless the transition or a press still needs them. */
	function removeIfDone() {
		clearTimeout(wait);
		if (active) return;
		if (press === undefined) {
			for (const type of types) events.removeEventListener(type, listeners[type], true);
		} else if (press.released) {
			wait = setTimeout(() => {
				press = undefined;
				removeIfDone();
			}, CLICK_WAIT_MS);
		}
	}
	function end() {
		active = false;
		removeIfDone();
	}
	for (const type of types) events.addEventListener(type, listeners[type], true);
	transition.finished.then(end, end);
	return end;
}

/** The part of `document.fonts` that the reveal uses. */
export type FontsToWaitFor = Pick<FontFaceSet, 'load' | 'ready'>;

/**
 * Removes the loading class once Inter has loaded and every font the page has asked for is ready.
 * A font that fails to load shows the page in the fallback font rather than leave it hidden. It
 * resolves once the class is off.
 */
export async function revealWhenStable(
	root: LoadingRoot,
	fonts: FontsToWaitFor | undefined
): Promise<void> {
	try {
		if (fonts !== undefined) {
			await fonts.load(PAGE_FONT);
			await fonts.ready;
		}
	} catch {
		// A font that failed to load MUST NOT keep the page hidden.
	} finally {
		root.classList.remove(LOADING_CLASS);
	}
}

/** The names that `pageIsSettled` reads, which a check passes into the page with it. */
export interface SettledNames {
	loadingClass: string;
	fadeAnimation: string;
}

/** This file's names, for `pageIsSettled`. */
export const SETTLED_NAMES: SettledNames = {
	loadingClass: LOADING_CLASS,
	fadeAnimation: FADE_ANIMATION
};

/**
 * True once the page is shown, fully opaque and still: the html element has lost the loading class,
 * the body's fade is not still to run, the body's opacity is 1, and no view transition, the
 * toggle's cross-fade, is under way. While one is, the page on screen is a picture of the old and
 * the new scheme, not the page's own text on its own colours. The checks that read a page once it
 * is stable, or after a scheme change, wait for it with
 * `page.waitForFunction(pageIsSettled, SETTLED_NAMES)`, so that no text is read half-faded (cards
 * #123 and #127); the app itself does not call it. Playwright sends it to the page as source, so it
 * MUST use only its argument and the page's own globals.
 */
export function pageIsSettled(names: SettledNames): boolean {
	const body = document.body as HTMLElement | null;
	if (body === null || document.documentElement.classList.contains(names.loadingClass)) {
		return false;
	}
	// A transition is active from its start, before its pictures are taken, and its pictures animate
	// as pseudo-elements of the html element until it ends.
	if ((document as Partial<Pick<Document, 'activeViewTransition'>>).activeViewTransition) {
		return false;
	}
	const transitioning = document
		.getAnimations()
		.some((animation) =>
			/^::view-transition/.test((animation.effect as KeyframeEffect | null)?.pseudoElement ?? '')
		);
	if (transitioning) return false;
	const fading = body
		.getAnimations()
		.some(
			(animation) =>
				(animation as CSSAnimation).animationName === names.fadeAnimation &&
				animation.playState !== 'finished'
		);
	return !fading && getComputedStyle(body).opacity === '1';
}
