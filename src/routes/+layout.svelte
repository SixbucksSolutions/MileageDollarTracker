<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import favicon from '#lib/assets/favicon.svg';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
</svelte:head>

<noscript>
	<p class="notice" role="alert">This app needs JavaScript. Turn it on and reload the page.</p>
</noscript>

<nav aria-label="Main">
	<a href={resolve('/')} aria-current={page.url.pathname === '/' ? 'page' : undefined}>Home</a>
</nav>

<main>
	{@render children()}
</main>

<style>
	.notice {
		margin: 0;
		padding: 0.75rem 1rem;
		border: 2px solid #8b0000;
		background: #fff0f0;
		color: #5c0000;
		font-weight: bold;
	}
</style>
