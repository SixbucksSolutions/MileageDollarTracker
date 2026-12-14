<!--
	The button that switches between the dark and light schemes (card #113).

	RFC 2119 keywords; the capitals are load-bearing.

	- Its label MUST say which scheme it switches to, so its accessible name changes with the scheme.
	  It therefore MUST NOT also carry `aria-pressed`, whose state would contradict a label that
	  changes.
	- A click MUST set the html element's `data-theme` and the stored `mdt-theme` at once, with no
	  reload (src/lib/scheme.ts). A storage that throws still switches the page for this visit.
	- Its colours MUST come from the global stylesheet's `--mdt-*` variables.
-->
<script lang="ts">
	import { applyScheme, currentScheme, otherScheme, type Scheme } from '#lib/scheme.ts';

	// Pages are drawn only in the browser, where the inline script in src/app.html has already set
	// the scheme. The server render of the component tests has no document, and reads dark.
	let scheme: Scheme = $state(
		typeof document === 'undefined' ? 'dark' : currentScheme(document.documentElement)
	);
	const next = $derived(otherScheme(scheme));

	function toggle() {
		scheme = next;
		applyScheme(document.documentElement, () => localStorage, scheme);
	}
</script>

<button type="button" class="theme-toggle" onclick={toggle}>Switch to {next}</button>

<style>
	.theme-toggle {
		font: inherit;
		color: var(--mdt-ink);
		background: var(--mdt-page);
		border: 1px solid var(--mdt-ink);
		padding: 0.25rem 0.75rem;
		cursor: pointer;
	}
</style>
