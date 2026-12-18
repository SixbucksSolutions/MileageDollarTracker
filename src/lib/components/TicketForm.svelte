<script lang="ts">
	// The ticket form, shared by the new ticket and ticket pages (card #184, epic v1.07). JavaScript is
	// required: the form never submits natively. The person types the base airfare once and ticks the
	// flights it covers, and the table shows each ticked flight's share of the airfare as they go, as
	// `splitAirfare` will work it out when the ticket is saved, with a total row whose share is the
	// airfare exactly. On submit the form checks both in the browser, sends the ticket through the API
	// with the `save` it is given, and goes on to the flight list when the write is made.
	//
	// The page shows the values it was given, and a failed submit leaves what the person typed and
	// ticked. The airfare's and the flights' errors show beside them, a message that belongs to neither
	// shows in an alert by the save button, and the flights that stopped a save are named under the
	// table. The save button is disabled while a request is in flight. A Cancel link beside it, drawn as
	// the secondary button, goes back to the flight list and saves nothing. The page MAY add buttons
	// beside them through `actions`, such as the ticket page's Delete.
	import { onMount, tick, type Snippet } from 'svelte';
	import { goto, invalidate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { flightsPath } from '#lib/api.ts';
	import { allowCharacters } from '#lib/actions/allow-characters.ts';
	import { CURRENCY } from '#lib/deployment.ts';
	import { cabinLabel, describeFlight, formatCount, formatPrice } from '#lib/flight-display.ts';
	import type { ReadFlight } from '#lib/flight-reads.ts';
	import ListTable from '#lib/components/ListTable.svelte';
	import { holdIfLeaving } from '#lib/new-version.ts';
	import {
		createTicketSubmitter,
		handleTicketSubmit,
		type FlightConflict,
		type TicketWriteResult
	} from '#lib/ticket-client.ts';
	import { parseTicketForm, ticketPreview, type TicketFormErrors } from '#lib/ticket-form.ts';
	import type { TicketInput } from '#lib/ticket-json.ts';

	interface Props {
		/** The flights the picker offers, in the order to show them. */
		flights: ReadFlight[];
		/** The airfare field's text to start with. */
		airfare: string;
		/** The ids of the flights ticked to start with. */
		picked: string[];
		submitLabel: string;
		/** Where the flights come from, as the words after "Flights on this ticket, ". */
		source: string;
		/** Sends the ticket through the API: `ticketAdder` or `updateTicket`, with the page's `fetch`. */
		save: (value: TicketInput) => Promise<TicketWriteResult>;
		/** More buttons for the row of the save button and Cancel. */
		actions?: Snippet;
		/** The errors to show beside the fields. The form sets it after a submit that is refused. */
		errors?: TicketFormErrors;
		/** The message to show by the save button. The form sets it after a write that fails. */
		message?: string;
		/** The flights that stopped the last save. The form sets it after a 409. */
		conflicts?: FlightConflict[];
	}

	// `errors`, `message` and `conflicts` are bindable only so that a test can render the form with them
	// set. A page does not bind them, and the form then keeps its own.
	let {
		flights,
		airfare: initialAirfare,
		picked: initialPicked,
		submitLabel,
		source,
		save,
		actions,
		errors = $bindable({}),
		message = $bindable(''),
		conflicts = $bindable([])
	}: Props = $props();

	// Each follows the props, so a page reused for another ticket shows that ticket, and what the person
	// types or ticks is written over it until then.
	let airfare = $derived(initialAirfare);
	let picked = $derived([...initialPicked]);

	let busy = $state(false);
	// The button stays disabled until the page's JavaScript runs, so that a click on the server's
	// markup cannot submit the form natively.
	let ready = $state(false);
	// Set when the form is left, such as by Cancel, while a save is in flight. That save is not
	// cancelled and its answer arrives later, and it does not take the person on to the list.
	let gone = false;
	onMount(() => {
		ready = true;
		return () => {
			gone = true;
		};
	});

	let form: HTMLFormElement | undefined = $state();
	let submitButton: HTMLButtonElement | undefined = $state();

	const preview = $derived(ticketPreview(airfare, flights, picked));

	function toggle(id: string, on: boolean) {
		picked = on
			? [...picked.filter((each) => each !== id), id]
			: picked.filter((each) => each !== id);
	}

	const submitter = createTicketSubmitter({
		parse: () =>
			parseTicketForm(
				airfare,
				flights.filter((flight) => picked.includes(flight.id)).map((flight) => flight.id)
			),
		save: (value) => save(value),
		// The flight list is read again, so that it shows the flights' prices from the ticket.
		onSaved: async () => {
			if (gone) {
				// Only the list's read is run again, because it alone fetches this path. The page the
				// person is on now may hold what they have typed, and a load that reran would reset it.
				await invalidate((url) => url.pathname === flightsPath());
				return;
			}
			await goto(resolve('/flights'), { invalidateAll: true });
			// After a deploy the layout starts a full load and cancels this navigation, so the guard
			// MUST stay busy until the new page arrives. See src/lib/new-version.ts.
			await holdIfLeaving();
		},
		onBusyChange: (value) => (busy = value)
	});

	// The form has no native validation: `handleTicketSubmit` stops the browser's own submit, so nothing
	// is ever posted, and the checks are the page's own, shown as text.
	async function submit(event: SubmitEvent) {
		const outcome = await handleTicketSubmit(event, {
			submitter,
			setErrors: (next) => (errors = next),
			setMessage: (next) => (message = next),
			setConflicts: (next) => (conflicts = next)
		});
		// Focus is moved once the DOM has been updated: the button was disabled during the request, so
		// focus fell away from it.
		if (outcome.status === 'invalid' || outcome.status === 'fieldErrors') {
			await tick();
			const first = form?.querySelector<HTMLElement>('[aria-invalid="true"]');
			(first ?? submitButton)?.focus();
		} else if (outcome.status === 'message' || outcome.status === 'conflict') {
			await tick();
			submitButton?.focus();
		}
	}

	const id = $props.id();

	// The word between a route's two codes, with its spaces, which Svelte would trim from a literal.
	const TO = ' to ';

	/** A sentence for a flight that stopped the save. */
	function conflictText(conflict: FlightConflict): string {
		const flight = flights.find((each) => each.id === conflict.id);
		const name = flight === undefined ? 'a flight' : describeFlight(flight);
		const sentence =
			conflict.reason === 'on-another-ticket'
				? `${name} is on another ticket now.`
				: `${name} is no longer saved.`;
		return sentence.charAt(0).toUpperCase() + sentence.slice(1);
	}

	const flightWord = $derived(preview.flights === 1 ? 'flight' : 'flights');

	// What a screen reader hears as the picks and the airfare change.
	const summary = $derived(
		`${preview.flights} ${flightWord} picked` +
			(preview.totalCents === null
				? '.'
				: `, airfare ${formatPrice(preview.totalCents, CURRENCY)}.`)
	);
</script>

<!--
	The method is post, so that a native submit that got through would be answered with a 405, and
	would not put the ticket in the address.
-->
<form method="post" novalidate bind:this={form} onsubmit={submit}>
	{#if Object.keys(errors).length > 0}
		<p class="error" role="alert">Fix the fields marked below, then save again.</p>
	{/if}

	<div class="field">
		<label for="{id}-airfare"><strong>Base airfare</strong>, without taxes or fees</label>
		<div class="amount">
			<input
				id="{id}-airfare"
				name="airfare"
				type="text"
				inputmode="decimal"
				use:allowCharacters={'decimal'}
				autocomplete="off"
				spellcheck="false"
				placeholder="1284.50"
				bind:value={airfare}
				aria-invalid={errors.airfare ? 'true' : undefined}
				aria-describedby={errors.airfare
					? `${id}-airfare-hint ${id}-airfare-error`
					: `${id}-airfare-hint`}
			/>
			<span class="unit">{CURRENCY}</span>
		</div>
		<small id="{id}-airfare-hint" class="hint">In dollars and cents, such as 1284.50.</small>
		{#if errors.airfare}
			<small id="{id}-airfare-error" class="error">{errors.airfare}</small>
		{/if}
	</div>

	<div class="field">
		<p id="{id}-flights-label" class="label"><strong>Flights on this ticket</strong>, {source}</p>
		{#if errors.flights}
			<small id="{id}-flights-error" class="error">{errors.flights}</small>
		{/if}
		{#if flights.length === 0}
			<p>
				There are no flights without a ticket.
				<a href={resolve('/flights/new')}>Add a flight</a> first.
			</p>
		{:else}
			<div class="scroller" role="group" aria-labelledby="{id}-flights-label">
				<ListTable fit>
					<thead>
						<tr>
							<th scope="col"><span class="visually-hidden">On this ticket</span></th>
							<th scope="col">Date</th>
							<th scope="col" class="mid">Route</th>
							<th scope="col">Cabin</th>
							<th scope="col" class="num">PQP</th>
							<th scope="col" class="num">Share</th>
						</tr>
					</thead>
					<tbody>
						{#each flights as flight, row (flight.id)}
							{@const share = preview.shares?.get(flight.id)}
							<tr>
								<td>
									<input
										type="checkbox"
										checked={picked.includes(flight.id)}
										onchange={(event) => toggle(flight.id, event.currentTarget.checked)}
										aria-label={`Put ${describeFlight(flight)} on this ticket`}
										aria-invalid={conflicts.some((conflict) => conflict.id === flight.id) ||
										(row === 0 && errors.flights)
											? 'true'
											: undefined}
										aria-describedby={errors.flights ? `${id}-flights-error` : undefined}
									/>
								</td>
								<th scope="row">{flight.departureDate}</th>
								<!-- One line with no space between the boxes, so that the cell reads "AAA to BBB". -->
								<!-- prettier-ignore -->
								<td class="mid route"><span class="from">{flight.origin}</span><span class="to">{TO}</span><span class="dest">{flight.destination}</span></td>
								<td>{cabinLabel(flight.cabin)}</td>
								<td class="num">{formatCount(flight.pqp)}</td>
								<td class="num">{share === undefined ? '' : formatPrice(share, CURRENCY)}</td>
							</tr>
						{/each}
					</tbody>
					<tfoot>
						<tr>
							<td></td>
							<th scope="row" colspan="3">{preview.flights} {flightWord}</th>
							<td class="num">{formatCount(preview.pqp)}</td>
							<td class="num">
								{preview.totalCents === null ? '' : formatPrice(preview.totalCents, CURRENCY)}
							</td>
						</tr>
					</tfoot>
				</ListTable>
			</div>
		{/if}
		{#if conflicts.length > 0}
			<ul class="error conflicts">
				{#each conflicts as conflict (conflict.id)}
					<li>{conflictText(conflict)}</li>
				{/each}
			</ul>
		{/if}
		<p class="visually-hidden" role="status">{summary}</p>
	</div>

	<div class="actions">
		<button type="submit" bind:this={submitButton} disabled={busy || !ready} class="primary">
			{busy ? 'Saving…' : submitLabel}
		</button>
		<a class="button" href={resolve('/flights')}>Cancel</a>
		{@render actions?.()}
	</div>
	{#if message}
		<p class="error" role="alert">{message}</p>
	{/if}
	<p class="hint">Split by PQP, with the leftover cents on the last flight.</p>
</form>

<style>
	/* The form's looks follow the Signage direction (AGENTS.md, Look and feel): every colour is a
	   variable of global.css, and the base look of a field and a button comes from that file. */
	.field {
		margin-block-end: var(--mdt-space-4);
	}

	/* A label sits above its field, in text that is plain but for the part in bold. */
	label,
	.label {
		display: block;
		margin-block-end: var(--mdt-space-1);
	}

	.amount {
		display: flex;
		align-items: center;
		gap: var(--mdt-space-2);
	}

	.amount input {
		width: 11rem;
	}

	.unit {
		color: var(--mdt-muted);
	}

	small {
		display: block;
		margin-block-start: var(--mdt-space-1);
	}

	.hint {
		color: var(--mdt-muted);
	}

	/*
		An error is marked by more than its colour: a bar beside it, a warning sign before it and bold
		text. The sign is generated with an empty alternative text, so that a screen reader says the
		message only, and the field's aria-invalid carries the state.
	*/
	.error {
		padding-inline-start: var(--mdt-space-2);
		border-inline-start: 4px solid var(--mdt-error);
		color: var(--mdt-error);
		font-weight: 600;
	}

	.error::before {
		content: '\26A0\FE0E\00A0';
		content: '\26A0\FE0E\00A0' / '';
	}

	ul.conflicts {
		margin-block: var(--mdt-space-2) 0;
		list-style: none;
	}

	/* An invalid field has a thicker border in the error colour, as well as the message beside it. */
	input:not([type='checkbox'])[aria-invalid='true'] {
		border-width: 3px;
		border-color: var(--mdt-error);
		padding: calc(var(--mdt-space-2) - 1px) calc(var(--mdt-space-3) - 1px);
	}

	/* A checkbox keeps its size, so its invalid state is a ring in the error colour. */
	input[type='checkbox'][aria-invalid='true'] {
		outline: 3px solid var(--mdt-error);
		outline-offset: 1px;
	}

	/* The table scrolls sideways inside this box, so that the page never does. */
	.scroller {
		max-width: 100%;
		overflow-x: auto;
	}

	/* A checkbox sits in its cell with no margin of its own after it. */
	td > input[type='checkbox'] {
		margin: 0;
	}

	/* The total row: a rule above it, bold, on the stripe's colour. */
	tfoot th,
	tfoot td {
		border-block-start: 2px solid var(--mdt-rule);
		background: var(--mdt-stripe);
		font-weight: 600;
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

	button {
		appearance: none;
	}

	/* The save button, Cancel and any other button sit on one line where they fit and wrap where they do not. */
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--mdt-space-3);
		margin-block-end: var(--mdt-space-3);
	}

	.actions :global(button),
	.actions :global(a.button) {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-height: 2.75rem;
	}
</style>
