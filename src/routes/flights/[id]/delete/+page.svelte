<script lang="ts">
	// The page the list's Delete link opens when JavaScript is off. With JavaScript, the list opens
	// a dialog with the same details and the same form instead.
	import { resolve } from '$app/paths';
	import { APP_NAME } from '#lib/app-name.ts';
	import DeleteFlightConfirm from '#lib/components/DeleteFlightConfirm.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head>
	<title>Delete flight – {APP_NAME}</title>
</svelte:head>

<h1>Delete this flight?</h1>

<p>This cannot be undone.</p>

<DeleteFlightConfirm flight={data.flight}>
	{#snippet cancel()}
		<a href={resolve('/flights')}>Cancel</a>
	{/snippet}
</DeleteFlightConfirm>
