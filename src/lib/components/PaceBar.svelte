<script lang="ts">
	// A tier's PQP as a bar (v1.04, board card 150): the share flown or booked, the projection stacked on
	// it, and two marks, the tier's threshold at 100% and the Safe PQP at 120%.
	//
	// RFC 2119 keywords; the capitals are load-bearing.
	//
	// - It draws only what it is given, and MUST NOT work out a PQP or a share. PQP is in whole tenths,
	//   as everywhere in the app, and a share is in whole percents of the threshold.
	// - The whole bar stands for 130%, or for the larger share when that is over 130%, up to 150%. Past
	//   150% the bar is full, and the key MUST still give the real share (Terry, 2026-12-16).
	// - `projectedPercent` is the whole share at December 31, not the projection alone, so its fill runs
	//   from the share flown or booked up to it. With null its fill and its key MUST be left out. A
	//   share of 0% or less draws nothing, and the key gives it as it is.
	// - What is drawn MUST be `aria-hidden`, and MUST hold no text. The labels and the key are plain
	//   text, with each space written out, so that a screen reader is given each once.
	// - Every colour MUST come from the palette in src/lib/styles/global.css. The fills and the marks
	//   have 3:1 against the page and the empty bar, in both schemes. A mark has less than that against
	//   a fill, so it MUST keep an edge of the page's colour on each side, which has 3:1 against both.
	//   `global-css.spec.ts` computes those ratios.
	// - The two fills are close in lightness, so a gap of the page's colour MUST stay between them.
	// - Under `forced-colors: active` the fills are set from system colours and differ by pattern: what is
	//   flown or booked is solid, and the projection is striped.
	// - The two labels MUST NOT overlap, at any width, text size or scale. See the note in the style.
	import { formatPqp } from '../activity-display.ts';
	import { formatCount } from '../years-display.ts';
	import { withMinusSign } from './list-table.ts';

	let {
		name,
		thresholdTenths,
		safeTenths,
		flownOrBookedPercent,
		projectedPercent
	}: {
		/** The tier's name, such as `Silver`. */
		name: string;
		/** The tier's PQP threshold, which the mark at 100% stands for. */
		thresholdTenths: number;
		/** The Safe PQP, which the mark at 120% stands for. */
		safeTenths: number;
		flownOrBookedPercent: number;
		/** The whole projected share at December 31, or null where there is nothing to project. */
		projectedPercent: number | null;
	} = $props();

	/** The shares that the two marks stand at, and the one halfway, where their labels part. */
	const TIER_AT = 100;
	const SAFE_AT = 120;
	const MIDDLE = (TIER_AT + SAFE_AT) / 2;

	/** The share that the whole bar stands for: at the least, and at the most. */
	const LEAST_SCALE = 130;
	const MOST_SCALE = 150;

	/** Written out as a value, because Svelte drops a space at the start or the end of a block. */
	const SPACE = ' ';

	let scale = $derived(
		Math.min(MOST_SCALE, Math.max(LEAST_SCALE, flownOrBookedPercent, projectedPercent ?? 0))
	);

	/** Where a share falls on the bar, in percents of the bar's length, and never outside the bar. */
	const along = (share: number) => (Math.min(Math.max(share, 0), scale) * 100) / scale;

	let flown = $derived(along(flownOrBookedPercent));
	let projection = $derived(projectedPercent === null ? 0 : along(projectedPercent) - flown);

	const percent = (share: number) => `${withMinusSign(formatCount(share))}%`;
</script>

