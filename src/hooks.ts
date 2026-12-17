// The app's universal hooks, which run in the Worker and in the browser.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - The years page's address was `/years?year=<yyyy>` until v1.04, and is now `/years/<yyyy>` (card
//   #160). The old one is not found (Terry, 2026-12-17: "I don't have any bookmarks so 404 the old
//   format"), so `/years` or an address one part below it, with a `year` in its query, is sent to a
//   path that no route has. The Worker then answers 404 with the app's shell, which shows the
//   `Error 404` page and reads no years. Any other query is left alone.
// - Nothing MAY read that `year` as a year.
// - `reroute` MUST NOT give the path of a route that exists, because the Worker chooses the route by
//   it, before the Access check in `hooks.server.ts` runs.
import type { Reroute } from '@sveltejs/kit/hooks';

/** A path that no route has. */
export const NO_ROUTE = '/not-found';

export const reroute: Reroute = ({ url }) => {
	if (/^\/years(\/[^/]*)?$/.test(url.pathname) && url.searchParams.has('year')) return NO_ROUTE;
};
