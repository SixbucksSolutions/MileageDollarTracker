<script lang="ts">
	import { APP_NAME } from '#lib/app-name.ts';
	import TierStatus from '#lib/components/TierStatus.svelte';
	import { NO_PACE_TEXT, PACE_ROWS, paceSections, paceTierRows } from '#lib/pace-display.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let sections = $derived(paceSections(data.years));
</script>

<svelte:head>
	<title>Pace – {APP_NAME}</title>
</svelte:head>

<h1>Pace</h1>

{#if sections.length === 0}
	<p>{NO_PACE_TEXT}</p>
{:else}
	<!-- Each part of a year names its rows of the grid, by its tier (src/lib/pace-display.ts). -->
	<div class="years" style:--pace-rows={PACE_ROWS.lines} style:--pace-span={PACE_ROWS.count}>
		{#each sections as section (section.year)}
			<section aria-labelledby={`year-${section.year}`}>
				<h2 id={`year-${section.year}`}>{section.heading}</h2>
				{#each section.tiers as status (status.tier)}
					<div class="tier" style:--pace-row={paceTierRows(status.tier)}>
						<TierStatus {status} named />
					</div>
				{/each}
			</section>
		{/each}
	</div>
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
		margin-block-end: 1.75rem;
		padding-inline-start: var(--mdt-space-4);
		border-inline-start: 4px solid var(--mdt-tab);
	}

	h2 {
		display: inline-block;
		margin-block: 0;
		margin-inline-start: calc(-1 * var(--mdt-space-4));
		padding: 0.35rem 0.6rem;
		background: var(--mdt-tab);
		color: var(--mdt-on-tab);
		font-size: var(--mdt-text-sm);
		font-weight: 600;
		letter-spacing: 0.06em;
		text-transform: uppercase;
	}

	/* Each tier stands apart from what is above it, and its badge close to its own line. */
	.tier {
		margin-block: 1.125rem 0;
	}

	/*
		Rows (card #124). Where the years sit side by side, the same part of each year MUST start at
		the same height, and a row MUST be as tall as its tallest year's part, so a line that wraps in
		one year pushes the next tier down in the other. Each pair of years sits on the rows of the
		page's grid, and each year takes them as a subgrid, whose lines `PACE_ROWS` names from the
		tiers: the heading, then a row for each tier's badge and a row for its line. Each tier goes in
		its own two rows by name, as `--pace-row` gives them, and takes them as a subgrid too, so that
		its badge falls in the first and its line in the second. A tier without a line leaves that row
		empty, and a tier never takes a row by its place in the year. There is no script and no fixed
		height. The markup stays a section for each year, in reading order.

		In the grid, margins add rather than collapse, so each part has a space above it only, and the
		parts are as far apart as on a phone. A margin MUST NOT depend on a part's place in the year,
		which is not its row.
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

		.tier {
			display: grid;
			grid-template-rows: subgrid;
			grid-template-columns: minmax(0, 1fr);
			align-items: start;
		}
	}
</style>
