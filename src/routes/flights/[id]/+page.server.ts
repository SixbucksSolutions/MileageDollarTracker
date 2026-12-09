// The edit page for one flight. It reads the flight, and the form on the page writes through the
// API. A flight is deleted only from the flight list, through the same API.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - This route MUST NOT be prerendered, because it reads personal data.
// - It MUST NOT export `actions`. SvelteKit answers a `POST` to a page that has none with 405, and
//   a test checks that this file exports none.
import { env } from 'cloudflare:workers';
import { error } from '@sveltejs/kit';
import { flightToFormValues } from '#lib/flight-display.ts';
import { parseFlightId } from '#lib/server/flight-id.ts';
import { getFlight } from '#lib/server/flights.ts';
import type { PageServerLoad } from './$types';

export const prerender = false;

export const load: PageServerLoad = async ({ params }) => {
	const id = parseFlightId(params.id);
	const flight = await getFlight(env.DB, id);
	if (flight === null) error(404, 'Flight not found.');
	// The stored currency, which `getFlight` reads as `CURRENCY` when it is null. Saving keeps it.
	return { values: flightToFormValues(flight), currency: flight.currency };
};
