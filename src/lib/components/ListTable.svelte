<script lang="ts">
	// The table of the flight and activity lists (card #129) and of the import preview (card #130), so
	// that they read as one design. The page writes the caption, the header row and the bodies, and this
	// component draws them by the rules below. A rule here reaches the page's cells through `:global`,
	// always under this component's own table, so that it styles no other table.
	//
	// RFC 2119 keywords; the capitals are load-bearing.
	//
	// - Each column's alignment MUST be set by a class on its header cell and on each of its cells,
	//   never by position, because a year's cell spans its rows and a body row's cells then do not
	//   line up with the header's by position (card #126): `mid` centres, `end` right-aligns, and
	//   `num` right-aligns a number a reader compares down its column, in tabular figures (card #122).
	//   A cell with none of them is left-aligned, and so is its header.
	// - Every cell MUST take the same padding at each side, so that the gap between one column's
	//   content and the next is the same for every pair. Every column MUST be as wide as its widest
	//   content, except the one whose header has the class `fill`, which takes the rest of the
	//   table's width. A list MUST mark exactly one such column. A table with `fit` is only as wide as
	//   its columns, and MUST mark none: the import preview's tables, some of which have no
	//   left-aligned column that could take the rest (card #130).
	// - A route's cell is a `td` with the classes `mid` and `route`, and holds three spans with no space
	//   between them: `from`, the origin, then ` to `, then `dest`, the destination.
	// - A year's cell is a `th` with the classes `mid` and `year`, `scope="rowgroup"` and a rowspan
	//   of its rows, in the first row of the year's own `tbody`.
	import type { Snippet } from 'svelte';

	let {
		style,
		fit = false,
		children
	}: { style?: string; fit?: boolean; children: Snippet } = $props();
</script>

<table {style} class={fit ? 'fit' : undefined}>{@render children()}</table>

<style>
	/* The table fills the content width. */
	table {
		width: 100%;
		font-size: var(--mdt-text-sm);
	}

	/* A table as wide as its columns, so that no column has spare width (card #130). */
	table.fit {
		width: auto;
	}

	/* The caption is small, in capitals. */
	table :global(caption) {
		font-size: var(--mdt-text-xs);
		letter-spacing: 0.06em;
		text-transform: uppercase;
	}

	/* No heading or cell wraps. Every cell has the same padding at each side, so that the gap between
	   two columns' content is the same everywhere. It is space-2, so that the flight list's twelve
	   columns fit a 1,280-pixel window's content width with a price in another currency (card #129). */
	table :global(:is(th, td)) {
		white-space: nowrap;
		padding: var(--mdt-space-1) var(--mdt-space-2);
		text-align: start;
	}

	/* RFC 2119 keywords; the capitals are load-bearing. The Ticket column of the flight list, its header
	   and its cells, MUST have a narrower padding at each side than every other cell, and MUST be the
	   only column that does (Terry, 2026-12-18: "Narrow its padding"; card #188), so that the list with
	   a ticket fits a 1,280-pixel window with a price in another currency. */
	table :global(:is(th, td).ticket) {
		padding-inline: var(--mdt-ticket-cell-padding);
	}

	table :global(thead th) {
		font-size: var(--mdt-text-xs);
		letter-spacing: 0.04em;
		text-transform: uppercase;
	}

	/* A row's header cell, its date, is drawn as plain text. */
	table :global(tbody th) {
		font-weight: 400;
	}

	table :global(:is(th, td).mid) {
		text-align: center;
	}

	/* A label that is right-aligned, such as a flight number, in proportional figures (card #122). */
	table :global(:is(th, td).end) {
		text-align: end;
	}

	/* RFC 2119 keywords; the capitals are load-bearing. A number a reader compares down its column is
	   right-aligned and MUST be in tabular figures, so that its digits line up. Other rules MUST NOT
	   set them, the table's included, because Inter's tabular hyphen would widen each date (card #122). */
	table :global(:is(th, td).num) {
		text-align: end;
		font-variant-numeric: tabular-nums;
	}

	/* A route is centred on its " to ": the origin ends, and the destination starts, at the same place
	   in every row, because each sits in a box as wide as "WWW", three of Inter's widest capital, W
	   (about 1.0em). WebKit draws "WWW" 3.005em wide at the cell's size, and Chromium at 150% zoom up
	   to 3.09em, so the box is 3.1em. The boxes are inline, so that the cell reads and copies as
	   "AAA to BBB" (card #126). */
	table :global(.route .from),
	table :global(.route .dest) {
		display: inline-block;
		width: 3.1em;
	}

	table :global(.route .from) {
		text-align: end;
	}

	table :global(.route .dest) {
		text-align: start;
	}

	/* The one column that takes the rest of the width. A table's columns are never narrower than their
	   content, so the others keep theirs, and the spare width is not shared out among them. */
	table :global(th.fill) {
		width: 100%;
	}

	/* A year's cell spans that year's rows, centred across and down. It sits on the page colour, so
	   that it takes no row's stripe. The stripes start again in each year, whose first row is plain. */
	table :global(th.year) {
		vertical-align: middle;
		background: var(--mdt-page);
	}

	/* A heavier rule between one year's rows and the next. */
	table :global(tbody + tbody) {
		border-block-start: 2px solid var(--mdt-rule);
	}
</style>
