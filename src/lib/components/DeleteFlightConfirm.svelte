<script lang="ts">
	// What both confirmations of a delete show: the flight's details and the form that deletes it.
	// The confirmation page and the list's dialog each pass their own Cancel.
	//
	// The form posts to the edit route's `delete` action, which needs `confirm=yes`. Seeing this
	// form is the confirmation, so the field is hidden. The action works without JavaScript.
	import type { Snippet } from 'svelte';
	import { resolve } from '$app/paths';
	import DeleteButton from '#lib/components/DeleteButton.svelte';
	import { formatFlightNumber } from '#lib/flight-display.ts';
	import type { Flight } from '#lib/server/flights.ts';

	// `detailsId` is the id of the details list, for a dialog's `aria-describedby`.
	let { flight, cancel, detailsId }: { flight: Flight; cancel: Snippet; detailsId?: string } =
		$props();

	const action = $derived(`${resolve('/flights/[id]', { id: String(flight.id) })}?/delete`);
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

<form method="POST" {action}>
	<input type="hidden" name="confirm" value="yes" />
	<p class="buttons">
		{@render cancel()}
		<DeleteButton>Delete</DeleteButton>
	</p>
</form>

<style>
	dl {
		display: grid;
		grid-template-columns: max-content 1fr;
		gap: 0.25rem 1rem;
	}

	dt {
		font-weight: bold;
	}

	dd {
		margin: 0;
	}

	.buttons {
		display: flex;
		gap: 0.75rem;
	}
</style>