<!-- prettier-ignore -->
{#snippet label(text: string, tenths: number)}
	<p class="label"><span class="line">{text}</span>{SPACE}<span class="line">{formatPqp(tenths)}</span></p>
{/snippet}

<div
	class="pace-bar"
	style:--tier={along(TIER_AT)}
	style:--middle={along(MIDDLE)}
	style:--safe={along(SAFE_AT)}
>
	<div class="figure">
		<div class="labels">
			<div class="place tier">{@render label(name, thresholdTenths)}</div>
			<div class="place safe">{@render label('Safe', safeTenths)}</div>
		</div>
		<div aria-hidden="true">
			<div class="track">
				{#if flown > 0}
					<div class="fill flown" style:inline-size="{flown}%"></div>
				{/if}
				{#if projection > 0}
					<div
						class={['fill', 'projected', flown > 0 && 'stacked']}
						style:inline-size="{projection}%"
					></div>
				{/if}
			</div>
			<div class="mark tier"></div>
			<div class="mark safe"></div>
		</div>
	</div>
	<div class="key">
		<p class="entry">
			<span class="swatch flown" aria-hidden="true"></span><span class="words">
				Flown or booked: {percent(flownOrBookedPercent)}
			</span>
		</p>
		{#if projectedPercent !== null}
			<p class="entry">
				<span class="swatch projected" aria-hidden="true"></span><span class="words">
					Projected: {percent(projectedPercent)}
				</span>
			</p>
		{/if}
	</div>
</div>

<style>
	/*
		The labels never overlap, because each has a place of its own in a flex row: the tier's runs from
		the bar's start to halfway between the marks, and Safe's from there to the bar's end. In its place
		a label is centred on its mark, by a least width of twice the way from the mark to the middle, and
		one too wide for that grows away from the other label. It is as wide as its longest word, so that a
		tier's name of several words takes a line for each and stays over its mark.

		Where Safe's label is wider than its whole place, on a narrow window, with enlarged text or a long
		number, the row wraps and Safe's label takes the row above the tier's, against the bar's end. So
		Safe's mark MUST start at the top of the figure: it is hidden behind its own label, and where the
		labels are in two rows it leads down to the bar past the end of the tier's, whose place never
		reaches it. The tier's label is always in the row next to the bar.

		`cqi` is a hundredth of the bar's length, and the variables say where on the bar each share falls.
	*/
	.pace-bar {
		--label-gap: var(--mdt-space-2);
		--bar-height: 1.75rem;
		--mark-above: var(--mdt-space-2);
		--mark-below: 6px;
		--mark-width: 3px;
		--edge: 1px;
		--fill-gap: 2px;
		max-inline-size: 40rem;
	}

	.figure {
		position: relative;
		isolation: isolate;
		container-type: inline-size;
	}

	.labels {
		position: relative;
		z-index: 1;
		display: flex;
		flex-wrap: wrap-reverse;
		column-gap: var(--label-gap);
	}

	/* A place is as tall as its row, with its label at the foot, so that Safe's hides its mark. */
	.place {
		display: flex;
		flex-direction: column;
		justify-content: flex-end;
		background: var(--mdt-page);
	}

	/* A pixel less than its share of the row, so that rounding never wraps a row that fits. */
	.place.tier {
		--reach: calc((var(--middle) - var(--tier)) * 1cqi - var(--label-gap) / 2 - 1px);
		flex: 0 0 calc(var(--middle) * 1cqi - var(--label-gap) / 2 - 1px);
		min-inline-size: 0;
		align-items: flex-end;
	}

	.place.safe {
		--reach: calc((var(--safe) - var(--middle)) * 1cqi - var(--label-gap) / 2);
		flex: 0 0 calc((100 - var(--middle)) * 1cqi - var(--label-gap) / 2);
		max-inline-size: 100%;
		margin-inline-start: auto;
		align-items: flex-start;
	}

	.label {
		inline-size: min-content;
		min-inline-size: calc(2 * var(--reach));
		max-inline-size: 100%;
		margin: 0;
		padding-block-end: var(--mdt-space-1);
		font-size: var(--mdt-text-sm);
		font-weight: 600;
		line-height: var(--mdt-leading-tight);
		text-align: center;
		overflow-wrap: break-word;
	}

	.line {
		display: block;
	}

	.track {
		display: flex;
		block-size: var(--bar-height);
		margin-block-start: var(--mark-above);
		overflow: hidden;
		background: var(--mdt-bar-track);
	}

	.fill {
		flex: none;
	}

	.flown {
		background: var(--mdt-bar-flown);
	}

	.projected {
		background: var(--mdt-bar-projected);
	}

	/* The gap between the fills is inside the projection, so that both end where their shares do. */
	.fill.stacked {
		border-inline-start: var(--fill-gap) solid var(--mdt-page);
	}

	/* A mark is centred on its share, with an edge of the page's colour on each side of it. */
	.mark {
		position: absolute;
		inset-block-end: calc(-1 * var(--mark-below));
		inline-size: calc(var(--mark-width) + 2 * var(--edge));
		margin-inline-start: calc(var(--mark-width) / -2 - var(--edge));
		border: 0 solid var(--mdt-page);
		border-inline-width: var(--edge);
		background: var(--mdt-bar-mark);
	}

	.mark.tier {
		inset-inline-start: calc(var(--tier) * 1%);
		block-size: calc(var(--mark-above) + var(--bar-height) + var(--mark-below));
	}

	.mark.safe {
		inset-block-start: 0;
		inset-inline-start: calc(var(--safe) * 1%);
	}

	.key {
		display: flex;
		flex-wrap: wrap;
		gap: var(--mdt-space-1) 1.25rem;
		margin-block-start: var(--mdt-space-3);
	}

	.entry {
		display: flex;
		align-items: baseline;
		gap: var(--mdt-space-2);
		min-inline-size: 0;
		margin: 0;
	}

	.words {
		min-inline-size: 0;
		overflow-wrap: anywhere;
	}

	.swatch {
		flex: none;
		inline-size: 0.75em;
		block-size: 0.75em;
		border-radius: var(--mdt-radius);
	}

	/*
		Forced colours would take every fill away, so each is set from the system's: solid for what is
		flown or booked, stripes for the projection, and an outline for the empty bar.
	*/
	@media (forced-colors: active) {
		.track,
		.fill,
		.mark,
		.swatch {
			forced-color-adjust: none;
		}

		.track {
			outline: 1px solid CanvasText;
			background: Canvas;
		}

		.flown {
			background: CanvasText;
		}

		.projected {
			background: repeating-linear-gradient(135deg, CanvasText 0 2px, Canvas 2px 6px);
		}

		.swatch {
			outline: 1px solid CanvasText;
		}

		.fill.stacked {
			border-color: Canvas;
		}

		.mark {
			border-color: Canvas;
			background: CanvasText;
		}
	}
</style>
