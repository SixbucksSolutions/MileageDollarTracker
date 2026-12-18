<script lang="ts">
	// Edit one flight. The form sends it through the API, with a `PUT` to the flight. This page
	// offers no delete: a flight is deleted only from the flight list (Terry, 2026-12-09).
	import { resolve } from '$app/paths';
	import { APP_NAME } from '#lib/app-name.ts';
	import FlightForm from '#lib/components/FlightForm.svelte';
	import { updateFlight } from '#lib/flight-client.ts';
	import type { FlightFormValue } from '#lib/flight-form.ts';
	import type { PageProps } from './$types';

	let { data, params }: PageProps = $props();
</script>

<svelte:head>
	<title>Edit flight – {APP_NAME}</title>
</svelte:head>

<p><a href={resolve('/flights')}>Back to flights</a></p>

<h1>Edit flight</h1>

<FlightForm
	values={data.values}
	currency={data.currency}
	ticket={data.ticket}
	ratios={data.ratios}
	submitLabel="Save changes"
	save={(value: FlightFormValue) => updateFlight(fetch, params.id, value, data.ticket !== null)}
/>
