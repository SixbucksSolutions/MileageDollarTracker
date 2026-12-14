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
//   once. Its name stays, so that a change of that setting while the page is open cannot start it.
// - Only the body fades. The page colour is the html element's background, which never fades, so
//   the fade is of the content on its scheme's colour, never from white.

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
 * How long the page takes to fade in when it is first shown, in milliseconds (card #123). The
 * first-paint style in src/app.html and the global stylesheet each write it into the fade's rule,
 * and src/app-scheme.spec.ts and src/lib/styles/global-css.spec.ts fail when they disagree with it.
 */
export const FADE_MS = 200;

/** The name of the fade's keyframes, in the first-paint style and the global stylesheet. */
export const FADE_ANIMATION = 'mdt-fade-in';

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

/**
 * Draws the page in `scheme` at once and keeps the choice. `storage` is called inside the guard,
 * because reading `localStorage` itself can throw, such as when the browser blocks storage. A
 * storage that throws leaves the page drawn in the scheme for this visit, and nothing throws.
 */
export function applyScheme(
	root: SchemeRoot,
	storage: () => SchemeStorage | undefined,
	scheme: Scheme
): void {
	root.setAttribute(SCHEME_ATTRIBUTE, scheme);
	try {
		storage()?.setItem(SCHEME_KEY, scheme);
	} catch {
		// The choice lasts for this page only; the scheme is drawn all the same.
	}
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
 * True once the page is shown and fully opaque: the html element has lost the loading class, the
 * body's fade is not still to run, and the body's opacity is 1. The checks that read a page once it
 * is stable wait for it with `page.waitForFunction(pageIsSettled, SETTLED_NAMES)`, so that no text
 * is read half-faded (card #123); the app itself does not call it. Playwright sends it to the page
 * as source, so it MUST use only its argument and the page's own globals.
 */
export function pageIsSettled(names: SettledNames): boolean {
	const body = document.body as HTMLElement | null;
	if (body === null || document.documentElement.classList.contains(names.loadingClass)) {
		return false;
	}
	const fading = body
		.getAnimations()
		.some(
			(animation) =>
				(animation as CSSAnimation).animationName === names.fadeAnimation &&
				animation.playState !== 'finished'
		);
	return !fading && getComputedStyle(body).opacity === '1';
}
