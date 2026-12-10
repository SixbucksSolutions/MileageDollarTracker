<script lang="ts">
	import { APP_NAME } from '#lib/app-name.ts';
	import {
		asOfText,
		flownSection,
		tierHeadline,
		tierLines,
		totalRows,
		yearHeading
	} from '#lib/years-display.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head>
	<title>Years – {APP_NAME}</title>
</svelte:head>

<h1>Years</h1>

{#if data.years.length === 0}
	<p>No flights, PQP activity or thresholds yet.</p>
{:else}
	<p>{asOfText(data.years[0].asOf)}</p>

	{#each data.years as report (report.year)}
		{@const flown = flownSection(report)}
		<section aria-labelledby={`year-${report.year}`}>
			<h2 id={`year-${report.year}`}>{yearHeading(report)}</h2>

			<dl>
				{#each totalRows(report) as row (row.label)}
					<dt>{row.label}</dt>
					<dd>{row.value}</dd>
				{/each}
			</dl>

			{#if report.thresholds === null}
				<p>This year has no thresholds in the thresholds file, so it has no standing.</p>
			{:else}
				{#each report.tiers as tier (tier.tier)}
					<h3>{tierHeadline(tier)}</h3>
					<ul>
						{#each tierLines(tier) as line (line)}
							<li>{line}</li>
						{/each}
					</ul>
				{/each}
				{#if flown !== null}
					<h3>{flown.heading}</h3>
					<ul>
						{#each flown.lines as line (line)}
							<li>{line}</li>
						{/each}
					</ul>
				{/if}
			{/if}
		</section>
	{/each}
{/if}

<style>
	section {
		margin-block-end: 1.5rem;
	}

	/* The label and its value sit side by side, and wrap inside their own columns, so that the
	   page never scrolls sideways on a phone. */
	dl {
		display: grid;
		grid-template-columns: max-content 1fr;
		gap: 0.25rem 1rem;
		margin: 0 0 0.5rem;
	}

	dt {
		font-weight: bold;
	}

	dd {
		margin: 0;
		overflow-wrap: anywhere;
	}

	h3 {
		margin-block: 0.75rem 0.25rem;
		font-size: 1rem;
	}

	ul {
		margin-block: 0;
		padding-inline-start: 1.25rem;
	}
</style>
