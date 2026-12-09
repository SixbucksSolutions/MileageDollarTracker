<script lang="ts">
	import FlightForm from '#lib/components/FlightForm.svelte';
	import { resolve } from '$app/paths';
	import { APP_NAME } from '#lib/app-name.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<svelte:head>
	<title>Add a flight – {APP_NAME}</title>
</svelte:head>

<h1>Add a flight</h1>

<FlightForm
	values={form?.values ?? data.values}
	errors={form?.errors ?? {}}
	submitLabel="Add flight"
/>

<p><a href={resolve('/flights')}>Back to the flight list</a></p>
