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
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
</svelte:head>

<NewVersionNotice show={updated.current} />

<!-- Placed here for now; E1.02-T02-S05 moves it into the header. -->
<ThemeToggle />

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
	<a href={resolve('/years')} aria-current={page.url.pathname === '/years' ? 'page' : undefined}>
		Years
	</a>
	<a href={resolve('/export')} aria-current={page.url.pathname === '/export' ? 'page' : undefined}>
		Export
	</a>
</nav>

<main>
	{@render children()}
</main>

<footer class="schema">
	{#if data.schema.ok}
		<p>Schema version: {data.schema.version}</p>
	{:else}
		<p>Schema version unavailable: {data.schema.message}</p>
	{/if}
	{#if data.backup.status === 'found'}
		{#if data.backup.state === 'stale'}
			<p>
				Latest backup: {data.backup.date} (UTC). Backups have stopped: the latest is more than 2 days
				old.
			</p>
		{:else if data.backup.state === 'future'}
			<p>
				Latest backup: {data.backup.date} (UTC). Its time is in the future, so the restore drill would
				refuse it.
			</p>
		{:else}
			<p>Latest backup: {data.backup.date} (UTC)</p>
		{/if}
	{:else}
		<p>Latest backup: {data.backup.status}</p>
	{/if}
</footer>

<style>
	.schema {
		margin-top: 2rem;
		font-size: 0.8rem;
	}

	.schema p {
		margin: 0;
	}
</style>
