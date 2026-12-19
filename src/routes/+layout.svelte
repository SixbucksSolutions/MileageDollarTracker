<script lang="ts">
	import { resolve } from '$app/paths';
	import { onMount } from 'svelte';
	import { beforeNavigate } from '$app/navigation';
	import { page, updated } from '$app/state';
	import NewVersionNotice from '#lib/components/NewVersionNotice.svelte';
	import ThemeToggle from '#lib/components/ThemeToggle.svelte';
	import favicon from '#lib/assets/favicon.svg';
	import '#lib/styles/global.css';
	import { onBeforeNavigate } from '#lib/new-version.ts';
	import { revealWhenStable } from '#lib/scheme.ts';
	import type { LayoutProps } from './$types';

	let { children, data }: LayoutProps = $props();

	// SvelteKit goes to a full page load by itself only when a page fails to load, so once a newer
	// version is out, every link followed loads it in full. See src/lib/new-version.ts.
	beforeNavigate(
		onBeforeNavigate(
			() => updated.current,
			(href) => {
				location.href = href;
			}
		)
	);

	// The page is shown once it is stable (card #113, src/lib/scheme.ts). SvelteKit draws this layout
	// only after its load and the first page's load have ended, and `onMount` runs after the layout
	// and its page, or the error page, have drawn, so the footer is on the page by then. The root
	// layout is drawn once, so a later navigation never hides the page again.
	onMount(() => {
		void revealWhenStable(document.documentElement, document.fonts);
	});

	// The years page has two addresses, `/years` and `/years/<yyyy>` (card #160). Its link is the
	// current page at both. It replaces the history entry there, as a choice of year does, because
	// `/years` goes on to the current year's address, and a new entry for the address the page is
	// already at would make the back button do nothing.
	let onYears = $derived(/^\/years(\/[^/]+)?$/.test(page.url.pathname));
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
</svelte:head>

<!--
	The header bar (E1.02-T02-S05): navy, with the signal-yellow rule as its own bottom border, so that
	no pseudo-element decorates the text's ancestor, which the contrast check cannot judge.
-->
<header class="site">
	<div class="bar">
		<div class="brand">
			<svg class="mark" viewBox="0 0 32 32" aria-hidden="true">
				<rect class="mark-fill" width="32" height="32" rx="7" />
				<path
					class="mark-tick"
					d="M8 17.5l5 5 11-12"
					fill="none"
					stroke-width="3.5"
					stroke-linecap="round"
					stroke-linejoin="round"
				/>
			</svg>
			<span>Mileage Dollar Tracker</span>
		</div>
		<div class="tools">
			<ThemeToggle />
		</div>
	</div>

	<nav aria-label="Main">
		<a href={resolve('/pace')} aria-current={page.url.pathname === '/pace' ? 'page' : undefined}>
			Pace
		</a>
		<a
			href={resolve('/flights')}
			aria-current={page.url.pathname === '/flights' ? 'page' : undefined}
		>
			Flights
		</a>
		<a
			href={resolve('/activity')}
			aria-current={page.url.pathname === '/activity' ? 'page' : undefined}
		>
			Activity
		</a>
		<a
			href={resolve('/years/[[year]]', {})}
			aria-current={onYears ? 'page' : undefined}
			data-sveltekit-replacestate={onYears ? '' : undefined}
		>
			Years
		</a>
		<a
			href={resolve('/export')}
			aria-current={page.url.pathname === '/export' ? 'page' : undefined}
		>
			Export
		</a>
	</nav>
</header>

<NewVersionNotice show={updated.current} />

<main>
	{@render children()}
</main>

