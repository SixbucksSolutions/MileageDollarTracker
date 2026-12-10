// How an open tab learns that a newer version of the app has been deployed.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - SvelteKit sets its `updated` state to true when a data, form or remote response carries a
//   different `x-sveltekit-version` header, and when `/_app/version.json` names a version other
//   than the one the tab loaded. It fetches that file when the tab regains focus or becomes visible,
//   and on the poll interval below. The poll matters to a tab that stays visible on one page and is
//   never refocused, such as a page left open in front while a deploy runs.
// - SvelteKit falls back to a full page load on its own only when loading a page fails. A link to
//   a page whose code the tab already holds stays in the old app, so the layout MUST send a
//   navigation as a full page load once `updated` is true (`onBeforeNavigate`), and MUST cancel
//   SvelteKit's own navigation, so that the old app does not keep loading data and rendering while
//   the new document arrives. A navigation that only moves to a fragment of the current page is
//   left alone, because setting the location would not reload the page. A back or forward move
//   (`popstate`) MUST NOT be cancelled, because SvelteKit's `cancel()` would then call `history.go`
//   against the load that this file starts.
// - SvelteKit's `goto` resolves as soon as the cancel is done, while the full load is still in
//   flight, so code that goes on to another page after a write MUST end with `holdIfLeaving`. It
//   never resolves once a full load has started, as SvelteKit's own `native_navigation` never does,
//   so that a guard's flag stays set and a second click cannot send the write again. The flag can
//   stay set if the page comes back from the back/forward cache or the full load is stopped, which
//   leaves Save disabled. That is protective, because the write went through, and the notice's
//   Reload button is the way out. There is no `pageshow` listener.
// - A tab that is open and idle MUST NOT reload by itself, because it may hold what Terry chose,
//   such as an import preview. The layout shows a notice with a Reload button instead, and the
//   button is the only way the notice reloads the page.
// - `vite.config.ts` passes `VERSION_POLL_INTERVAL_MS` to SvelteKit as `version.pollInterval`, and
//   it MUST NOT set `version.name`, so that the name stays SvelteKit's default, a timestamp taken
//   when the build runs. Every deploy builds again, so every deploy has a new name.
// - This file MUST stay usable from both the client and the server, because `vite.config.ts`
//   imports it.

/** Five minutes, in milliseconds. A poll is one small request for a static file. */
export const VERSION_POLL_INTERVAL_MS = 300_000;

/** The part of SvelteKit's `beforeNavigate` argument that `onBeforeNavigate` reads. */
export type BeforeNavigation = {
	type: string;
	willUnload: boolean;
	from: { url: URL } | null;
	to: { url: URL } | null;
	cancel: () => void;
};

let leaving = false;

/** Forgets that a full load started. Only a test calls this, because a page that is leaving is gone. */
export function forgetFullLoad(): void {
	leaving = false;
}

/**
 * Resolves at once, unless `onBeforeNavigate` has started a full page load. Then it never resolves,
 * so that whatever awaits it stays put until the new document replaces the page.
 */
export function holdIfLeaving(): Promise<void> {
	return leaving ? new Promise<void>(() => {}) : Promise.resolve();
}

/** True when `to` differs from `from` only by its fragment, which a location change would only scroll to. */
function onlyFragmentDiffers(from: URL | undefined, to: URL): boolean {
	if (from === undefined || !to.href.includes('#')) return false;
	return from.href.split('#')[0] === to.href.split('#')[0];
}

/**
 * Returns the function that the layout gives to `beforeNavigate`. Once `isUpdated()` is true, a
 * navigation becomes a full page load of its target, and SvelteKit's own navigation is cancelled,
 * except for a back or forward move, where the location already is the target. A navigation that
 * already unloads the page, that has no target, or that only moves to a fragment of the current
 * page is left alone.
 */
export function onBeforeNavigate(
	isUpdated: () => boolean,
	navigate: (href: string) => void
): (navigation: BeforeNavigation) => void {
	return (navigation) => {
		if (!isUpdated() || navigation.willUnload || !navigation.to) return;
		if (onlyFragmentDiffers(navigation.from?.url, navigation.to.url)) return;
		leaving = true;
		navigate(navigation.to.url.href);
		if (navigation.type !== 'popstate') navigation.cancel();
	};
}
