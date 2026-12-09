import { env } from 'cloudflare:workers';
import { fail, redirect } from '@sveltejs/kit';
import { emptyFlightFormValues, parseFlightForm } from '#lib/flight-form.ts';
import { createFlight } from '#lib/server/flights.ts';
import type { Actions, PageServerLoad } from './$types';

// The page is behind the token check, and it MUST NOT be prerendered (RFC 2119 keywords; the
// capitals are load-bearing). A prerendered page is served before the Worker checks the token.
export const prerender = false;

export const load: PageServerLoad = () => {
	return { values: emptyFlightFormValues() };
};

export const actions: Actions = {
	default: async ({ request }) => {
		const result = parseFlightForm(await request.formData());
		if (!result.ok) {
			return fail(400, { errors: result.errors, values: result.values });
		}
		await createFlight(env.DB, result.value);
		redirect(303, '/flights');
	}
};
