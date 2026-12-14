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
		formatPrice,
		groupByYear,
		splitPrice
	} from '#lib/flight-display.ts';
	import type { ReadFlight } from '#lib/flight-reads.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	// The word between a route's two codes, with its spaces, which Svelte would trim from a literal.
	const TO = ' to ';

	// The dialog's `open`, typed here because ESLint cannot see the types a `.svelte` file exports.
	let dialog: { open(flight: ReadFlight, from: HTMLElement | null): void } | undefined = $state();

	let heading: HTMLHeadingElement | undefined = $state();

	// The flights in a body per calendar year, newest first, as the API orders them.
	let years = $derived(groupByYear(data.flights));

	// Each price is drawn in three parts, so that it lines up on its sign and its decimal point: the
	// mark before the figures, the figures, and the mark after them. A mark's box is drawn only when
	// some price in the list has such a mark, so that every price's figures end at the same place.
	let prices = $derived(
		data.flights.map((flight) => splitPrice(formatPrice(flight.priceCents, flight.currency)))
	);
	let markBefore = $derived(prices.some((price) => price.before !== '') ? 1 : 0);
	let markAfter = $derived(prices.some((price) => price.after !== '') ? 1 : 0);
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
		<table style:--mark-before={markBefore} style:--mark-after={markAfter}>
			<caption id="flights-caption">Every flight, newest departure first</caption>
			<thead>
				<tr>
					<th scope="col" class="mid">Year</th>
					<th scope="col" class="mid">Date</th>
					<th scope="col" class="mid">Route</th>
					<th scope="col" class="mid">Airline</th>
					<th scope="col" class="end">Flight</th>
					<th scope="col" class="mid">Cabin</th>
					<th scope="col" class="mid">Fare class</th>
					<th scope="col" class="num">Price</th>
					<th scope="col" class="num">PQP</th>
					<th scope="col" class="mid">PQF</th>
					<th scope="col" class="num">Miles Flown</th>
					<th scope="col">Actions</th>
				</tr>
			</thead>
			{#each years as group, index (index)}
				<tbody>
					{#each group.flights as flight, row (flight.id)}
						{@const priceText = formatPrice(flight.priceCents, flight.currency)}
						{@const price = splitPrice(priceText)}
						<tr>
							{#if row === 0}
								<th scope="rowgroup" rowspan={group.flights.length} class="mid year">
									{group.year}
								</th>
							{/if}
							<th scope="row" class="mid">{flight.departureDate}</th>
							<!-- One line with no space between the boxes, so that the cell reads "AAA to BBB". -->
							<!-- prettier-ignore -->
							<td class="mid route"><span class="from">{flight.origin}</span><span class="to">{TO}</span><span class="dest">{flight.destination}</span></td>
							<td class="mid">{flight.airline}</td>
							<td class="end">{formatFlightNumber(flight.flightNumber)}</td>
							<td class="mid">{cabinLabel(flight.cabin)}</td>
							<td class="mid">{formatFareClass(flight.fareClass)}</td>
							<!-- One line with no space between the parts. The parts are boxes, which a screen reader would
							     read with a space between them, so they are hidden from it and cannot be selected, and the
							     cell's one hidden span holds the price as formatPrice wrote it, for a reader and a copy. -->
							<!-- prettier-ignore -->
							<td class="num price"><span class="parts" aria-hidden="true"><span class="before">{price.before}</span><span class="figures">{price.figures}</span><span class="after">{price.after}</span></span><span class="visually-hidden">{priceText}</span></td>
							<td class="num">{formatCount(flight.pqp)}</td>
							<td class="mid">{flight.pqf ? 'Yes' : 'No'}</td>
							<td class="num">{formatFlownMiles(flight.flownMiles)}</td>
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
			{/each}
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

	/* No heading or cell wraps. Each cell's side padding is between space-2 and space-3, so that on
	   the seed the twelve columns fit a 1,280-pixel window's content width (card #126). */
	th,
	td {
		white-space: nowrap;
		padding: var(--mdt-space-1) calc((var(--mdt-space-2) + var(--mdt-space-3)) / 2);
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

	/* RFC 2119 keywords; the capitals are load-bearing. Each column's alignment is set by a class on
	   its header cell and on each of its cells, never by position, because the Year cell spans its
	   rows and a body row's cells do not then line up with the header's by position (card #126).
	   Year, Date, Route, Airline, Cabin, Fare class and PQF are centred. */
	:is(th, td).mid {
		text-align: center;
	}

	/* Flight is right-aligned, in proportional figures, because a flight number is a label that a
	   reader does not compare down the column (architect, on card #122). */
	:is(th, td).end {
		text-align: end;
	}

	/* RFC 2119 keywords; the capitals are load-bearing. The numbers a reader compares down their
	   column, Price, PQP and Miles Flown, are right-aligned and MUST be in tabular figures, so that
	   their digits line up. A flight number is a label, so its column MUST NOT be, and the table
	   MUST NOT be either, because Inter's tabular hyphen would widen each date (card #122). */
	:is(th, td).num {
		text-align: end;
		font-variant-numeric: tabular-nums;
	}

	/* A year's cell spans that year's rows, centred across and down. It sits on the page colour, so
	   that it takes no row's stripe. The stripes start again in each year, whose first row is plain. */
	th.year {
		/* As narrow as its year: a table cell is never narrower than its content. */
		width: 1px;
		vertical-align: middle;
		background: var(--mdt-page);
	}

	/* A heavier rule between one year's rows and the next. */
	tbody + tbody {
		border-block-start: 2px solid var(--mdt-rule);
	}

	/* A route is centred on its " to ": the origin ends, and the destination starts, at the same place
	   in every row, because each sits in a box as wide as "WWW", three of Inter's widest capital, W
	   (about 1.0em). WebKit draws "WWW" 3.005em wide at the cell's size, and Chromium at 150% zoom up
	   to 3.09em, so the box is 3.1em. The boxes are inline, so that the cell reads and copies as
	   "AAA to BBB". */
	.route .from,
	.route .dest {
		display: inline-block;
		width: 3.1em;
	}

	.route .from {
		text-align: end;
	}

	.route .dest {
		text-align: start;
	}

	/* A price lines up on its sign and on its decimal point. Its marks sit in boxes as wide as the
	   widest mark formatPrice writes there, measured in WebKit at the cell's size: before the figures
	   the dollar sign, 0.642em, and after them a space and a code, which is at most " WWW", 3.286em
	   in WebKit and up to 3.38em in Chromium at 150% zoom, so its box is 3.4em.
	   A box is drawn only when the list has such a mark (--mark-before and --mark-after are 1 or 0).
	   The mark before sits at the column's start, against the figures, and the mark after at its end.
	   The figures take the rest of the cell and end against the mark after, in tabular figures, so
	   that every decimal point and comma lines up. A mark's leading space, as in " EUR", is kept.
	   The boxes cannot be selected, so that a copy takes the hidden span's text alone. */
	/* The hidden span is placed in its cell, inside the scrolling box, so that the page itself never
	   scrolls sideways to reach it. */
	td.price {
		position: relative;
	}

	.price .parts {
		user-select: none;
		-webkit-user-select: none;
	}

	.price .before,
	.price .figures,
	.price .after {
		display: inline-block;
	}

	.price .before {
		width: calc(var(--mark-before) * 0.65em);
		text-align: end;
	}

	.price .figures {
		width: calc(100% - var(--mark-before) * 0.65em - var(--mark-after) * 3.4em);
		text-align: end;
	}

	.price .after {
		width: calc(var(--mark-after) * 3.4em);
		text-align: start;
		white-space-collapse: preserve;
	}
</style>
