// The ticket page reads one ticket and the flights it can hold, through the API, and the form and the
// delete dialog on the page write through the API (card #184, epic v1.07).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - This route MUST NOT be prerendered, because it reads personal data.
// - The load MUST NOT catch what `readJson` throws, so that a failure, "Ticket not found." for a
//   missing ticket included, reaches the error page.
// - It MUST NOT export `actions`, and it has no `+page.server.ts`. SvelteKit answers a `POST` to a page
//   that has none with 405, and a test checks that this file exports none.
import { readEditTicket } from '#lib/ticket-reads.ts';
import type { PageLoad } from './$types';

export const prerender = false;

export const load: PageLoad = ({ fetch, params }) => readEditTicket(fetch, params.id);
