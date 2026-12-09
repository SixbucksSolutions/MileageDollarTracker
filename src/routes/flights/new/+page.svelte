<script lang="ts">
	// Add a flight. The form sends it through the API, with a `POST` to the flight collection.
	import FlightForm from '#lib/components/FlightForm.svelte';
	import { resolve } from '$app/paths';
	import { APP_NAME } from '#lib/app-name.ts';
	import { createFlight } from '#lib/flight-client.ts';
	import type { FlightFormValue } from '#lib/flight-form.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head>
	<title>Add a flight – {APP_NAME}</title>
</svelte:head>

<h1>Add a flight</h1>

<FlightForm
	values={data.values}
	submitLabel="Add flight"
	save={(value: FlightFormValue) => createFlight(fetch, value)}
/>

<p><a href={resolve('/flights')}>Back to the flight list</a></p>
