<script lang="ts">
	import { tick } from 'svelte';
	import { resolve } from '$app/paths';
	import { APP_NAME } from '#lib/app-name.ts';
	import DeleteFlightDialog from '#lib/components/DeleteFlightDialog.svelte';
	import {
		cabinLabel,
		describeFlight,
		formatCount,
		formatFareClass,
		formatFlightNumber,
		formatFlownMiles,
		formatPrice
	} from '#lib/flight-display.ts';
	import type { ReadFlight } from '#lib/flight-reads.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	// The dialog's `open`, typed here because ESLint cannot see the types a `.svelte` file exports.
	let dialog: { open(flight: ReadFlight, from: HTMLElement | null): void } | undefined = $state();

	let heading: HTMLHeadingElement | undefined = $state();
	let announcement = $state('');

	// A click on a Delete button opens the dialog, which is the only way to delete a flight. It does
	// nothing when the dialog is not ready.
	function openDialog(
		event: MouseEvent & { currentTarget: HTMLButtonElement },
		flight: ReadFlight
	) {
		announcement = '';
		dialog?.open(flight, event.currentTarget);
	}

	// A delete removes the row whose button had focus, so focus goes to the heading, which stays, and
	// a polite live region says what happened.
	async function deleted() {
		announcement = 'Flight deleted.';
		await tick();
		heading?.focus();
	}
</script>

<svelte:head>
	<title>Flights – {APP_NAME}</title>
</svelte:head>

<!-- The heading takes focus after a delete, which removes the button that had it. -->
<h1 tabindex="-1" bind:this={heading}>Flights</h1>

<p class="visually-hidden" role="status">{announcement}</p>

<div class="actions-bar">
	<a class="button primary" href={resolve('/flights/new')}>Add a flight</a>
	<a class="button" href={resolve('/flights/import')}>Import flights from United’s activity CSV</a>
</div>

{#if data.flights.length === 0}
	<p>No flights yet. <a href={resolve('/flights/new')}>Add the first one</a>.</p>
{:else}
	<!-- A scrolling region takes focus, so that a keyboard can scroll it. -->
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<div class="scroller" role="region" aria-labelledby="flights-caption" tabindex="0">
		<table>
			<caption id="flights-caption">Every flight, newest departure first</caption>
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
						<td>{formatFareClass(flight.fareClass)}</td>
						<td>{formatPrice(flight.priceCents, flight.currency)}</td>
						<td>{formatCount(flight.pqp)}</td>
						<td>{flight.pqf ? 'Yes' : 'No'}</td>
						<td>{formatFlownMiles(flight.flownMiles)}</td>
						<td>
							<a
								class="action"
								href={resolve('/flights/[id]', { id: flight.id })}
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
							<button
								type="button"
								class="action"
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
							</button>
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>

	<DeleteFlightDialog bind:this={dialog} ondeleted={deleted} />
{/if}

<style>
	h1:focus {
		outline: none;
	}

	/* Hidden from the eye but read by a screen reader, which display: none would stop. */
	.visually-hidden {
		position: absolute;
		width: 1px;
		height: 1px;
		margin: -1px;
		padding: 0;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
		border: 0;
	}

	/* The page's actions, as buttons: the first is primary (global.css draws both). */
	.actions-bar {
		display: flex;
		flex-wrap: wrap;
		gap: var(--mdt-space-2);
		margin-block-end: var(--mdt-space-4);
	}

	/* A 32px target for the Edit link and the Delete button, drawn in the text colour. */
	.action {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 32px;
		height: 32px;
		color: var(--mdt-ink);
		border-radius: var(--mdt-radius);
	}

	.action + .action {
		margin-inline-start: var(--mdt-space-1);
	}

	/* A button starts with a border, a background, padding and its own font. Reset them, so that it
	   looks like the Edit link beside it. */
	button.action {
		margin: 0;
		padding: 0;
		border: 0;
		background: none;
		font: inherit;
		cursor: pointer;
	}

	.action:hover {
		background: var(--mdt-hover);
	}

	.action:focus-visible {
		outline: 3px solid var(--mdt-focus);
		outline-offset: 1px;
	}

	/* The table scrolls sideways inside this box, so that the page never does. The box takes focus,
	   so that a keyboard can scroll it. */
	.scroller {
		max-width: 100%;
		overflow-x: auto;
	}

	.scroller:focus-visible {
		outline: 3px solid var(--mdt-focus);
		outline-offset: 2px;
	}

	/* The table fills the content width. */
	table {
		width: 100%;
		font-size: var(--mdt-text-sm);
	}

	/* The caption is small, in capitals. */
	caption {
		font-size: var(--mdt-text-xs);
		letter-spacing: 0.06em;
		text-transform: uppercase;
	}

	/* No heading or cell wraps. */
	th,
	td {
		white-space: nowrap;
		padding: var(--mdt-space-1) var(--mdt-space-3);
		text-align: start;
	}

	thead th {
		font-size: var(--mdt-text-xs);
		letter-spacing: 0.04em;
		text-transform: uppercase;
	}

	/* A row's date is its header cell, drawn as plain text. */
	tbody th {
		font-weight: 400;
	}

	/* The numbers are right-aligned, in the header and in every row: Flight, Price, PQP and Flown
	   miles. */
	:is(th, td):nth-child(4),
	:is(th, td):nth-child(7),
	:is(th, td):nth-child(8),
	:is(th, td):nth-child(10) {
		text-align: end;
	}

	/* RFC 2119 keywords; the capitals are load-bearing. The numbers a reader compares down the
	   column, Price, PQP and Flown miles, MUST be in tabular figures, so that their digits line up.
	   A flight number is a label, so its column MUST NOT be, and the table MUST NOT be either,
	   because Inter's tabular hyphen would widen each date (card #122). */
	:is(th, td):nth-child(7),
	:is(th, td):nth-child(8),
	:is(th, td):nth-child(10) {
		font-variant-numeric: tabular-nums;
	}
</style>
