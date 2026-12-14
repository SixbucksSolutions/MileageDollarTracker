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
	/*
		Direction A, Signage (AGENTS.md, Look and feel), as /pace draws it: each year hangs from a rule
		in the tab colour down its left, under its heading on a tab, upper case by CSS so that its words
		do not change. Every colour comes from a --mdt-* variable, and every text sits on a solid fill.

		RFC 2119 keywords; the capitals are load-bearing. Nothing here MAY give the page a fixed width
		or stop a line from wrapping, so that it never scrolls sideways on a phone (card #74).
	*/

	/* The line that says what day the page is as of. */
	h1 + p {
		color: var(--mdt-muted);
		font-size: var(--mdt-text-sm);
	}

	section {
		margin-block-end: var(--mdt-space-5);
		padding-inline-start: var(--mdt-space-4);
		border-inline-start: 4px solid var(--mdt-tab);
	}

	h2 {
		display: inline-block;
		margin-block: 0 var(--mdt-space-3);
		margin-inline-start: calc(-1 * var(--mdt-space-4));
		padding: 0.35rem 0.6rem;
		background: var(--mdt-tab);
		color: var(--mdt-on-tab);
		font-size: var(--mdt-text-sm);
		font-weight: 600;
		letter-spacing: 0.06em;
		text-transform: uppercase;
	}

	/* The label and its value sit side by side, and wrap inside their own columns, so that the
	   page never scrolls sideways on a phone. The values are prose with numbers in it, not a table's
	   number column, so they MUST NOT be in tabular figures (card #122). */
	dl {
		display: grid;
		grid-template-columns: max-content 1fr;
		gap: var(--mdt-space-1) var(--mdt-space-4);
		margin: 0 0 var(--mdt-space-3);
	}

	dt {
		font-weight: 600;
	}

	dd {
		margin: 0;
		overflow-wrap: anywhere;
	}

	p {
		overflow-wrap: anywhere;
	}

	/* Each tier's verdict, over its margins. */
	h3 {
		margin-block: var(--mdt-space-4) var(--mdt-space-1);
		padding-block-start: var(--mdt-space-2);
		border-block-start: 1px solid var(--mdt-rule);
		font-size: var(--mdt-text-base);
		font-weight: 700;
	}

	ul {
		margin-block: 0;
		padding-inline-start: 1.25rem;
	}

	li {
		margin-block: var(--mdt-space-1);
		overflow-wrap: anywhere;
	}
</style>
