<script lang="ts">
	import { tick } from 'svelte';
	import { resolve } from '$app/paths';
	import { APP_NAME } from '#lib/app-name.ts';
	import DeleteFlightDialog from '#lib/components/DeleteFlightDialog.svelte';
	import ListTable from '#lib/components/ListTable.svelte';
	import { groupByYear } from '#lib/components/list-table.ts';
	import {
		cabinLabel,
		describeFlight,
		flightCount,
		formatCount,
		formatDollarsPerMile,
		formatFareClass,
		formatFlightNumber,
		formatFlightPrice,
		formatFlownMiles,
		formatPqpPerDollar,
		ratiosOfFlight,
		splitPrice,
		summarizeTickets
	} from '#lib/flight-display.ts';
	import type { ReadFlight } from '#lib/flight-reads.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	// The ticket pages are card #184's, and the generated route types name a page only once its route
	// exists, so a link to one gives `resolve` the id with the type of an existing route of the same
	// shape (`/flights/new`, `/flights/[id]`), which `resolve` fills in at run time from the string
	// alone. ESLint requires `resolve` in the `href` itself. Once the pages exist the casts are
	// redundant, and a later change MAY take them out.

	// The word between a route's two codes, with its spaces, which Svelte would trim from a literal.
	const TO = ' to ';

	// The dialog's `open`, typed here because ESLint cannot see the types a `.svelte` file exports.
	let dialog: { open(flight: ReadFlight, from: HTMLElement | null): void } | undefined = $state();

	let heading: HTMLHeadingElement | undefined = $state();

	// The flights in a body per calendar year, newest first, as the API orders them.
	let years = $derived(groupByYear(data.flights, (flight) => flight.departureDate));

	// Each price is drawn in three parts, so that it lines up on its sign and its decimal point: the
	// mark before the figures, the figures, and the mark after them, which is a currency code or the
	// word `est.` of an estimate. A mark's box is drawn only when some price in the list has such a
	// mark, so that every price's figures end at the same place.
	let prices = $derived(data.flights.map((flight) => splitPrice(formatFlightPrice(flight))));
	let markBefore = $derived(prices.some((price) => price.before !== '') ? 1 : 0);
	let markAfter = $derived(prices.some((price) => price.after !== '') ? 1 : 0);
	let announcement = $state('');

	// Each ticket's number of flights, which the Ticket cell reads (card #188), and its airfare, from the
	// list itself, which holds every flight of every ticket, so that the Ticket column needs no request
	// of its own (card #185).
	let tickets = $derived(summarizeTickets(data.flights));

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
	<!-- For a computer's width only (card #185). -->
	<a class="button computer" href={resolve('/tickets/new')}>New ticket</a>
</div>

{#if data.flights.length === 0}
	<p>No flights yet. <a href={resolve('/flights/new')}>Add the first one</a>.</p>
{:else}
	<!-- A scrolling region takes focus, so that a keyboard can scroll it. -->
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<div class="scroller" role="region" aria-labelledby="flights-caption" tabindex="0">
		<ListTable style={`--mark-before: ${markBefore}; --mark-after: ${markAfter};`}>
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
					<!-- The ratios and the ticket (card #185), for a computer's width only. -->
					<th scope="col" class="num computer">PQP per $</th>
					<th scope="col" class="num computer">$ per mile</th>
					<th scope="col" class="computer ticket">Ticket</th>
					<!-- Actions takes the rest of the table's width, so that every other column is as wide as its
					     content and the gaps between columns are equal (card #129). -->
					<th scope="col" class="fill">Actions</th>
				</tr>
			</thead>
			{#each years as group, index (index)}
				<tbody>
					{#each group.rows as flight, row (flight.id)}
						{@const priceText = formatFlightPrice(flight)}
						{@const price = splitPrice(priceText)}
						{@const estimated = flight.priceCents === null && flight.estimatedPriceCents !== null}
						{@const ratios = ratiosOfFlight(flight)}
						{@const ticket = flight.ticketId === null ? undefined : tickets.get(flight.ticketId)}
						<tr>
							{#if row === 0}
								<th scope="rowgroup" rowspan={group.rows.length} class="mid year">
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
							<td class="num price"><span class="parts" aria-hidden="true"><span class="before">{price.before}</span><span class="figures">{price.figures}</span><span class="after" class:est={estimated}>{price.after}</span></span><span class="visually-hidden">{priceText}</span></td>
							<td class="num">{formatCount(flight.pqp)}</td>
							<td class="mid">{flight.pqf ? 'Yes' : 'No'}</td>
							<td class="num">{formatFlownMiles(flight.flownMiles)}</td>
							<td class="num computer">{formatPqpPerDollar(ratios.pqpPerDollarHundredths)}</td>
							<td class="num computer">{formatDollarsPerMile(ratios.centsPerMile)}</td>
							<td class="computer ticket">
								{#if flight.ticketId !== null && ticket !== undefined}
									<a href={resolve('/tickets/[id]', { id: flight.ticketId })}>
										{flightCount(ticket.flights)}
									</a>
								{/if}
							</td>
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
		</ListTable>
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

	/* Each 20px glyph is centred in its 32px target, so the first glyph would start 6px inside the
	   cell's content. This margin moves the first target out by that much, into the cell's padding,
	   so that its glyph starts at the Actions header's text and the gap before the column matches the
	   others (card #129). The target keeps its 32px. The last target ends at the cell's content edge,
	   with no such margin, so that its focus ring stays inside the cell's padding and is not clipped
	   by the scrolling box when Actions is the table's last column. */
	.action:first-child {
		margin-inline-start: calc((20px - 32px) / 2);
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

	/* The table's cells, their alignment by the classes mid, end and num, the year's cell and the
	   spacing between columns are ListTable's (card #129), and so are a route's boxes (card #130). */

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

	/* The word `est.` of an estimated price is smaller than its figures, in the muted colour. Its box
	   is as wide as every other mark's, 3.4em of the cell's size, so that the figures still end where
	   every other price's do: 3.4em of the cell is 4em of this smaller text. */
	.price .after.est {
		width: calc(var(--mark-after) * 4em);
		font-size: 0.85em;
		color: var(--mdt-muted);
	}

	/* RFC 2119 keywords; the capitals are load-bearing. What card #185 adds, the ratios, the Ticket
	   column and the New ticket button, MUST be drawn only from a computer's width up, 64rem, the
	   width at which /years adds its detail, so that a phone scrolls the list no further sideways. */
	@media (width < 64rem) {
		.computer {
			display: none;
		}
	}

	/* RFC 2119 keywords; the capitals are load-bearing. With the three columns of card #185, and the
	   Ticket column's padding narrowed (card #188), the list is about 1,240 pixels wide, more than the 1,080 that the layout's main column leaves at a 1,280
	   pixel window, and the list MUST fit that window with Actions visible (README, the lists' table),
	   so from a computer's width up the scrolling box is as wide as the window less main's side
	   padding, up to 90rem, wider than the column that holds the heading. The main column starts at
	   the window's left edge, so the box needs no offset. A phone keeps the box at the column's width. */
	@media (width >= 64rem) {
		.scroller {
			width: min(100vw - 2.5rem, 90rem);
			max-width: none;
		}
	}
</style>
