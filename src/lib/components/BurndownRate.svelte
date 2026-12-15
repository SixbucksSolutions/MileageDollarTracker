<script lang="ts">
	// A projected tier's burndown rate with its verdict beside it, as /pace and /years both draw it
	// (v1.03, card #137): what the number is, the number, then the verdict as a solid badge.
	//
	// RFC 2119 keywords; the capitals are load-bearing.
	//
	// - The three MUST be one paragraph of plain text, `Silver burndown rate 1.10 On pace.`, with each
	//   space written out, so that a screen reader says what the number is, the number and its
	//   verdict in that order, once, with no label beside the text to say it again.
	// - The number MUST be in the text colour and the verdict MUST be in words on its badge, so that
	//   colour is never the only sign of good or bad.
	// - Which tier's number is large is `rate.large`, which src/lib/pace-display.ts decides. This
	//   component MUST NOT decide it again, and MUST NOT work out any figure.
	// - The number is not a table cell, so it MUST NOT be in tabular figures (card #122).
	// - A tier with no rate MUST NOT be drawn at all: the page leaves this component out.
	import { VERDICT_TEXT, type BurndownRate, type PaceVerdict } from '../pace-display.ts';

	let { rate }: { rate: BurndownRate } = $props();

	/** The class of each verdict's badge. */
	const BADGE: Record<PaceVerdict, string> = { onPace: 'on-pace', behind: 'behind' };
</script>

<!-- prettier-ignore -->
<p class="burndown"><span class="name">{rate.label}</span> <span class={['number', rate.large && 'large']}>{rate.value}</span> <span class="verdict {BADGE[rate.verdict]}">{VERDICT_TEXT[rate.verdict]}</span></p>

<style>
	/*
		On a phone the name, the number and the badge sit one under the other, so that the badge has a
		line of its own whatever the number's width. It is as wide as its words, which fit on one line
		at 402 pixels, so it does not wrap; only where they do not fit, on a narrower window or with
		enlarged text, does it wrap rather than scroll sideways. The column MUST have a least width of
		0, because a grid's automatic column grows to the badge's words instead, past the window. On a
		wider window the badge sits beside the number, and drops under it only when a long number
		leaves it no room.
	*/
	.burndown {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		justify-items: start;
		row-gap: var(--mdt-space-1);
		margin: 0;
	}

	.name {
		font-size: var(--mdt-text-sm);
		font-weight: 600;
	}

	.number {
		max-inline-size: 100%;
		font-size: var(--mdt-text-2xl);
		font-weight: 700;
		line-height: 1;
		letter-spacing: -0.01em;
		overflow-wrap: anywhere;
	}

	.number.large {
		font-size: var(--mdt-text-3xl);
	}

	/* The verdict, as a solid badge at the body's size. */
	.verdict {
		inline-size: max-content;
		max-inline-size: 100%;
		margin-block-start: var(--mdt-space-1);
		padding: 0.05rem 0.45rem;
		border-radius: var(--mdt-radius);
		font-size: 1em;
		font-weight: 700;
	}

	.verdict.on-pace {
		background: var(--mdt-ok);
		color: var(--mdt-on-ok);
	}

	.verdict.behind {
		background: var(--mdt-signal);
		color: var(--mdt-on-signal);
	}

	@media (width >= 40rem) {
		.burndown {
			display: flex;
			flex-wrap: wrap;
			align-items: center;
			column-gap: var(--mdt-space-3);
		}

		.name {
			flex-basis: 100%;
		}

		.verdict {
			margin-block-start: 0;
		}
	}

	/* Under forced colours the fills go, so an outline keeps each badge a shape of its own. */
	@media (forced-colors: active) {
		.verdict {
			outline: 1px solid CanvasText;
		}
	}
</style>
