// The confirmation page for deleting one flight, which is what the list's Delete link opens when
// JavaScript is off. Its form posts to the edit route's `delete` action, so this route has none.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// This route MUST NOT be prerendered, because it reads personal data.
import { env } from 'cloudflare:workers';
import { error } from '@sveltejs/kit';
import { parseId } from '#lib/server/flight-id.ts';
import { getFlight } from '#lib/server/flights.ts';
import type { PageServerLoad } from './$types';

export const prerender = false;

export const load: PageServerLoad = async ({ params }) => {
	const id = parseId(params.id);
	const flight = await getFlight(env.DB, id);
	if (flight === null) error(404, 'Flight not found.');
	return { flight };
};
