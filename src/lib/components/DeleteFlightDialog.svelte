<script lang="ts">
	// The modal that confirms deleting one flight, opened from the flight list with `open`.
	//
	// RFC 2119 keywords; the capitals are load-bearing.
	//
	// It is a native `<dialog>` opened with `showModal()`, so the browser traps focus and Escape
	// cancels it. Its `::backdrop`, which global.css draws, dims the page behind it. Cancel has
	// focus first and closes the dialog with nothing deleted. The list's Delete buttons open it, and
	// it is the only way to delete a flight.
	//
	// Its Delete button sends `DELETE` to the flight through the API. While that request is in flight
	// the Delete and Cancel buttons are disabled, a second click sends no second request and Escape is
	// cancelled. A browser does not always let a page cancel a second Escape, so the dialog MUST be
	// shown again if it is closed before the request has ended, and `open` MUST do nothing until then.
	// A 204 refreshes the list, closes the dialog and calls `ondeleted`. Any other answer shows a
	// message in the dialog, puts focus back on Delete and leaves the dialog open.
	import { flushSync, tick } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import DeleteFlightConfirm from '#lib/components/DeleteFlightConfirm.svelte';
	import { createDeleteSubmitter, deleteFlight, handleDeleteClick } from '#lib/flight-client.ts';
	import type { FlightSummary as Flight } from '#lib/flight-reads.ts';

	// `open` sets the flight the dialog shows. `initial` is for a test that renders a dialog naming a
	// given flight, and `open` overrides it. `ondeleted` is called after a delete has gone through and
	// the dialog has closed, so that the page can put focus somewhere, because the row that opened the
	// dialog is gone.
	let { flight: initial = null, ondeleted }: { flight?: Flight | null; ondeleted?: () => void } =
		$props();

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
	// True once a delete has gone through, which is the one close that happens during a request.
	let deleted = false;

	const submitter = createDeleteSubmitter({
		remove: (flightId) => deleteFlight(fetch, flightId),
		// The list is read again first, so that the dialog closes on a list without the flight, and a
		// list that fails to refresh leaves the dialog open with its message.
		onDeleted: async () => {
			await invalidateAll();
			deleted = true;
			dialog?.close();
			ondeleted?.();
		},
		onBusyChange: (value) => (busy = value)
	});

	async function remove() {
		const outcome = await handleDeleteClick({
			flightId: flight?.id,
			submitter,
			setMessage: (next) => (message = next)
		});
		if (outcome.status === 'message') {
			// The Delete button was disabled during the request, so focus fell away from it.
			await tick();
			dialog?.querySelector<HTMLElement>('button.delete')?.focus();
		}
	}

	/**
	 * Shows the dialog for `next`, or changes nothing when the dialog is not ready, the browser has
	 * no `showModal` or a delete is in flight. `from` is the element that gets focus back when the
	 * dialog closes.
	 */
	export function open(next: Flight, from: HTMLElement | null): void {
		if (dialog === undefined || typeof dialog.showModal !== 'function' || busy) return;
		deleted = false;
		opened = next;
		message = '';
		// The dialog's contents MUST exist before it is shown, so that Cancel can take focus.
		flushSync();
		opener = from;
		dialog.showModal();
		cancelButton?.focus();
	}

	function closed() {
		if (busy && !deleted) {
			// A close during the request is undone, so that the request's answer is shown.
			if (dialog !== undefined && !dialog.open) dialog.showModal();
			return;
		}
		// The row that opened the dialog is gone after a delete, and `ondeleted` places focus then.
		if (opener?.isConnected) opener.focus();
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
		padding: var(--mdt-space-4) var(--mdt-space-5);
		border: 2px solid var(--mdt-ink);
		max-width: min(30rem, calc(100vw - 2rem));
	}

	/* A rule under the dialog's heading, in the rule colour. Signal yellow is for the header rule, the
	   logo and the Fly more badge only. */
	h2 {
		margin-block-start: 0;
		padding-block-end: var(--mdt-space-2);
		border-block-end: 3px solid var(--mdt-rule);
	}
</style>
