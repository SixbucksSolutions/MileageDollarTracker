import { env } from 'cloudflare:workers';
import { listFlights } from '#lib/server/flights.ts';
import type { SavedFlightKey } from '#lib/import-preview.ts';
import type { PageServerLoad } from './$types';

// RFC 2119 keywords; the capitals are load-bearing.
//
// The page reads personal data, so it MUST NOT be prerendered. A prerendered page is served before
// the Worker checks the Access token.
//
// The page MUST NOT export `actions`. It saves through the API's bulk import, and SvelteKit answers
// a `POST` to a page that has none with 405. A test checks that this file exports none.
//
// The load gives every saved flight, because the preview's duplicate check MUST see them all, and
// only the fields that check needs. The file is read in the browser and never reaches this load.
export const prerender = false;

export const load: PageServerLoad = async () => {
	const saved: SavedFlightKey[] = (await listFlights(env.DB)).map((flight) => ({
		id: flight.id,
		departureDate: flight.departureDate,
		flightNumber: flight.flightNumber,
		origin: flight.origin,
		destination: flight.destination
	}));
	return { saved };
};
