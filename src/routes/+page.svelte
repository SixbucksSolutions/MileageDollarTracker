<script lang="ts">
	import { APP_NAME } from '#lib/app-name.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head>
	<title>{APP_NAME}</title>
</svelte:head>

<h1>{APP_NAME}</h1>
<p>This page is a placeholder until sign-in and flights land.</p>

{#if data.schema.ok}
	<p>Schema version: {data.schema.version} (applied {data.schema.appliedAt} UTC)</p>
{:else}
	<p>Schema version unavailable: {data.schema.message}</p>
{/if}
