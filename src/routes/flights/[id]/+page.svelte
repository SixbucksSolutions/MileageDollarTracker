<script lang="ts">
	// Edit one flight. The form posts without JavaScript, to `?/update`. This page offers no delete:
	// a flight is deleted only from the flight list (Terry, 2026-12-09).
	import { resolve } from '$app/paths';
	import { APP_NAME } from '#lib/app-name.ts';
	import FlightForm from '#lib/components/FlightForm.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<svelte:head>
	<title>Edit flight – {APP_NAME}</title>
</svelte:head>

<p><a href={resolve('/flights')}>Back to flights</a></p>

<h1>Edit flight</h1>

<!-- After a failed update the form shows what was submitted, not what is saved. -->
{#if form?.errors && form.values}
	<FlightForm
		values={form.values}
		errors={form.errors}
		submitLabel="Save changes"
		action="?/update"
	/>
{:else}
	<FlightForm values={data.values} submitLabel="Save changes" action="?/update" />
{/if}
