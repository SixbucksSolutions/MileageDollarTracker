<script lang="ts">
	import { resolve } from '$app/paths';
	import { APP_NAME } from '#lib/app-name.ts';
	import DeleteFlightDialog from '#lib/components/DeleteFlightDialog.svelte';
	import {
		cabinLabel,
		describeFlight,
		formatCount,
		formatFlightNumber,
		formatFlownMiles,
		formatPrice
	} from '#lib/flight-display.ts';
	import type { Flight } from '#lib/server/flights.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	// The dialog's `open`, typed here because ESLint cannot see the types a `.svelte` file exports.
	let dialog: { open(flight: Flight, from: HTMLElement | null): boolean } | undefined = $state();

	// With JavaScript, a plain click on a Delete link opens the dialog instead of following the link
	// to the confirmation page. The click is left alone when a modifier key or another button asks
	// for a new tab or window, and when the dialog cannot be opened.
	function openDialog(event: MouseEvent & { currentTarget: HTMLAnchorElement }, flight: Flight) {
		if (event.defaultPrevented || event.button !== 0) return;
		if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
		if (dialog?.open(flight, event.currentTarget)) event.preventDefault();
	}
</script>

<svelte:head>
	<title>Flights – {APP_NAME}</title>
</svelte:head>

<h1>Flights</h1>

<p><a href={resolve('/flights/new')}>Add a flight</a></p>

{#if data.flights.length === 0}
	<p>No flights yet. <a href={resolve('/flights/new')}>Add the first one</a>.</p>
{:else}
	<table>
		<caption>Every flight, newest departure first</caption>
		<thead>
			<tr>
				<th scope="col">Date</th>
				<th scope="col">Route</th>
				<th scope="col">Airline</th>
				<th scope="col">Flight</th>
				<th scope="col">Cabin</th>
				<th scope="col">Fare class</th>
				<th scope="col">Price</th>
				<th scope="col">PQP</th>
				<th scope="col">PQF</th>
				<th scope="col">Flown miles</th>
				<th scope="col">Actions</th>
			</tr>
		</thead>
		<tbody>
			{#each data.flights as flight (flight.id)}
				<tr>
					<th scope="row">{flight.departureDate}</th>
					<td>{flight.origin} to {flight.destination}</td>
					<td>{flight.airline}</td>
					<td>{formatFlightNumber(flight.flightNumber)}</td>
					<td>{cabinLabel(flight.cabin)}</td>
					<td>{flight.fareClass}</td>
					<td>{formatPrice(flight.priceCents, flight.currency)}</td>
					<td>{formatCount(flight.pqp)}</td>
					<td>{flight.pqf ? 'Yes' : 'No'}</td>
					<td>{formatFlownMiles(flight.flownMiles)}</td>
					<td>
						<a
							class="action"
							href={resolve('/flights/[id]', { id: String(flight.id) })}
							title="Edit"
							aria-label={`Edit ${describeFlight(flight)}`}
						>
							<svg
								viewBox="0 0 24 24"
								width="20"
								height="20"
								fill="none"
								stroke="currentColor"
								stroke-width="2"
								stroke-linecap="round"
								stroke-linejoin="round"
								aria-hidden="true"
								focusable="false"
							>
								<path d="M12 20h9" />
								<path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z" />
							</svg>
						</a>
						<a
							class="action"
							href={resolve('/flights/[id]/delete', { id: String(flight.id) })}
							title="Delete"
							aria-label={`Delete ${describeFlight(flight)}`}
							onclick={(event) => openDialog(event, flight)}
						>
							<svg
								viewBox="0 0 24 24"
								width="20"
								height="20"
								fill="none"
								stroke="currentColor"
								stroke-width="2"
								stroke-linecap="round"
								stroke-linejoin="round"
								aria-hidden="true"
								focusable="false"
							>
								<path d="M3 6h18" />
								<path d="M8 6V4h8v2" />
								<path d="M19 6l-1 14H6L5 6" />
								<path d="M10 11v6" />
								<path d="M14 11v6" />
							</svg>
						</a>
					</td>
				</tr>
			{/each}
		</tbody>
	</table>

	<DeleteFlightDialog bind:this={dialog} />
{/if}

<style>
	table {
		border-collapse: collapse;
	}

	caption {
		text-align: start;
		margin-block-end: 0.5rem;
	}

	.action {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 2.5rem;
		min-height: 2.5rem;
		color: inherit;
		border-radius: 0.25rem;
	}

	.action:hover {
		background: #eee;
	}

	.action:focus-visible {
		outline: 3px solid #1a56db;
		outline-offset: 1px;
	}

	th,
	td {
		padding: 0.25rem 0.75rem;
		text-align: start;
		border-block-end: 1px solid #ccc;
	}
</style>