<footer class="schema">
	{#if data.schema.ok}
		<p>Schema version: {data.schema.version}</p>
	{:else}
		<p class="warn">Schema version unavailable: {data.schema.message}</p>
	{/if}
	{#if data.backup.status === 'found'}
		{#if data.backup.state === 'stale'}
			<p class="warn">
				Latest backup: {data.backup.date}
				{data.backup.time} UTC. Backups have stopped: the latest is more than 2 days old.
			</p>
		{:else if data.backup.state === 'future'}
			<p class="warn">
				Latest backup: {data.backup.date}
				{data.backup.time} UTC. Its time is in the future, so the restore drill would refuse it.
			</p>
		{:else}
			<p>Latest backup: {data.backup.date} {data.backup.time} UTC</p>
		{/if}
	{:else if data.backup.status === 'unknown'}
		<p class="warn">Latest backup: {data.backup.status}</p>
	{:else}
		<p>Latest backup: {data.backup.status}</p>
	{/if}
</footer>

<style>
	/*
		The layout's look (E1.02-T02-S05). RFC 2119 keywords; the capitals are load-bearing.

		- A colour MUST come from a --mdt-* variable.
		- The navigation and its links MUST be styled through :global inside the header's class, and
		  the main element through :global, never by a scoped selector of their own, because a scoped
		  selector gives the element a generated class, and src/routes/layout-render.spec.ts pins
		  their markup exactly.
		- Everything on the navy header MUST use --mdt-on-navy, and its focus ring MUST use
		  --mdt-focus-on-navy, because the default ring is too faint on navy in the light scheme.
	*/

	.site {
		padding: var(--mdt-space-3) 1.25rem 0;
		border-bottom: 4px solid var(--mdt-signal);
		background: var(--mdt-navy);
		color: var(--mdt-on-navy);
	}

	.site :global(:focus-visible) {
		outline-color: var(--mdt-focus-on-navy);
	}

	.bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--mdt-space-2) var(--mdt-space-4);
	}

	.brand {
		display: flex;
		align-items: center;
		gap: var(--mdt-space-3);
		font-size: var(--mdt-text-sm);
		font-weight: 700;
		letter-spacing: 0.02em;
		text-transform: uppercase;
	}

	.mark {
		flex: none;
		width: 26px;
		height: 26px;
	}

	.mark-fill {
		fill: var(--mdt-signal);
	}

	.mark-tick {
		stroke: var(--mdt-on-signal);
	}

	.tools {
		margin-inline-start: auto;
	}

	.site :global(nav) {
		display: flex;
		flex-wrap: wrap;
		gap: 0 var(--mdt-space-2);
		margin: var(--mdt-space-2) calc(-1 * var(--mdt-space-2)) 0;
	}

	/*
		A link's bottom border is 4px and its margin pulls it down over the header's own border, so
		the current page's underline covers the yellow rule. The current page is marked by that
		underline and by the bold weight, not by colour.
	*/
	.site :global(nav a),
	.site :global(nav a:visited) {
		margin-bottom: -4px;
		padding: var(--mdt-space-3) var(--mdt-space-2);
		border-bottom: 4px solid transparent;
		color: var(--mdt-on-navy);
		font-weight: 600;
		text-decoration: none;
	}

	/*
		A focused link keeps its box above the yellow rule, with the same height, so that the ring
		falls on navy on all four sides and stays 3:1 against it, where the yellow rule would be
		1.6:1 against a white ring. The ring is drawn inside the box, and the link's padding keeps it
		off the text.
	*/
	.site :global(nav a:focus-visible) {
		margin-bottom: 0;
		padding-bottom: calc(var(--mdt-space-3) - 4px);
		outline-offset: -3px;
	}

	.site :global(nav a:hover) {
		text-decoration: underline;
		text-decoration-thickness: 2px;
	}

	.site :global(nav a[aria-current='page']) {
		border-bottom-color: var(--mdt-on-navy);
		font-weight: 700;
	}

	/*
		A phone is a funnel to a computer (E1.08-T01-S01, Terry, 2026-12-18: "Phone is a funnel to PC"):
		under 1024 pixels, 64rem, as on /years, the navigation links only Pace and Years, so that no link
		on a phone leads to a computer page. `display: none` takes the others out of the page's look, its
		focus order and what a screen reader is given. Every link that is not Pace or Years is hidden, so
		a link added later stays off a phone until someone decides that it belongs there. From 64rem all
		the links show.
	*/
	@media (width < 64rem) {
		.site :global(nav a:not([href='/pace'], [href^='/years'])) {
			display: none;
		}
	}

	:global(main) {
		max-width: 70rem;
		padding: var(--mdt-space-5) 1.25rem;
	}

	/* The footer's rule is inset to the page's text, as in the mockup. */
	.schema {
		max-width: 67.5rem;
		margin: var(--mdt-space-6) 1.25rem var(--mdt-space-5);
		padding-top: var(--mdt-space-3);
		border-top: 1px solid var(--mdt-rule);
		font-size: var(--mdt-text-sm);
	}

	.schema p {
		margin: 0;
	}

	/*
		A stale, future or unavailable value stands out by its colour, its weight and a bar at its
		left, so that it is not marked by colour alone.
	*/
	.schema .warn {
		margin-block: var(--mdt-space-1);
		padding-inline-start: var(--mdt-space-3);
		border-inline-start: 4px solid var(--mdt-error);
		color: var(--mdt-error);
		font-weight: 700;
	}
</style>
