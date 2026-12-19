<script lang="ts">
	// What a page for a computer shows on a phone (E1.08-T01-S02, card #190), as the layout of each of
	// `/flights`, `/activity`, `/tickets` and `/export` draws it around the page.
	//
	// RFC 2119 keywords; the capitals are load-bearing.
	//
	// - Under 1024 CSS pixels, 64rem, the width at which `/years` shows its computer-only parts, the
	//   page MUST show only its `h1`, then the line "This page is for a computer.", then a link "Go to
	//   Pace" (Terry, 2026-12-18). Everything else of the page MUST be `display: none`, which takes it
	//   out of the sight, the focus order and the screen reader's reading at once. A page's own
	//   styles MUST NOT beat that, so the rule is `!important`.
	// - From 1024 pixels the page MUST be as it was, with no line. The wrapper is `display: contents`
	//   there and under it, so that it adds no box of its own, and the notice is `display: none`.
	// - The page's own `h1` is the heading shown, so a page MUST keep its `h1` as a direct child of its
	//   own markup, and this component MUST NOT draw a second one.
	// - A page that failed to load, the error page, MUST show its message, which a phone's reader needs
	//   more than a page's notice, so under an error nothing is wrapped.
	// - A colour MUST come from a --mdt-* variable, and this component adds none: the line is a plain
	//   paragraph at the body's size and the link is the app's own link.
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import type { Snippet } from 'svelte';

	let { children }: { children: Snippet } = $props();
</script>

{#if page.error}
	{@render children()}
{:else}
	<div class="computer-page">
		{@render children()}
		<div class="computer-notice">
			<p>This page is for a computer.</p>
			<p><a href={resolve('/pace')}>Go to Pace</a></p>
		</div>
	</div>
{/if}

<style>
	.computer-page {
		display: contents;
	}

	.computer-page > :global(.computer-notice) {
		display: none;
	}

	@media (width < 64rem) {
		.computer-page > :global(:not(h1, .computer-notice)) {
			display: none !important;
		}

		.computer-page > :global(.computer-notice) {
			display: block;
		}
	}
</style>
