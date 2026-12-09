// The edit page for one flight, and its two actions, `update` and `delete`.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// This route MUST NOT be prerendered, because it reads personal data. SvelteKit forbids a `default`
// action next to named ones, so the forms post to `?/update` and `?/delete`.
//
// The `delete` action has three callers: this page's delete form, which has a confirmation
// checkbox, and the list's dialog and the `/flights/[id]/delete` page, whose forms send a hidden
// `confirm=yes`. The server's check of `confirm` is what enforces the confirmation for all three.
import { env } from 'cloudflare:workers';
import { error, fail, redirect } from '@sveltejs/kit';
import { flightToFormValues, parseFlightForm } from '#lib/flight-form.ts';
import { parseId } from '#lib/server/flight-id.ts';
import { deleteFlight, getFlight, updateFlight } from '#lib/server/flights.ts';
import type { Actions, PageServerLoad } from './$types';

export const prerender = false;

export const load: PageServerLoad = async ({ params }) => {
	const id = parseId(params.id);
	const flight = await getFlight(env.DB, id);
	if (flight === null) error(404, 'Flight not found.');
	return { values: flightToFormValues(flight) };
};

export const actions: Actions = {
	update: async ({ params, request }) => {
		const id = parseId(params.id);
		const result = parseFlightForm(await request.formData());
		if (!result.ok) {
			// A flight that is gone MUST be answered with 404, not with advice to fix the form.
			if ((await getFlight(env.DB, id)) === null) error(404, 'Flight not found.');
			return fail(400, { errors: result.errors, values: result.values });
		}
		if (!(await updateFlight(env.DB, id, result.value))) error(404, 'Flight not found.');
		redirect(303, '/flights');
	},

	delete: async ({ params, request }) => {
		const id = parseId(params.id);
		// A flight that is gone MUST be answered with 404 before the confirmation is checked.
		if ((await getFlight(env.DB, id)) === null) error(404, 'Flight not found.');
		const form = await request.formData();
		// This page's checkbox is `required`, and the other two forms send a hidden `yes`, but the
		// server MUST check it for all three, because a request does not have to come from a form.
		if (form.get('confirm') !== 'yes') {
			return fail(400, { deleteError: 'Tick the box to confirm, then delete the flight.' });
		}
		if (!(await deleteFlight(env.DB, id))) error(404, 'Flight not found.');
		redirect(303, '/flights');
	}
};
