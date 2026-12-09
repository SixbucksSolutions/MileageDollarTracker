<script lang="ts">
	// The submit button of every delete form: the list's dialog, the confirmation page and the edit
	// page. One component keeps the three identical, because a Svelte style block is scoped to its
	// own component and so cannot be shared by copying a class name.
	//
	// RFC 2119 keywords; the capitals are load-bearing.
	//
	// The colours MUST keep a contrast ratio of at least 7:1 between the text and the background in
	// every state (WCAG 2.x level AAA), and the focus ring MUST keep at least 3:1 against the white
	// page and against the button. `delete-button.spec.ts` computes the ratios from this file's CSS.
	import type { Snippet } from 'svelte';

	let { children }: { children: Snippet } = $props();
</script>

<button type="submit" class="delete">{@render children()}</button>

<style>
	.delete {
		background: #8b0000;
		color: #ffffff;
		font-weight: bold;
		border: 2px solid #8b0000;
		border-radius: 0.25rem;
		padding: 0.4rem 0.9rem;
		cursor: pointer;
	}

	.delete:hover {
		background: #6b0000;
		border-color: #6b0000;
	}

	.delete:focus-visible {
		/* The offset leaves a gap of page colour between the button and the ring. */
		outline: 3px solid #3b8ff0;
		outline-offset: 2px;
	}
</style>
