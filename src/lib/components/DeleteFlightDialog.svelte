<script lang="ts">
	// The modal that confirms deleting one flight, opened from the flight list with `open`.
	//
	// RFC 2119 keywords; the capitals are load-bearing.
	//
	// It is a native `<dialog>` opened with `showModal()`, so the browser traps focus and Escape
	// cancels it. Its `::backdrop` blurs and dims the page behind it. Cancel has focus first and
	// closes the dialog with nothing deleted. The list's Delete buttons open it, and it is the only
	// way to delete a flight.
	//
	// Its Delete button sends `DELETE` to the flight through the API. While that request is in flight
	// the Delete and Cancel buttons are disabled and Escape does nothing, so the dialog cannot be
	// closed on a request that may still fail, and a second click sends no second request. A 204
	// refreshes the list and closes the dialog. Any other answer shows a message in the dialog and
	// leaves it open.
	import { flushSync } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import DeleteFlightConfirm from '#lib/components/DeleteFlightConfirm.svelte';
	import { createDeleteSubmitter, deleteFlight } from '#lib/flight-client.ts';
	import type { Flight } from '#lib/server/flights.ts';

	// `open` sets the flight the dialog shows. `initial` is for a test that renders a dialog naming a
	// given flight, and `open` overrides it.
	let { flight: initial = null }: { flight?: Flight | null } = $props();

	let opened: Flight | null = $state(null);
	const flight = $derived(opened ?? initial);

	// The ids MUST be unique per instance, so that a page with two dialogs keeps them apart.
	const id = $props.id();
	const titleId = `${id}-title`;
	const warningId = `${id}-warning`;
	const detailsId = `${id}-details`;

	let dialog: HTMLDialogElement | undefined = $state();
	let cancelButton: HTMLButtonElement | undefined = $state();
	let opener: HTMLElement | null = null;

	let busy = $state(false);
	let message = $state('');

	const submitter = createDeleteSubmitter({
		remove: (flightId) => deleteFlight(fetch, flightId),
		// The list is read again first, so that the dialog closes on a list without the flight, and a
		// list that fails to refresh leaves the dialog open with its message.
		onDeleted: async () => {
			await invalidateAll();
			dialog?.close();
		},
		onBusyChange: (value) => (busy = value)
	});

	async function remove() {
		if (!flight) return;
		message = '';
		const outcome = await submitter.submit(flight.id);
		if (outcome.status === 'message') message = outcome.message;
	}

	/**
	 * Shows the dialog for `next`, or changes nothing when the dialog is not ready or the browser has
	 * no `showModal`. `from` is the element that gets focus back when the dialog closes.
	 */
	export function open(next: Flight, from: HTMLElement | null): void {
		if (dialog === undefined || typeof dialog.showModal !== 'function') return;
		opened = next;
		message = '';
		// The dialog's contents MUST exist before it is shown, so that Cancel can take focus.
		flushSync();
		opener = from;
		dialog.showModal();
		cancelButton?.focus();
	}

	function closed() {
		opener?.focus();
		opener = null;
	}
</script>

<!-- Focus starts on Cancel, so the description MUST carry the warning and the flight's details. -->
<dialog
	bind:this={dialog}
	aria-labelledby={titleId}
	aria-describedby="{warningId} {detailsId}"
	onclose={closed}
	oncancel={(event) => {
		if (busy) event.preventDefault();
	}}
>
	{#if flight}
		<h2 id={titleId}>Delete this flight?</h2>
		<p id={warningId}>This cannot be undone.</p>
		<DeleteFlightConfirm {flight} {detailsId} {busy} {message} ondelete={remove}>
			{#snippet cancel()}
				<button
					type="button"
					autofocus
					bind:this={cancelButton}
					disabled={busy}
					onclick={() => dialog?.close()}
				>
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
