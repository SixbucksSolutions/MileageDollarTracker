<script lang="ts">
	// The modal that confirms deleting one flight, opened from the flight list with `open`.
	//
	// RFC 2119 keywords; the capitals are load-bearing.
	//
	// It is a native `<dialog>` opened with `showModal()`, so the browser traps focus and Escape
	// cancels it. Its `::backdrop` blurs and dims the page behind it. Cancel has focus first and
	// closes the dialog with nothing deleted. The list's Delete link goes to a confirmation page
	// when JavaScript is off, so the dialog is an addition and nothing depends on it.
	import { flushSync } from 'svelte';
	import DeleteFlightConfirm from '#lib/components/DeleteFlightConfirm.svelte';
	import type { Flight } from '#lib/server/flights.ts';

	// `flight` is what the dialog shows. `open` sets it, and a test MAY pass it to render a dialog
	// that names a given flight.
	let { flight = $bindable(null) }: { flight?: Flight | null } = $props();

	let dialog: HTMLDialogElement | undefined = $state();
	let cancelButton: HTMLButtonElement | undefined = $state();
	let opener: HTMLElement | null = null;

	/**
	 * Shows the dialog for `next` and returns true, or returns false and changes nothing when the
	 * browser has no `showModal`, so that the caller follows the link instead. `from` is the element
	 * that gets focus back when the dialog closes.
	 */
	export function open(next: Flight, from: HTMLElement | null): boolean {
		if (dialog === undefined || typeof dialog.showModal !== 'function') return false;
		flight = next;
		// The dialog's contents MUST exist before it is shown, so that Cancel can take focus.
		flushSync();
		opener = from;
		dialog.showModal();
		cancelButton?.focus();
		return true;
	}

	function closed() {
		opener?.focus();
		opener = null;
	}
</script>

<dialog bind:this={dialog} aria-labelledby="delete-flight-title" onclose={closed}>
	{#if flight}
		<h2 id="delete-flight-title">Delete this flight?</h2>
		<p>This cannot be undone.</p>
		<DeleteFlightConfirm {flight}>
			{#snippet cancel()}
				<button type="button" autofocus bind:this={cancelButton} onclick={() => dialog?.close()}>
					Cancel
				</button>
			{/snippet}
		</DeleteFlightConfirm>
	{/if}
</dialog>

<style>
	dialog {
		border: 1px solid #888;
		border-radius: 0.5rem;
		padding: 1rem 1.5rem;
		max-width: min(30rem, calc(100vw - 2rem));
	}

	dialog::backdrop {
		background: rgb(0 0 0 / 0.4);
		-webkit-backdrop-filter: blur(4px);
		backdrop-filter: blur(4px);
	}

	h2 {
		margin-block-start: 0;
	}
</style>
