<script lang="ts">
	// The Delete button of the list's delete dialog, which `DeleteFlightConfirm` renders. It is its
	// own component so that `delete-button.spec.ts` can read its CSS. It is a plain button, not a form
	// submit: the dialog sends the delete through the API when it is clicked.
	//
	// RFC 2119 keywords; the capitals are load-bearing.
	//
	// Every colour MUST come from a `--mdt-*` variable of global.css. The text MUST keep a contrast
	// ratio of at least 7:1 against the background in every state and in both schemes (WCAG 2.x level
	// AAA). The button is marked as destructive by more than its colour: its label says Delete, and a
	// 2px border in the error colour sets it apart from Cancel in both schemes. The focus ring is
	// global.css's, which keeps at least 3:1 against the dialog and the button's gap. Its Deleting…
	// state is the dashed muted outline that global.css gives every disabled button.
	// `delete-button.spec.ts` computes the ratios from this file's CSS and global.css.
	import type { Snippet } from 'svelte';

	let {
		children,
		onclick,
		disabled = false
	}: { children: Snippet; onclick?: () => void; disabled?: boolean } = $props();
</script>

<button type="button" class="delete" {onclick} {disabled}>{@render children()}</button>

<style>
	.delete {
		border-color: var(--mdt-error);
		background: var(--mdt-danger);
		color: var(--mdt-on-danger);
		font-weight: 700;
	}

	/* Under the pointer the colours swap, so that the button stays AAA. The light scheme has one red,
	   --mdt-danger, so a different red fill under the pointer needs a variable global.css lacks. */
	.delete:hover:not(:disabled) {
		background: var(--mdt-on-danger);
		color: var(--mdt-danger);
	}

	.delete:disabled {
		border-style: dashed;
		border-color: var(--mdt-muted);
		background: transparent;
		color: var(--mdt-muted);
		cursor: not-allowed;
	}
</style>
