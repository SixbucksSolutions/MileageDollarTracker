<script lang="ts">
	// A tier of a paced year as /pace and /years both draw it (v1.03, card #141): its badge, a met
	// tier's date beside the badge, and at most one short line under it.
	//
	// RFC 2119 keywords; the capitals are load-bearing.
	//
	// - The text MUST be plain, with each space written out, `Silver: Met as of 2097-09-14` and then
	//   `Safety margin: 25%`, so that a screen reader is given the tier, the badge and the line in that
	//   order, once, with no label beside the text to say it again.
	// - `heading` makes the name, the badge and the date one h3, as /years needs, with the line a
	//   paragraph under it and outside it. It MUST NOT change how anything is drawn, so `.status` sets
	//   what a heading would otherwise bring (card #143).
	// - The badge's words MUST be in normal case here, and only CSS puts them in capitals, so that a
	//   screen reader is given words.
	// - The badge and the line come from `tierStatus` in src/lib/pace-display.ts, which decides them.
	//   This component MUST NOT decide them again, and MUST NOT work out any figure.
	// - A tier with no line MUST have nothing in its place: no zero, dash or placeholder.
	// - The date is not a number that a reader compares, so it MUST NOT be in tabular figures (card #122).
	// - `chance`, which only /years passes, is the tier's chance, `91% chance`, from `reportTierChance`,
	//   drawn right after the badge in the badge's heading, and only from 1024 pixels (card #173). Under
	//   that it MUST be `display: none`, so that the line is the same to the pixel as without it, and
	//   /pace, which passes none, MUST NOT change. Its figure is in tabular figures, and its words are not.
	import { BADGE_TEXT, type TierBadge, type TierChance, type TierStatus } from '../pace-display.ts';

	let {
		status,
		heading = false,
		chance = null
	}: { status: TierStatus; heading?: boolean; chance?: TierChance | null } = $props();

	/** The class of each badge. */
	const CLASS: Record<TierBadge, string> = {
		met: 'met',
		onPace: 'on-pace',
		flyMore: 'fly-more',
		impossible: 'impossible'
	};

	/** Written out as a value, because Svelte drops a space at the start or the end of a block. */
	const SPACE = ' ';
</script>

<!-- prettier-ignore -->
<svelte:element this={heading ? 'h3' : 'p'} class="status"><strong class="name">{status.name}:</strong> <span class="badge {CLASS[status.badge]}">{BADGE_TEXT[status.badge]}</span>{#if status.asOf !== null}{SPACE}<span class="as-of">{status.asOf}</span>{/if}{#if chance !== null}{SPACE}<span class="chance"><span class="figure">{chance.figure}</span>{SPACE}{chance.words}</span>{/if}</svelte:element>
{#if status.line !== null}
	<p class="line">{status.line}</p>
{/if}

<style>
	/*
		The name, the badge and the date sit on one line, on one baseline, and the name is as wide for
		every tier, so that the badges of a year start at the same place. The line wraps only where its
		parts do not fit, on a narrow window or with enlarged text: the date drops under the name, then
		the badge, and a badge wider than the window breaks rather than scroll the page sideways.
	*/
	.status {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: var(--mdt-space-1) var(--mdt-space-3);
		margin: 0;
		font-size: var(--mdt-text-base);
		font-weight: 400;
		line-height: var(--mdt-leading);
	}

	.name {
		min-inline-size: 3.45em;
		font-size: var(--mdt-text-lg);
		font-weight: 700;
	}

	.badge {
		min-inline-size: 0;
		max-inline-size: 100%;
		padding: 0.1rem 0.55rem;
		border-radius: var(--mdt-radius);
		font-weight: 700;
		text-transform: uppercase;
		overflow-wrap: anywhere;
	}

	.badge.met,
	.badge.on-pace {
		background: var(--mdt-ok);
		color: var(--mdt-on-ok);
	}

	.badge.fly-more {
		background: var(--mdt-signal);
		color: var(--mdt-on-signal);
	}

	.badge.impossible {
		background: var(--mdt-impossible);
		color: var(--mdt-on-impossible);
		font-weight: 600;
	}

	/* The chance, as heavy as the name, and only on a computer (card #173). */
	.chance {
		font-size: var(--mdt-text-lg);
		font-weight: 700;
	}

	.chance .figure {
		font-variant-numeric: tabular-nums;
	}

	@media (width < 64rem) {
		.chance {
			display: none;
		}
	}

	.line {
		margin-block: var(--mdt-space-1) 0;
		overflow-wrap: anywhere;
	}

	/* Under forced colours the fills go, so an outline keeps each badge a shape of its own. */
	@media (forced-colors: active) {
		.badge {
			outline: 1px solid CanvasText;
		}
	}
</style>
