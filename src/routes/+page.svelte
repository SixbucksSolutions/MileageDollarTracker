<script lang="ts">
	import { resolve } from '$app/paths';
	import { APP_NAME } from '#lib/app-name.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head>
	<title>{APP_NAME}</title>
</svelte:head>

<h1>{APP_NAME}</h1>
<p>
	<a href={resolve('/flights')}>See the flights</a> or
	<a href={resolve('/flights/new')}>add a flight</a>.
</p>

{#if data.schema.ok}
	<p>Schema version: {data.schema.version}</p>
{:else}
	<p>Schema version unavailable: {data.schema.message}</p>
{/if}
