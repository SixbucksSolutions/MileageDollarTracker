<script lang="ts">
	// Add a flight. The form sends it through the API, with a `POST` to the flight collection.
	import FlightForm from '#lib/components/FlightForm.svelte';
	import { resolve } from '$app/paths';
	import { APP_NAME } from '#lib/app-name.ts';
	import { flightAdder } from '#lib/flight-client.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	// One `Idempotency-Key`, made when the form opens and sent on every attempt from it, so that
	// adding again after a lost answer cannot save the flight twice. After an add the page goes on
	// to the list, so a form never needs a second key.
	const save = flightAdder(fetch);
</script>

<svelte:head>
	<title>Add a flight – {APP_NAME}</title>
</svelte:head>

<h1>Add a flight</h1>

<FlightForm values={data.values} submitLabel="Add flight" {save} />

<p><a href={resolve('/flights')}>Back to the flight list</a></p>
