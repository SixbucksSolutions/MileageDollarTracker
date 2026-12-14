<script lang="ts">
	// One row of the pace page's United-operated flights: the label, then a check for each flight the
	// tier's minimum asks for, the first `met` of them met. It is drawn as inline SVG and not as an
	// emoji, because an emoji's colours belong to the platform's font and cannot be checked.
	//
	// RFC 2119 keywords; the capitals are load-bearing.
	//
	// - The row MUST be one image to a screen reader: `role="img"` with the row's `text` as its
	//   `aria-label`, which starts with the visible label, and every SVG MUST be `aria-hidden` and
	//   not `focusable`.
	// - A met check MUST be a filled square and a not-met check MUST be an outlined one, so that they
	//   read apart without colour (WCAG 1.4.1), in grayscale and under forced colours.
	// - The colours MUST come from the palette in src/lib/styles/global.css (`--mdt-check-met`,
	//   `--mdt-check-met-tick` and `--mdt-check-unmet`), and MUST keep a contrast ratio of at least
	//   7:1 (WCAG 2.x level AAA) against what they sit on in both schemes.
	//   `flight-checks-render.spec.ts` computes the ratios from this file and the palette:
	//   - Met: in light, a white check on `#1b5e20`, 7.87:1, and the fill 7.87:1 against the white
	//     page; in dark, a `#0b1424` check on `#66bb6a`, 7.79:1, and the fill 7.79:1 against the
	//     dark page.
	//   - Not met: the outline and the check in `#595959`, 7.00:1 against the white page, and in
	//     `#9aa5b8`, 7.41:1 against the dark page.
	// - Under `forced-colors: active` the browser replaces colours, so every shape here is set from
	//   the system colours `CanvasText` and `Canvas` with `forced-color-adjust: none`: the met check is
	//   a `CanvasText` square with a `Canvas` check, and the not-met one a `CanvasText` outline with a
	//   `CanvasText` check on `Canvas`, which differ by the fill as they do in colour.
	// - A check is `1.2em` square with a gap, and the row wraps, so that it does not scroll sideways
	//   at 402 CSS pixels.
	import type { FlightRow } from '../pace-display.ts';

	let { row }: { row: FlightRow } = $props();

	let checks = $derived(Array.from({ length: row.required }, (_, index) => index < row.met));
</script>

<div class="row" role="img" aria-label={row.text}>
	<span class="label">{row.label}:</span>
	<span class="checks">
		{#each checks as met, index (index)}
			<svg class="check" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
				{#if met}
					<rect class="box filled" x="0" y="0" width="24" height="24" rx="4" />
					<path class="tick on-fill" d="M6 12.5l4 4 8-9" />
				{:else}
					<rect class="box outlined" x="1" y="1" width="22" height="22" rx="3.5" />
					<path class="tick on-page" d="M6 12.5l4 4 8-9" />
				{/if}
			</svg>
		{/each}
	</span>
</div>

<style>
	.row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		column-gap: var(--mdt-space-2);
		row-gap: var(--mdt-space-1);
		/*
			The space is above the row only. In a page's flow the space below it collapsed into what
			came next, so it looks the same there, and on the pace page's grid, where margins add, it
			keeps the rows the same distance apart (card #124).
		*/
		margin-block: var(--mdt-space-3) 0;
	}

	/* The label is semibold, as Signage draws it (AGENTS.md, Look and feel). */
	.label {
		font-weight: 600;
		overflow-wrap: anywhere;
	}

	.checks {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.3rem;
	}

	.check {
		width: 1.2em;
		height: 1.2em;
		flex: none;
	}

	.box.filled {
		fill: var(--mdt-check-met);
	}

	.box.outlined {
		fill: none;
		stroke: var(--mdt-check-unmet);
		stroke-width: 2;
	}

	.tick {
		fill: none;
		stroke-width: 3;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	.tick.on-fill {
		stroke: var(--mdt-check-met-tick);
	}

	.tick.on-page {
		stroke: var(--mdt-check-unmet);
	}

	@media (forced-colors: active) {
		.check {
			forced-color-adjust: none;
		}

		.box.filled {
			fill: CanvasText;
		}

		.box.outlined {
			fill: Canvas;
			stroke: CanvasText;
		}

		.tick.on-fill {
			stroke: Canvas;
		}

		.tick.on-page {
			stroke: CanvasText;
		}
	}
</style>
