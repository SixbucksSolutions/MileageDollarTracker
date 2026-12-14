// The app's pages are drawn in the browser (Terry, 2026-12-13, epic v1.1, card #97).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - Server-side rendering MUST stay off for every page, so the Worker answers a page's address with
//   the app shell alone, which carries no personal data, and the browser loads the page's data.
// - A page MUST NOT be prerendered, so every page's address still reaches the Worker, whose Access hook
//   checks the token before it answers. A prerendered page is served before that check runs.
// - The footer comes from the API's status read, through `readJson`, in the load below. That load is
//   the one place that MUST catch what `readJson` throws, and every other `load` MUST NOT catch it:
//   the shared read's rule is that a page's load lets its errors through, so that the root
//   `+error.svelte` shows them. An error in this load would replace the whole page, error page
//   included, with the failure, over a footer line. So a status read that fails in any way, whether the
//   connection, the sign-in, the server or the JSON, gives the footer's unavailable values, and
//   the page still draws.
import { statusPath } from '#lib/api.ts';
import { readJson } from '#lib/api-client.ts';
import { FOOTER_UNAVAILABLE, footerFromStatus, type FooterStatus } from '#lib/footer-status.ts';
import type { LayoutLoad } from './$types';

export const ssr = false;
export const prerender = false;

export const load: LayoutLoad = async ({ fetch }): Promise<FooterStatus> => {
	try {
		return await readJson(fetch, statusPath(), { parse: footerFromStatus });
	} catch (thrown) {
		// `readJson` throws only SvelteKit's `error`; this catches that and anything unforeseen.
		console.error('The footer could not read the status:', thrown);
		return FOOTER_UNAVAILABLE;
	}
};
