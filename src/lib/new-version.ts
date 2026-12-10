// How an open tab learns that a newer version of the app has been deployed.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - SvelteKit sets its `updated` state to true when `/_app/version.json` names a version other
//   than the one the tab loaded. It checks when a response carries a different version, when the
//   tab regains focus or becomes visible, and on the poll interval below. The poll matters only to a
//   tab that stays on one page without being focused, such as a page left open while a deploy runs.
// - SvelteKit falls back to a full page load on its own only when loading a page fails. A link to
//   a page whose code the tab already holds stays in the old app, so the layout MUST send a
//   navigation as a full page load once `updated` is true (`followInFull`).
// - A tab that is open and idle MUST NOT reload by itself, because it may hold what Terry chose,
//   such as an import preview. The layout MAY show a notice with a Reload button instead.
// - `vite.config.ts` passes `VERSION_POLL_INTERVAL_MS` to SvelteKit as `version.pollInterval`, and
//   it MUST NOT set `version.name`, so that the name stays SvelteKit's default, a timestamp taken
//   when the build runs. Every deploy builds again, so every deploy has a new name.
// - This file MUST stay usable from both the client and the server, because `vite.config.ts`
//   imports it.

/** Five minutes, in milliseconds. A poll is one small request for a static file. */
export const VERSION_POLL_INTERVAL_MS = 300_000;

/** The part of SvelteKit's `beforeNavigate` argument that `followInFull` reads. */
export type NavigationTarget = {
	willUnload: boolean;
	to: { url: URL } | null;
};

/**
 * Sends a navigation as a full page load once a newer version is out. Returns true when it did
 * so. A navigation that already unloads the page, or that leaves the app, is left alone.
 */
export function followInFull(
	updated: boolean,
	navigation: NavigationTarget,
	load: (href: string) => void
): boolean {
	if (!updated || navigation.willUnload || !navigation.to) return false;
	load(navigation.to.url.href);
	return true;
}
