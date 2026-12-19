<!--
	Every page under this folder is for a computer, and shows a phone only its heading and a line that
	says so (E1.08-T01-S02, card #190). A page added here later gets that too. See
	src/lib/components/ComputerPage.svelte.
-->
<script lang="ts">
	import ComputerPage from '#lib/components/ComputerPage.svelte';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
</script>

<ComputerPage>{@render children()}</ComputerPage>
