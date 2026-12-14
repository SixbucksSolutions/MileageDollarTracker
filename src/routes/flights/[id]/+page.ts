// The edit page for one flight. It reads the flight through the API, and the form on the page
// writes through the API. A flight is deleted only from the flight list, through the same API.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - This route MUST NOT be prerendered, because it reads personal data.
// - The load MUST NOT catch what `readJson` throws, so that a failure, "Flight not found." for a
//   missing flight included, reaches the error page.
// - It MUST NOT export `actions`, and it has no `+page.server.ts`. SvelteKit answers a `POST` to a
//   page that has none with 405, and a test checks that this file exports none.
import { readEditFlight } from '#lib/flight-reads.ts';
import type { PageLoad } from './$types';

export const prerender = false;

export const load: PageLoad = ({ fetch, params }) => readEditFlight(fetch, params.id);
