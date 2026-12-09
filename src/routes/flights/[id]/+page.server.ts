// The edit page for one flight, and its two actions, `update` and `delete`. The page itself offers
// no delete: a flight is deleted only from the flight list.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// This route MUST NOT be prerendered, because it reads personal data. SvelteKit forbids a `default`
// action next to named ones, so the edit form posts to `?/update` and the list dialog's form to
// `?/delete`.
//
// The `delete` action has one caller: the list's dialog, whose form sends a hidden `confirm=yes`.
// This page has no delete form. The server MUST still check `confirm` and every id, because a
// request does not have to come from the dialog.
import { env } from 'cloudflare:workers';
import { error, fail, redirect } from '@sveltejs/kit';
import { flightToFormValues, parseFlightForm } from '#lib/flight-form.ts';
import { parseFlightId } from '#lib/server/flight-id.ts';
import { deleteFlight, getFlight, updateFlight } from '#lib/server/flights.ts';
import type { Actions, PageServerLoad } from './$types';

export const prerender = false;

export const load: PageServerLoad = async ({ params }) => {
	const id = parseFlightId(params.id);
	const flight = await getFlight(env.DB, id);
	if (flight === null) error(404, 'Flight not found.');
	return { values: flightToFormValues(flight) };
};

export const actions: Actions = {
	update: async ({ params, request }) => {
		const id = parseFlightId(params.id);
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
		const id = parseFlightId(params.id);
		// A flight that is gone MUST be answered with 404 before the confirmation is checked.
		if ((await getFlight(env.DB, id)) === null) error(404, 'Flight not found.');
		const form = await request.formData();
		// The dialog sends a hidden `yes`, but the server MUST check it, because a request does not
		// have to come from the dialog. No page shows a message for a refusal, so it is answered with
		// an error, not with `fail` data that nothing would display.
		if (form.get('confirm') !== 'yes') error(400, 'The delete was not confirmed.');
		if (!(await deleteFlight(env.DB, id))) error(404, 'Flight not found.');
		redirect(303, '/flights');
	}
};
