// The new ticket page reads the flights that have no ticket yet, through the API, and the form on the
// page writes through the API (card #184, epic v1.07).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - This route MUST NOT be prerendered, because it reads personal data, and it is behind the token check
//   like every other page.
// - The load MUST NOT catch what `readJson` throws, so that a failure reaches the error page.
// - It MUST NOT export `actions`, and it has no `+page.server.ts`. SvelteKit answers a `POST` to a page
//   that has none with 405, and a test checks that this file exports none.
import { readNewTicket } from '#lib/ticket-reads.ts';
import type { PageLoad } from './$types';

export const prerender = false;

export const load: PageLoad = ({ fetch }) => readNewTicket(fetch);
