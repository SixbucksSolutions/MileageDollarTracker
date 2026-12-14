<script lang="ts" module>
	/**
	 * The rows in runs of consecutive rows whose dates, stored as `YYYY-MM-DD`, fall in the same
	 * calendar year, in the order given, which the list keeps. A year that came back after another
	 * year's rows would start a second run, so the order never changes.
	 */
	export function yearGroups<T>(
		rows: readonly T[],
		dateOf: (row: T) => string
	): { year: string; rows: T[] }[] {
		const groups: { year: string; rows: T[] }[] = [];
		for (const row of rows) {
			const year = dateOf(row).slice(0, 4);
			const last = groups.at(-1);
			if (last?.year === year) last.rows.push(row);
			else groups.push({ year, rows: [row] });
		}
		return groups;
	}
</script>

<script lang="ts">
	// The table of the flight and activity lists (card #129), so that the two read as one design. The
	// page writes the caption, the header row and the bodies, and this component draws them by the
	// rules below. A rule here reaches the page's cells through `:global`, always under this
	// component's own table, so that it styles no other table.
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
	//   table's width. A list MUST mark exactly one such column.
	// - A year's cell is a `th` with the classes `mid` and `year`, `scope="rowgroup"` and a rowspan
	//   of its rows, in the first row of the year's own `tbody`.
	import type { Snippet } from 'svelte';

	let { style, children }: { style?: string; children: Snippet } = $props();
</script>

<table {style}>{@render children()}</table>

<style>
	/* The table fills the content width. */
	table {
		width: 100%;
		font-size: var(--mdt-text-sm);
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
	   right-aligned and MUST be in tabular figures, so that its digits line up. No other rule MAY set
	   them, the table's included, because Inter's tabular hyphen would widen each date (card #122). */
	table :global(:is(th, td).num) {
		text-align: end;
		font-variant-numeric: tabular-nums;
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
