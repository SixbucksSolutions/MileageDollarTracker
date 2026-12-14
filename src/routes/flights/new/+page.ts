// The add page starts with an empty form, and reads nothing.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - The page MUST NOT be prerendered, and it is behind the token check like every other page.
// - The page MUST NOT export `actions`. It adds a flight through the API, and SvelteKit answers a
//   `POST` to a page that has none with 405. A test checks that this file exports none.
import { emptyFlightFormValues } from '#lib/flight-form.ts';
import type { PageLoad } from './$types';

export const prerender = false;

export const load: PageLoad = () => {
	return { values: emptyFlightFormValues() };
};
