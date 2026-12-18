<script lang="ts">
	// What the list's delete dialog shows: the flight's details, the message for a failed delete and
	// the buttons. The dialog passes its own Cancel, and sends the delete through the API when
	// `ondelete` is called. Seeing this dialog is the confirmation.
	import type { Snippet } from 'svelte';
	import DeleteButton from '#lib/components/DeleteButton.svelte';
	import { formatFlightNumber } from '#lib/flight-display.ts';
	import type { FlightSummary as Flight } from '#lib/flight-reads.ts';

	interface Props {
		flight: Flight;
		cancel: Snippet;
		ondelete: () => void;
		/** True while the request is in flight, which disables the Delete button. */
		busy?: boolean;
		/** The message for a delete that failed, shown in an alert. */
		message?: string;
		/** The id of the details list, for a dialog's `aria-describedby`. */
		detailsId?: string;
	}

	let { flight, cancel, ondelete, busy = false, message = '', detailsId }: Props = $props();
</script>

<dl id={detailsId}>
	<dt>Date</dt>
	<dd>{flight.departureDate}</dd>
	<dt>Route</dt>
	<dd>{flight.origin} to {flight.destination}</dd>
	<dt>Airline</dt>
	<dd>{flight.airline}</dd>
	<dt>Flight number</dt>
	<dd>{formatFlightNumber(flight.flightNumber)}</dd>
</dl>

{#if message}
	<p class="error" role="alert">{message}</p>
{/if}

<p class="buttons">
	{@render cancel()}
	<DeleteButton onclick={ondelete} disabled={busy}>{busy ? 'Deleting…' : 'Delete'}</DeleteButton>
</p>

<style>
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
