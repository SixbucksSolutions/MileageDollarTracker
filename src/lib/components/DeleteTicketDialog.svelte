<script lang="ts">
	// The modal that confirms deleting the ticket the ticket page shows, opened from the page's Delete
	// button with `open` (card #184, epic v1.07).
	//
	// RFC 2119 keywords; the capitals are load-bearing.
	//
	// It is a native `<dialog>` opened with `showModal()`, so the browser traps focus and Escape
	// cancels it. Its `::backdrop`, which global.css draws, dims the page behind it. Cancel has
	// focus first and closes the dialog with nothing deleted. It is the only way to delete a ticket.
	//
	// Its Delete button sends `DELETE` to the ticket through the API, which takes the ticket's flights
	// off it. While that request is in flight the Delete and Cancel buttons are disabled, a second click
	// sends no second request and Escape is cancelled. A browser does not always let a page cancel a
	// second Escape, so the dialog MUST be shown again if it is closed before the request has ended, and
	// `open` MUST do nothing until then. A 204 goes on to the flight list, which is read again, and
	// closes the dialog. Any other answer shows a message in the dialog, puts focus back on Delete and
	// leaves the dialog open.
	import { tick } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import DeleteButton from '#lib/components/DeleteButton.svelte';
	import { CURRENCY } from '#lib/deployment.ts';
	import { formatCount, formatPrice } from '#lib/flight-display.ts';
	import { holdIfLeaving } from '#lib/new-version.ts';
	import {
		createTicketDeleteSubmitter,
		deleteTicket,
		handleTicketDelete
	} from '#lib/ticket-client.ts';

	interface Props {
		/** The ticket's id, its airfare in cents and how many flights it holds. */
		ticket: { id: string; airfareCents: number; flights: number };
	}

	let { ticket }: Props = $props();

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

	const submitter = createTicketDeleteSubmitter({
		remove: () => deleteTicket(fetch, ticket.id),
		// The flight list is read again first, so that it shows the flights without the ticket, and a list
		// that does not open leaves the dialog open with its message.
		onDeleted: async () => {
			await goto(resolve('/flights'), { invalidateAll: true });
			// After a deploy the layout starts a full load and cancels this navigation, so the guard
			// MUST stay busy until the new page arrives. See src/lib/new-version.ts.
			await holdIfLeaving();
			deleted = true;
			dialog?.close();
		},
		onBusyChange: (value) => (busy = value)
	});

	async function remove() {
		const outcome = await handleTicketDelete({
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
	 * Shows the dialog, or changes nothing when the dialog is not ready, the browser has no `showModal`
	 * or a delete is in flight. `from` is the element that gets focus back when the dialog closes.
	 */
	export function open(from: HTMLElement | null): void {
		if (dialog === undefined || typeof dialog.showModal !== 'function' || busy) return;
		deleted = false;
		message = '';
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
		if (opener?.isConnected) opener.focus();
		opener = null;
	}
</script>

<!-- Focus starts on Cancel, so the description MUST carry the warning and the ticket's details. -->
<dialog
	bind:this={dialog}
	aria-labelledby={titleId}
	aria-describedby="{warningId} {detailsId}"
	onclose={closed}
	oncancel={(event) => {
		if (busy) event.preventDefault();
	}}
>
	<h2 id={titleId}>Delete this ticket?</h2>
	<p id={warningId}>
		This cannot be undone. Its flights are taken off it, so each has no price and shows an estimate
		until it has a price or another ticket.
	</p>
	<dl id={detailsId}>
		<dt>Base airfare</dt>
		<dd>{formatPrice(ticket.airfareCents, CURRENCY)}</dd>
		<dt>Flights</dt>
		<dd>{formatCount(ticket.flights)}</dd>
	</dl>

	{#if message}
		<p class="error" role="alert">{message}</p>
	{/if}

	<p class="buttons">
		<button type="button" bind:this={cancelButton} disabled={busy} onclick={() => dialog?.close()}>
			Cancel
		</button>
		<DeleteButton onclick={remove} disabled={busy}>{busy ? 'Deleting…' : 'Delete'}</DeleteButton>
	</p>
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

	dl {
		display: grid;
		grid-template-columns: max-content 1fr;
		gap: var(--mdt-space-1) var(--mdt-space-4);
	}

	dt {
		font-weight: 600;
	}

	dd {
		margin: 0;
	}

	.buttons {
		display: flex;
		gap: var(--mdt-space-3);
	}

	.error {
		color: var(--mdt-error);
	}
</style>
