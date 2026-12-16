<!--
	The button that switches between the dark and light schemes (cards #113 and #127).

	RFC 2119 keywords; the capitals are load-bearing.

	- It MUST show an icon in place of words: a sun while the page is dark, because a click gives
	  light, and a crescent moon while it is light. Each MUST be an inline SVG drawn in the header's
	  text colour, `--mdt-on-navy`, never an emoji, a font's character or an image file, whose look
	  differs between devices. The SVG is `aria-hidden`.
	- Its accessible name MUST say which scheme it switches to, `Switch to light` or `Switch to dark`,
	  by `aria-label`, with the same words as a `title`, so that a pointer shows them. Because the name
	  changes with the scheme, it MUST NOT also carry `aria-pressed`, whose state would contradict it.
	- It MUST be at least 44 by 44 CSS pixels, with a visible border, and its icon and border MUST be
	  at least 3:1 against the header in both schemes. The header's on-navy focus ring draws around it.
	- A click MUST keep the choice in `mdt-theme` at once, and change `data-theme` with a cross-fade
	  of the whole page, or at once where there is none (src/lib/scheme.ts, card #127). It never
	  reloads the page. A storage that throws still switches the page for this visit.
	- A click or key press while its cross-fade is active MUST change the scheme at once and skip the
	  cross-fade. So MUST a press that starts during the cross-fade and is released after it, once.
	  WebKit hit-tests the html element during the cross-fade, so such a click or press reaches the
	  button only through `routeClicksDuring` in src/lib/scheme.ts. Desktop Chromium loses a held press
	  without it too.
	- Its icon MUST have `pointer-events: none`, so that a press is on the button and survives the
	  redraw that replaces the icon, in WebKit and in Chromium (src/lib/scheme.ts, card #140).
	- Its colours MUST come from the global stylesheet's `--mdt-*` variables.
-->
<script lang="ts">
	import { flushSync } from 'svelte';
	import {
		currentScheme,
		otherScheme,
		REDUCED_MOTION,
		routeClicksDuring,
		schemeCrossFade,
		switchScheme,
		type Scheme,
		type SchemeTransition
	} from '#lib/scheme.ts';

	// Pages are drawn only in the browser, where the inline script in src/app.html has already set
	// the scheme. The server render of the component tests has no document, and reads dark.
	const initial: Scheme =
		typeof document === 'undefined' ? 'dark' : currentScheme(document.documentElement);

	/** The scheme the page is drawn in, which the icon and the name follow. */
	let scheme: Scheme = $state(initial);
	/** The scheme of the latest click, which can be ahead of `scheme` until a cross-fade redraws. */
	let chosen: Scheme = initial;
	const label = $derived(`Switch to ${otherScheme(scheme)}`);
	let button: HTMLButtonElement;
	/** The cross-fade this button started, while it is active. */
	let active: SchemeTransition | undefined;
	/** Ends the click routing of the latest cross-fade, but for a press that is still held. */
	let stopRouting: (() => void) | undefined;

	function toggle() {
		chosen = otherScheme(chosen);
		// A press during the cross-fade changes the scheme at once, and then ends the cross-fade.
		const running = active;
		active = undefined;
		const transition = switchScheme(
			document.documentElement,
			() => localStorage,
			() => chosen,
			(drawn) => {
				// Drawn at once, so that the cross-fade's new picture shows the new icon.
				scheme = drawn;
				flushSync();
			},
			running === undefined
				? schemeCrossFade(document, matchMedia(REDUCED_MOTION).matches)
				: undefined
		);
		running?.skipTransition();
		// The skipped cross-fade may end only in a later task, so its routing ends here, if it did not
		// end by acting on this press.
		stopRouting?.();
		stopRouting = undefined;
		if (transition === undefined) return;
		active = transition;
		const ended = () => {
			if (active === transition) active = undefined;
		};
		transition.finished.then(ended, ended);
		stopRouting = routeClicksDuring(
			transition,
			window,
			() => button.getBoundingClientRect(),
			toggle
		);
	}
</script>

<button
	bind:this={button}
	type="button"
	class="theme-toggle"
	aria-label={label}
	title={label}
	onclick={toggle}
>
	{#if scheme === 'dark'}
		<svg class="icon sun" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
			<circle class="disc" cx="12" cy="12" r="4.25" />
			<path
				class="rays"
				d="M12 2.25V5M12 19v2.75M2.25 12H5M19 12h2.75M5.11 5.11l1.94 1.94M16.95 16.95l1.94 1.94M5.11 18.89l1.94-1.94M16.95 7.05l1.94-1.94"
			/>
		</svg>
	{:else}
		<svg class="icon moon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
			<path class="disc" d="M20.48 13.07A9 9 0 1 1 10.93 3.52A7 7 0 0 0 20.48 13.07Z" />
		</svg>
	{/if}
</button>

<style>
	/*
		The button sits on the navy header and draws its own navy fill, so that the global button's
		hover background, which is light in the light scheme, never shows under the white icon.
	*/
	.theme-toggle {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 2.75rem;
		height: 2.75rem;
		padding: 0;
		color: var(--mdt-on-navy);
		background: var(--mdt-navy);
		border: 2px solid var(--mdt-on-navy);
		border-radius: var(--mdt-radius);
		cursor: pointer;
	}

	.icon {
		width: 1.5rem;
		height: 1.5rem;
		pointer-events: none;
	}

	.disc {
		fill: var(--mdt-on-navy);
	}

	.rays {
		fill: none;
		stroke: var(--mdt-on-navy);
		stroke-width: 2;
		stroke-linecap: round;
	}
</style>
