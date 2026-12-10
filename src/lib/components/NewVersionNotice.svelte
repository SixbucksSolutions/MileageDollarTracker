<script lang="ts">
	// The notice that a newer version of the app is out, which the layout renders with `show` set to
	// SvelteKit's `updated` state. It is its own component so that `new-version-notice.spec.ts` can
	// render it without replacing `$app/state`. See src/lib/new-version.ts.
	//
	// RFC 2119 keywords; the capitals are load-bearing. The notice MUST NOT reload the page by
	// itself, because the page may hold what Terry chose, such as an import preview. Its button's
	// `onclick` MUST be the only place that calls `location.reload`, and the notice MUST say so
	// before it offers the reload.
	let { show }: { show: boolean } = $props();
</script>

{#if show}
	<p class="update" role="status">
		A newer version of this app is available. Following a link loads it. Reload to use it now, which
		discards anything on this page that is not saved.
		<button type="button" onclick={() => location.reload()}>Reload</button>
	</p>
{/if}

<style>
	.update {
		margin: 0;
		padding: 0.75rem 1rem;
	}
</style>
