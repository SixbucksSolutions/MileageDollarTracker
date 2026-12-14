// The app's pages are drawn in the browser (Terry, 2026-12-13, epic v1.1, card #97).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - Server-side rendering MUST stay off for every page, so the Worker answers a page's address with
//   the app shell alone, which carries no personal data, and the browser loads the page's data.
// - A page MUST NOT be prerendered, so every page's address still reaches the Worker, whose Access hook
//   checks the token before it answers. A prerendered page is served before that check runs.
// - The server loads that remain, such as `+layout.server.ts`, still run on the Worker behind the
//   token check: SvelteKit fetches their data as `__data.json` when SSR is off.
// - A failure MUST show on the page, never as a blank page. When the browser gets no server data at
//   all, as when the connection drops before `__data.json` arrives, SvelteKit still draws this
//   layout around the root `+error.svelte`, but with no data, and the layout would fail to draw.
//   The load below gives the layout a footer that says the data is unknown instead.
import type { LayoutLoad } from './$types';

export const ssr = false;
export const prerender = false;

/** The layout's data when the server's did not arrive. */
const NO_SERVER_DATA = {
	schema: { ok: false, message: 'The page did not load.' },
	backup: { status: 'unknown' }
} as const;

export const load: LayoutLoad = ({ data }) => {
	// SvelteKit passes null, which its types do not allow for, when the server's data did not arrive.
	const server = data as typeof data | null | undefined;
	return server ?? NO_SERVER_DATA;
};
