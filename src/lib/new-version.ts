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
//   the new document arrives. A back or forward move (`popstate`) MUST NOT be cancelled, because
//   SvelteKit's `cancel()` would then call `history.go` against the load that this file starts.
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
	to: { url: URL } | null;
	cancel: () => void;
};

/**
 * Returns the function that the layout gives to `beforeNavigate`. Once `isUpdated()` is true, a
 * navigation becomes a full page load of its target, and SvelteKit's own navigation is cancelled,
 * except for a back or forward move, where the location already is the target. A navigation that
 * already unloads the page, or that has no target, is left alone.
 */
export function onBeforeNavigate(
	isUpdated: () => boolean,
	navigate: (href: string) => void
): (navigation: BeforeNavigation) => void {
	return (navigation) => {
		if (!isUpdated() || navigation.willUnload || !navigation.to) return;
		navigate(navigation.to.url.href);
		if (navigation.type !== 'popstate') navigation.cancel();
	};
}
