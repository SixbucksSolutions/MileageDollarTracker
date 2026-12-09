<script lang="ts">
	import { resolve } from '$app/paths';
	import { APP_NAME } from '#lib/app-name.ts';
	import { cabinLabel, formatCount, formatFlownMiles, formatPrice } from '#lib/flight-display.ts';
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
				<th scope="col">Operating carrier</th>
				<th scope="col">Marketing carrier</th>
				<th scope="col">Cabin</th>
				<th scope="col">Fare class</th>
				<th scope="col">Price</th>
				<th scope="col">PQP</th>
				<th scope="col">PQF</th>
				<th scope="col">Flown miles</th>
			</tr>
		</thead>
		<tbody>
			{#each data.flights as flight (flight.id)}
				<tr>
					<th scope="row">
						<!-- The edit page, `/flights/[id]`, comes from story S04, so SvelteKit has no route type for it yet. When it exists, this link can be built with `resolve('/flights/[id]', { id })`. -->
						<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
						<a href="/flights/{flight.id}">{flight.departureDate}</a>
					</th>
					<td>{flight.origin} to {flight.destination}</td>
					<td>{flight.operatingCarrier}</td>
					<td>{flight.marketingCarrier}</td>
					<td>{cabinLabel(flight.cabin)}</td>
					<td>{flight.fareClass}</td>
					<td>{formatPrice(flight.priceCents, flight.currency)}</td>
					<td>{formatCount(flight.pqp)}</td>
					<td>{flight.pqf ? 'Yes' : 'No'}</td>
					<td>{formatFlownMiles(flight.flownMiles)}</td>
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

	th,
	td {
		padding: 0.25rem 0.75rem;
		text-align: start;
		border-block-end: 1px solid #ccc;
	}
</style>
