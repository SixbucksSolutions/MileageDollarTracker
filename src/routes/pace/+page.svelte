<script lang="ts">
	import { APP_NAME } from '#lib/app-name.ts';
	import BurndownRate from '#lib/components/BurndownRate.svelte';
	import FlightChecks from '#lib/components/FlightChecks.svelte';
	import {
		NO_PACE_TEXT,
		PACE_ROWS,
		RATE_NOTE,
		paceFlightsRow,
		paceLineRow,
		paceRateRow,
		paceSections
	} from '#lib/pace-display.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let sections = $derived(paceSections(data.years));
	let showsRate = $derived(
		sections.some((section) => section.parts.some((line) => line.rate !== null))
	);
</script>

<svelte:head>
	<title>Pace – {APP_NAME}</title>
</svelte:head>

<h1>Pace</h1>

{#if sections.length === 0}
	<p>{NO_PACE_TEXT}</p>
{:else}
	<!-- Each part of a year names its row of the grid, by its tier (src/lib/pace-display.ts). -->
	<div class="years" style:--pace-rows={PACE_ROWS.lines} style:--pace-span={PACE_ROWS.count}>
		{#each sections as section (section.year)}
			<section aria-labelledby={`year-${section.year}`}>
				<h2 id={`year-${section.year}`}>{section.heading}</h2>
				<p>{section.dateLine}</p>
				{#each section.parts as line, index (index)}
					{#if line.rate !== null}
						<div class="rate" style:--pace-row={paceRateRow(line.rate)}>
							<BurndownRate rate={line.rate} />
						</div>
					{/if}
					<!-- One line, each space written out, so that the text reads exactly as the line. -->
					<!-- prettier-ignore -->
					<p style:--pace-row={paceLineRow(line)}>{#if line.name !== null}<strong>{line.name}</strong>{/if}{line.name === null ? '' : ' '}{line.text}</p>
				{/each}
				{#each section.flights as row, index (index)}
					<div class="flights" style:--pace-row={paceFlightsRow(row)}>
						<FlightChecks {row} />
					</div>
				{/each}
			</section>
		{/each}
	</div>
	{#if showsRate}
		<!-- After the years, because the rates and their verdicts lead (AGENTS.md, Look and feel). -->
		<p class="note">{RATE_NOTE}</p>
	{/if}
{/if}

<style>
	/*
		Direction A, Signage (AGENTS.md, Look and feel). Each year hangs from a rule in the tab colour
		down its left, under its heading on a tab, upper case by CSS so that its words do not change.
		On a computer of 1024 pixels and wider, the years sit side by side, two to a row. Every colour
		comes from a --mdt-* variable, and every text sits on a solid fill.

		RFC 2119 keywords; the capitals are load-bearing. Nothing here MAY give the page a fixed width
		or stop a line from wrapping, so that it never scrolls sideways on a phone (card #74).
	*/
	section {
		margin-block-end: var(--mdt-space-5);
		padding-inline-start: var(--mdt-space-4);
		border-inline-start: 4px solid var(--mdt-tab);
	}

	h2 {
		display: inline-block;
		margin-block: 0 var(--mdt-space-2);
		margin-inline-start: calc(-1 * var(--mdt-space-4));
		padding: 0.35rem 0.6rem;
		background: var(--mdt-tab);
		color: var(--mdt-on-tab);
		font-size: var(--mdt-text-sm);
		font-weight: 600;
		letter-spacing: 0.06em;
		text-transform: uppercase;
	}

	p {
		margin-block: var(--mdt-space-2);
		overflow-wrap: anywhere;
	}

	/* The date line under the tab. */
	h2 + p {
		margin-block: var(--mdt-space-1) var(--mdt-space-3);
		color: var(--mdt-muted);
		font-size: var(--mdt-text-sm);
	}

	strong {
		font-weight: 700;
	}

	/* A tier's rate stands apart from what is above it, and close to its own sentence below. */
	.rate {
		margin-block: var(--mdt-space-4) 0;
	}

	/* What the rate means, once, under the years. */
	.note {
		color: var(--mdt-muted);
		font-size: var(--mdt-text-sm);
	}

	/*
		Rows (card #124). Where the years sit side by side, the same part of each year MUST start at
		the same height, and a row MUST be as tall as its tallest year's part, so a line that wraps in
		one year pushes the same row down in the other. Each pair of years sits on the rows of the
		page's grid, and each year takes them as a subgrid, whose lines `PACE_ROWS` names from the
		tiers. Each part goes in its own row by name: the heading, the date line, then each rate, each
		line and each row of flights in its tier's row, as `--pace-row` gives it. A year without a rate
		or a line leaves its row empty, and a part never takes a row by its place in the year. There is no script and
		no fixed height. The markup stays a section for each year, in reading order.

		In the grid, margins add rather than collapse, so each part keeps the space above it, and the
		date line also the space below it, so that the parts are as far apart as on a phone. A margin
		MUST NOT depend on a part's place in the year, which is not its row.
	*/
	@media (width >= 64rem) {
		.years {
			display: grid;
			grid-template-columns: repeat(2, minmax(0, 1fr));
			column-gap: 2.5rem;
		}

		section {
			display: grid;
			grid-row: span var(--pace-span);
			grid-template-rows: subgrid var(--pace-rows);
			grid-template-columns: minmax(0, 1fr);
			align-items: start;
		}

		section > * {
			grid-row: var(--pace-row);
		}

		h2 {
			--pace-row: heading;
			justify-self: start;
		}

		section > p {
			margin-block: var(--mdt-space-2) 0;
		}

		h2 + p {
			--pace-row: date;
			margin-block: var(--mdt-space-1);
		}
	}
</style>
