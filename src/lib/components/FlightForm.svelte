<script lang="ts">
	// The flight form, shared by the add and edit pages. JavaScript is required: the form never
	// submits natively. On submit it checks the fields in the browser, sends the flight through the
	// API with the `save` it is given, and goes on to the flight list when the write is made.
	//
	// The page shows the values it was given, as strings, and a failed submit leaves what the person
	// typed in the fields. The cabin, the fare class and the price can be left blank, and the cabin's
	// blank choice is "Not known"; the API saves each blank one as null. Each field's error shows
	// beside the field, and a message that belongs to no field shows in an alert by the submit
	// button. The submit button is disabled while a request is in flight. A Cancel link beside it, drawn
	// as the secondary button, goes back to the list and saves nothing.
	//
	// RFC 2119 keywords; the capitals are load-bearing (card #185).
	//
	// - Flown miles are not a field: the server works them out from the airports. The edit page shows
	//   them, with the flight's other ratios, in a block under the fields, each left out where nothing
	//   is behind it.
	// - The price of a flight on a ticket is its ticket's. Its field MUST be disabled and MUST have no
	//   name, so that the form sends nothing for it, and a note MUST say `Set by its ticket` with a link
	//   to the ticket. A flight with only an estimate has an empty price field: the estimate MUST NOT
	//   fill it, because saving would then keep an estimate as a typed price.
	// - The note and the ratios are for a computer's width, drawn from 64rem up, as the rest of the
	//   epic's new figures are.
	import { onMount, tick } from 'svelte';
	import { goto, invalidate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { flightsPath } from '#lib/api.ts';
	import { formatCount, formatDollarsPerMile, formatPqpPerDollar } from '#lib/flight-display.ts';
	import type { EditFlightRatios, FlightTicket } from '#lib/flight-reads.ts';
	import { AIRLINE, CURRENCY } from '#lib/deployment.ts';
	import AirportInput from '#lib/components/AirportInput.svelte';
	import { allowCharacters } from '#lib/actions/allow-characters.ts';
	import { characterPattern, FLIGHT_NUMBER_PATTERN } from '#lib/field-characters.ts';
	import {
		createFlightSubmitter,
		handleFlightSubmit,
		type WriteResult
	} from '#lib/flight-client.ts';
	import { CABINS, parseFlightForm } from '#lib/flight-form.ts';
	import { holdIfLeaving } from '#lib/new-version.ts';
	import type {
		FlightFormErrors,
		FlightFormField,
		FlightFormValue,
		FlightFormValues
	} from '#lib/flight-form.ts';

	interface Props {
		values: FlightFormValues;
		submitLabel: string;
		/** Sends the flight through the API: `createFlight` or `updateFlight`, with the page's `fetch`. */
		save: (value: FlightFormValue) => Promise<WriteResult>;
		/** The errors to show beside the fields. The form sets it after a submit that is refused. */
		errors?: FlightFormErrors;
		/** The message to show by the submit button. The form sets it after a write that fails. */
		message?: string;
		/**
		 * The currency the disabled Currency field shows. The add page leaves it out, so a new flight
		 * shows `CURRENCY`. The edit page passes the flight's own stored currency, because saving does
		 * not change it, and a row saved before the currency became a constant can hold another code.
		 */
		currency?: string;
		/** The ticket the flight is on, which sets its price. The add page leaves it out. */
		ticket?: FlightTicket | null;
		/** The flight's ratios, for the edit page. The add page leaves them out. */
		ratios?: EditFlightRatios | null;
	}

	// `errors` and `message` are bindable only so that a test can render the form with them set. A
	// page does not bind them, and the form then keeps its own.
	let {
		values,
		submitLabel,
		save,
		errors = $bindable({}),
		message = $bindable(''),
		currency = CURRENCY,
		ticket = null,
		ratios = null
	}: Props = $props();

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

	const submitter = createFlightSubmitter({
		parse: parseFlightForm,
		save: (value) => save(value),
		// The list is read again, so that it shows the flight that was just written.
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

	let submitButton: HTMLButtonElement | undefined = $state();

	// The browser's constraint check has run before the submit event, so a pattern that fails never
	// gets here. `handleFlightSubmit` stops the browser's own submit, so nothing is ever posted.
	async function submit(event: SubmitEvent) {
		const outcome = await handleFlightSubmit(event, {
			submitter,
			read: () => (form === undefined ? null : new FormData(form)),
			setErrors: (next) => (errors = next),
			setMessage: (next) => (message = next)
		});
		// Focus is moved once the DOM has been updated: the button was disabled during the request, so
		// focus fell away from it.
		if (outcome.status === 'invalid' || outcome.status === 'fieldErrors') {
			await tick();
			form?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
		} else if (outcome.status === 'message') {
			await tick();
			submitButton?.focus();
		}
	}

	// The ticket pages are card #184's, and the generated route types name a page only once its route
	// exists, so a link to one gives `resolve` the id with the type of an existing route of the same
	// shape (`/flights/new`, `/flights/[id]`), which `resolve` fills in at run time from the string
	// alone. ESLint requires `resolve` in the `href` itself. Once the pages exist the casts are
	// redundant, and a later change MAY take them out.

	const id = $props.id();

	// The two airport fields hold their codes here, so that what was typed stays in them when a
	// save fails. The airport input names each one in the form's data, and a chosen suggestion sends
	// its code the way typing it does. Each follows `values`, so a page reused for another flight
	// shows that flight's codes, and a binding writes what the person types over it until then.
	let origin = $derived(values.origin);
	let destination = $derived(values.destination);

	const hints: Partial<Record<FlightFormField, string>> = {
		departureDate: 'The date in the departure airport’s local time.',
		flightNumber: 'A whole number from 1 to 9999.',
		cabin: 'Optional.',
		fareClass: 'Optional. One letter.',
		priceCents: 'Optional. In dollars and cents, such as 123.45.'
	};

	// Each field's `title` is the text a browser adds to its message when the `pattern` is not met.
	// The browser checks every pattern before the submit event, so a value that fails one is never
	// sent.
	const titles = {
		flightNumber: 'Digits only, a whole number from 1 to 9999.',
		fareClass: 'One letter, such as Y.',
		priceCents: 'Digits, and if there is a point, one or two digits after it, such as 123.45.',
		pqp: 'Digits only, a whole number of zero or more.'
	};

	function describedBy(field: FlightFormField): string | undefined {
		const ids: string[] = [];
		if (hints[field]) ids.push(`${id}-${field}-hint`);
		if (errors[field]) ids.push(`${id}-${field}-error`);
		return ids.length > 0 ? ids.join(' ') : undefined;
	}
</script>

{#snippet notes(field: FlightFormField)}
	{#if hints[field]}
		<small id="{id}-{field}-hint" class="hint">{hints[field]}</small>
	{/if}
	{#if errors[field]}
		<small id="{id}-{field}-error" class="error">{errors[field]}</small>
	{/if}
{/snippet}

<!--
	The method is post, so that a native submit that got through would be answered with a 405, and
	would not put the flight in the address.
-->
<form method="post" bind:this={form} onsubmit={submit}>
	{#if Object.keys(errors).length > 0}
		<p class="error" role="alert">Fix the fields marked below, then submit again.</p>
	{/if}

	<div class="field">
		<label for="{id}-departureDate">Departure date</label>
		<input
			id="{id}-departureDate"
			name="departureDate"
			type="date"
			required
			value={values.departureDate}
			aria-invalid={errors.departureDate ? 'true' : undefined}
			aria-describedby={describedBy('departureDate')}
		/>
		{@render notes('departureDate')}
	</div>

	<AirportInput
		id="{id}-origin"
		name="origin"
		label="Origin airport"
		bind:value={origin}
		required
		error={errors.origin}
		hint={hints.origin}
		placeholder="AAA"
	/>

	<AirportInput
		id="{id}-destination"
		name="destination"
		label="Destination airport"
		bind:value={destination}
		required
		error={errors.destination}
		hint={hints.destination}
		placeholder="BBB"
	/>

	<div class="field">
		<label for="{id}-airline">Airline</label>
		<!-- No name, so that nothing is submitted even if someone removes `disabled`. -->
		<input
			id="{id}-airline"
			type="text"
			value={AIRLINE}
			disabled
			aria-describedby="{id}-airline-hint"
		/>
		<small id="{id}-airline-hint" class="hint">Fixed for this deployment.</small>
	</div>

	<div class="field">
		<label for="{id}-flightNumber">Flight number</label>
		<input
			id="{id}-flightNumber"
			name="flightNumber"
			type="text"
			required
			maxlength="4"
			inputmode="numeric"
			pattern={FLIGHT_NUMBER_PATTERN}
			title={titles.flightNumber}
			use:allowCharacters={'digits'}
			autocomplete="off"
			spellcheck="false"
			placeholder="1234"
			value={values.flightNumber}
			aria-invalid={errors.flightNumber ? 'true' : undefined}
			aria-describedby={describedBy('flightNumber')}
		/>
		{@render notes('flightNumber')}
	</div>

	<div class="field">
		<label for="{id}-cabin">Cabin</label>
		<div class="select">
			<select
				id="{id}-cabin"
				name="cabin"
				aria-invalid={errors.cabin ? 'true' : undefined}
				aria-describedby={describedBy('cabin')}
			>
				<option value="" selected={values.cabin === ''}>Not known</option>
				{#each CABINS as cabin (cabin.value)}
					<option value={cabin.value} selected={values.cabin === cabin.value}>{cabin.label}</option>
				{/each}
			</select>
			<!-- The arrow is drawn here, not as a background, so that no image sits under the text. -->
			<svg class="chevron" viewBox="0 0 12 8" aria-hidden="true" focusable="false">
				<path d="M1 1.5 6 6.5 11 1.5" />
			</svg>
		</div>
		{@render notes('cabin')}
	</div>

	<div class="field">
		<label for="{id}-fareClass">Fare class</label>
		<input
			id="{id}-fareClass"
			name="fareClass"
			class="code"
			type="text"
			maxlength="1"
			pattern={characterPattern('letters', 1)}
			title={titles.fareClass}
			use:allowCharacters={'letters'}
			autocomplete="off"
			autocapitalize="characters"
			spellcheck="false"
			placeholder="Y"
			value={values.fareClass}
			aria-invalid={errors.fareClass ? 'true' : undefined}
			aria-describedby={describedBy('fareClass')}
		/>
		{@render notes('fareClass')}
	</div>

	<div class="field">
		<label for="{id}-priceCents">Price paid</label>
		{#if ticket !== null}
			<!-- No name, so that nothing is submitted even if someone removes `disabled`. -->
			<input
				id="{id}-priceCents"
				type="text"
				value={values.priceCents}
				disabled
				aria-describedby="{id}-priceCents-ticket"
			/>
			<small id="{id}-priceCents-ticket" class="hint computer">
				Set by its ticket: <a href={resolve('/tickets/[id]' as '/flights/[id]', { id: ticket.id })}>
					{ticket.label}
				</a>
			</small>
		{:else}
			<input
				id="{id}-priceCents"
				name="priceCents"
				type="text"
				inputmode="decimal"
				pattern={characterPattern('decimal')}
				title={titles.priceCents}
				use:allowCharacters={'decimal'}
				autocomplete="off"
				spellcheck="false"
				placeholder="123.45"
				value={values.priceCents}
				aria-invalid={errors.priceCents ? 'true' : undefined}
				aria-describedby={describedBy('priceCents')}
			/>
			{@render notes('priceCents')}
		{/if}
	</div>

	<div class="field">
		<label for="{id}-currency">Currency</label>
		<!-- No name, so that nothing is submitted even if someone removes `disabled`. -->
		<input
			id="{id}-currency"
			type="text"
			value={currency}
			disabled
			aria-describedby="{id}-currency-hint"
		/>
		<small id="{id}-currency-hint" class="hint">Fixed for this deployment.</small>
	</div>

	<div class="field">
		<label for="{id}-pqp">PQP earned</label>
		<input
			id="{id}-pqp"
			name="pqp"
			type="text"
			required
			inputmode="numeric"
			pattern={characterPattern('digits')}
			title={titles.pqp}
			use:allowCharacters={'digits'}
			autocomplete="off"
			spellcheck="false"
			placeholder="0"
			value={values.pqp}
			aria-invalid={errors.pqp ? 'true' : undefined}
			aria-describedby={describedBy('pqp')}
		/>
		{@render notes('pqp')}
	</div>

	<div class="field">
		<input
			id="{id}-pqf"
			name="pqf"
			type="checkbox"
			checked={values.pqf !== ''}
			aria-invalid={errors.pqf ? 'true' : undefined}
			aria-describedby={describedBy('pqf')}
		/>
		<label for="{id}-pqf">Counted as a Premier qualifying flight (PQF)</label>
		{@render notes('pqf')}
	</div>

	{#if ratios !== null && (ratios.flownMiles !== null || ratios.pqpPerDollarHundredths !== null || ratios.centsPerMile !== null)}
		<!-- The ratios of the saved flight, each left out where nothing is behind it. -->
		<section class="ratios computer" aria-labelledby="{id}-ratios">
			<h2 id="{id}-ratios">Ratios</h2>
			<dl>
				{#if ratios.flownMiles !== null}
					<dt>Miles flown</dt>
					<dd><span class="figure">{formatCount(ratios.flownMiles)}</span></dd>
				{/if}
				{#if ratios.pqpPerDollarHundredths !== null}
					<dt>PQP per $</dt>
					<dd><span class="figure">{formatPqpPerDollar(ratios.pqpPerDollarHundredths)}</span></dd>
				{/if}
				{#if ratios.centsPerMile !== null}
					<dt>$ per mile</dt>
					<dd><span class="figure">{formatDollarsPerMile(ratios.centsPerMile)}</span></dd>
				{/if}
			</dl>
		</section>
	{/if}

	<div class="actions">
		<button type="submit" bind:this={submitButton} disabled={busy || !ready} class="primary">
			{busy ? 'Saving…' : submitLabel}
		</button>
		<a class="button" href={resolve('/flights')}>Cancel</a>
	</div>
	{#if message}
		<p class="error" role="alert">{message}</p>
	{/if}
</form>

<style>
	/* The form's looks follow the Signage direction (AGENTS.md, Look and feel): every colour is a
	   variable of global.css, and the base look of a field and a button comes from that file. */
	form {
		max-width: 32rem;
	}

	.field {
		margin-block-end: var(--mdt-space-4);
	}

	/* A label sits above its field. */
	label {
		display: block;
		margin-block-end: var(--mdt-space-1);
		font-weight: 600;
	}

	/* A checkbox's label sits beside it. */
	input[type='checkbox'] + label {
		display: inline;
		margin: 0;
		font-weight: normal;
	}

	.field > input:not([type='checkbox']) {
		width: 100%;
	}

	small {
		display: block;
		margin-block-start: var(--mdt-space-1);
	}

	.hint {
		color: var(--mdt-muted);
	}

	/*
		An error is marked by more than its colour: a bar beside it, a warning sign before it and
		bold text. The sign is generated with an empty alternative text, so that a screen reader says
		the message only, and the field's aria-invalid carries the state.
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

	/* An invalid field has a thicker border in the error colour, as well as the message beside it. */
	[aria-invalid='true'] {
		border-width: 3px;
		border-color: var(--mdt-error);
		padding: calc(var(--mdt-space-2) - 1px) calc(var(--mdt-space-3) - 1px);
	}

	/* The select keeps the room for its arrow when it is invalid: this outranks the padding above. */
	select[aria-invalid='true'] {
		padding-inline-end: calc(2.5rem - 1px);
	}

	/*
		In desktop Safari an empty date field shows a placeholder date in an engine colour of about
		2:1. Each part of the field is drawn from the variables instead, through
		-webkit-text-fill-color, which WebKit paints with.
	*/
	input[type='date']::-webkit-datetime-edit,
	input[type='date']::-webkit-datetime-edit-fields-wrapper,
	input[type='date']::-webkit-datetime-edit-text,
	input[type='date']::-webkit-datetime-edit-month-field,
	input[type='date']::-webkit-datetime-edit-day-field,
	input[type='date']::-webkit-datetime-edit-year-field {
		color: var(--mdt-ink);
		-webkit-text-fill-color: var(--mdt-ink);
	}

	button {
		appearance: none;
	}

	/* The submit button and Cancel sit on one line where they fit and wrap where they do not. */
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--mdt-space-3);
		margin-block-end: var(--mdt-space-3);
	}

	.actions button,
	.actions a.button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-height: 2.75rem;
	}

	/*
		The select is drawn from the variables, with no native appearance, so that the contrast check
		judges what is painted. Its arrow is an SVG beside the text, in the padding that the select
		keeps for it, so that no image sits under the text.
	*/
	.select {
		position: relative;
		max-width: 100%;
	}

	select {
		width: 100%;
		appearance: none;
		padding-inline-end: 2.5rem;
	}

	option {
		background: var(--mdt-field);
		color: var(--mdt-ink);
	}

	.chevron {
		position: absolute;
		inset-inline-end: var(--mdt-space-3);
		top: 50%;
		width: 0.75rem;
		height: 0.5rem;
		margin-block-start: -0.25rem;
		fill: none;
		stroke: var(--mdt-ink);
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
		pointer-events: none;
	}

	/* The ticket's note and the ratios are for a computer's width (card #185), the width at which
	   /years adds its detail. */
	@media (width < 64rem) {
		.computer {
			display: none;
		}
	}

	/* The ratios block: a heading and a list of a label and its figure, the figures right-aligned in
	   tabular figures, on the page colour, in the ink. */
	.ratios {
		margin-block-end: var(--mdt-space-4);
	}

	.ratios h2 {
		margin-block: 0 var(--mdt-space-1);
		font-size: var(--mdt-text-base);
	}

	.ratios dl {
		display: grid;
		grid-template-columns: max-content max-content;
		column-gap: var(--mdt-space-4);
		margin: 0;
	}

	.ratios dt {
		font-weight: 600;
	}

	.ratios dd {
		margin: 0;
		text-align: end;
	}

	/* The figure alone is in tabular figures, so that the digits line up (card #146). */
	.ratios .figure {
		font-variant-numeric: tabular-nums;
	}

	/* The server upper-cases the fare class, so that field shows a capital as it is typed, and what
	   the person sees is what is saved. This changes how the text is drawn, not the value it holds. */
	.code {
		text-transform: uppercase;
	}
</style>
