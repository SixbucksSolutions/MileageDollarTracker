<script lang="ts">
	import { APP_NAME } from '#lib/app-name.ts';
	import FlightChecks from '#lib/components/FlightChecks.svelte';
	import {
		NO_PACE_TEXT,
		PACE_ROWS,
		VERDICT_TEXT,
		paceFlightsRow,
		paceLineRow,
		paceSections,
		type PaceVerdict
	} from '#lib/pace-display.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let sections = $derived(paceSections(data.years));

	/** The class of each verdict's badge. */
	const BADGE: Record<PaceVerdict, string> = { onPace: 'on-pace', behind: 'behind' };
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
					<!-- One line, each space written out, so that the text reads exactly as the line. -->
					<!-- prettier-ignore -->
					<p style:--pace-row={paceLineRow(line)}>{#if line.name !== null}<strong>{line.name}</strong>{/if}{line.name === null ? '' : ' '}{line.text}{line.verdict === null ? '' : ' '}{#if line.verdict !== null}<span class="verdict {BADGE[line.verdict]}">{VERDICT_TEXT[line.verdict]}</span>{/if}</p>
				{/each}
				{#each section.flights as row, index (index)}
					<div class="flights" style:--pace-row={paceFlightsRow(row)}>
						<FlightChecks {row} />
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

	/*
		A projected tier's verdict, as a solid badge at the body's size. On a phone it sits on its own
		line under its sentence and is as wide as its words, which fit on one line at 402 pixels, so it
		does not wrap; only on a window too narrow for them does it wrap rather than scroll sideways.
		On a wider window it follows its sentence.
	*/
	.verdict {
		display: block;
		inline-size: max-content;
		max-inline-size: 100%;
		margin-block-start: var(--mdt-space-1);
		padding: 0.05rem 0.45rem;
		border-radius: var(--mdt-radius);
		font-size: 1em;
		font-weight: 700;
	}

	@media (width >= 40rem) {
		.verdict {
			display: inline-block;
			margin-block-start: 0;
		}
	}

	.verdict.on-pace {
		background: var(--mdt-ok);
		color: var(--mdt-on-ok);
	}

	.verdict.behind {
		background: var(--mdt-signal);
		color: var(--mdt-on-signal);
	}

	/*
		Rows (card #124). Where the years sit side by side, the same part of each year MUST start at
		the same height, and a row MUST be as tall as its tallest year's part, so a line that wraps in
		one year pushes the same row down in the other. Each pair of years sits on the rows of the
		page's grid, and each year takes them as a subgrid, whose lines `PACE_ROWS` names from the
		tiers. Each part goes in its own row by name: the heading, the date line, then each line and
		each row of flights in its tier's row, as `--pace-row` gives it. A year without a line leaves
		its row empty, and a part never takes a row by its place in the year. There is no script and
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

	/* Under forced colours the fills go, so an outline keeps each badge a shape of its own. */
	@media (forced-colors: active) {
		.verdict {
			outline: 1px solid CanvasText;
		}
	}
</style>
