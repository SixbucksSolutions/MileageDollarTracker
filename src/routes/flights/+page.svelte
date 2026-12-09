<script lang="ts">
	import { resolve } from '$app/paths';
	import { APP_NAME } from '#lib/app-name.ts';
	import {
		cabinLabel,
		formatCount,
		formatFlightNumber,
		formatFlownMiles,
		formatPrice
	} from '#lib/flight-display.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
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
							aria-label={flight.flightNumber === null
								? `Edit the flight on ${flight.departureDate} from ${flight.origin} to ${flight.destination}`
								: `Edit flight ${flight.flightNumber} on ${flight.departureDate} from ${flight.origin} to ${flight.destination}`}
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
					</td>
				</tr>
			{/each}
		</tbody>
	</table>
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
