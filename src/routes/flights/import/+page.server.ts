import { env } from 'cloudflare:workers';
import { listFlights } from '#lib/server/flights.ts';
import { listPqpActivityOldestFirst } from '#lib/server/pqp-activity.ts';
import type { SavedActivityKey, SavedFlightKey } from '#lib/import-preview.ts';
import type { PageServerLoad } from './$types';

// RFC 2119 keywords; the capitals are load-bearing.
//
// The page reads personal data, so it MUST NOT be prerendered. A prerendered page is served before
// the Worker checks the Access token.
//
// The page MUST NOT export `actions`. It saves through the API's bulk import, and SvelteKit answers
// a `POST` to a page that has none with 405. A test checks that this file exports none.
//
// The load gives every saved flight and every saved PQP activity row, because the preview's
// duplicate checks MUST see them all, and only the fields those checks need: a flight's key and,
// so that a flight whose PQP or PQF changed is told from a duplicate (card #66), its PQP and PQF.
// The file is read in the browser and never reaches this load. The activity rows MUST be oldest
// first, from `listPqpActivityOldestFirst`, because the preview names a copy's saved row by its
// position among its key's saved rows in the order given, and the server's 409 numbers them oldest
// first.
export const prerender = false;

export const load: PageServerLoad = async () => {
	const [flights, activity] = await Promise.all([
		listFlights(env.DB),
		listPqpActivityOldestFirst(env.DB)
	]);
	const saved: SavedFlightKey[] = flights.map((flight) => ({
		id: flight.id,
		departureDate: flight.departureDate,
		flightNumber: flight.flightNumber,
		origin: flight.origin,
		destination: flight.destination,
		pqp: flight.pqp,
		pqf: flight.pqf
	}));
	const savedActivity: SavedActivityKey[] = activity.map((row) => ({
		id: row.id,
		activityDate: row.activityDate,
		description: row.description,
		pqpTenths: row.pqpTenths
	}));
	return { saved, savedActivity };
};
