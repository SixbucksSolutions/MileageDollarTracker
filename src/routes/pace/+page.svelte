<script lang="ts">
	import { APP_NAME } from '#lib/app-name.ts';
	import FlightChecks from '#lib/components/FlightChecks.svelte';
	import { NO_PACE_TEXT, paceSections } from '#lib/pace-display.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let sections = $derived(paceSections(data.years));
</script>

<svelte:head>
	<title>Pace – {APP_NAME}</title>
</svelte:head>

<h1>Pace</h1>
<div id="scratch-wide" style="width: 600px; height: 4px">Scratch wide element</div>

{#if sections.length === 0}
	<p>{NO_PACE_TEXT}</p>
{:else}
	{#each sections as section (section.year)}
		<section aria-labelledby={`year-${section.year}`}>
			<h2 id={`year-${section.year}`}>{section.heading}</h2>
			<p>{section.dateLine}</p>
			{#each section.lines as line, index (index)}
				<p>{line}</p>
			{/each}
			{#each section.flights as row, index (index)}
				<FlightChecks {row} />
			{/each}
		</section>
	{/each}
{/if}

<style>
	section {
		margin-block-end: 1.5rem;
	}

	p {
		overflow-wrap: anywhere;
	}
</style>
