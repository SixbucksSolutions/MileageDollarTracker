<script lang="ts">
	// The flight form, shared by the add and edit pages. JavaScript is required: the form never
	// submits natively. On submit it checks the fields in the browser, sends the flight through the
	// API with the `save` it is given, and goes on to the flight list when the write is made.
	//
	// The page shows the values it was given, as strings, and a failed submit leaves what the person
	// typed in the fields. The cabin, the fare class and the price can be left blank, and the cabin's
	// blank choice is "Not known"; the API saves each blank one as null. Each field's error shows
	// beside the field, and a message that belongs to no field shows in an alert by the submit
	// button. The submit button is disabled while a request is in flight.
	import { onMount, tick } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { AIRLINE, CURRENCY } from '#lib/deployment.ts';
	import AirportInput from '#lib/components/AirportInput.svelte';
	import { allowCharacters } from '#lib/actions/allow-characters.ts';
	import {
		characterPattern,
		FLIGHT_NUMBER_PATTERN,
		POSITIVE_WHOLE_PATTERN
	} from '#lib/field-characters.ts';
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
	}

	// `errors` and `message` are bindable only so that a test can render the form with them set. A
	// page does not bind them, and the form then keeps its own.
	let {
		values,
		submitLabel,
		save,
		errors = $bindable({}),
		message = $bindable(''),
		currency = CURRENCY
	}: Props = $props();

	let busy = $state(false);
	// The button stays disabled until the page's JavaScript runs, so that a click on the server's
	// markup cannot submit the form natively.
	let ready = $state(false);
	onMount(() => {
		ready = true;
	});

	let form: HTMLFormElement | undefined = $state();

	const submitter = createFlightSubmitter({
		parse: parseFlightForm,
		save: (value) => save(value),
		// The list is read again, so that it shows the flight that was just written.
		onSaved: async () => {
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
		priceCents: 'Optional. In dollars and cents, such as 123.45.',
		flownMiles: 'Optional. A whole number above zero.'
	};

	// Each field's `title` is the text a browser adds to its message when the `pattern` is not met.
	// The browser checks every pattern before the submit event, so a value that fails one is never
	// sent.
	const titles = {
		flightNumber: 'Digits only, a whole number from 1 to 9999.',
		fareClass: 'One letter, such as Y.',
		priceCents: 'Digits, and if there is a point, one or two digits after it, such as 123.45.',
		pqp: 'Digits only, a whole number of zero or more.',
		flownMiles: 'Digits only, a whole number above zero.'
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

	<div class="field">
		<label for="{id}-flownMiles">Flown miles</label>
		<input
			id="{id}-flownMiles"
			name="flownMiles"
			type="text"
			inputmode="numeric"
			pattern={POSITIVE_WHOLE_PATTERN}
			title={titles.flownMiles}
			use:allowCharacters={'digits'}
			autocomplete="off"
			spellcheck="false"
			value={values.flownMiles}
			aria-invalid={errors.flownMiles ? 'true' : undefined}
			aria-describedby={describedBy('flownMiles')}
		/>
		{@render notes('flownMiles')}
	</div>

	<button type="submit" bind:this={submitButton} disabled={busy || !ready}>
		{busy ? 'Saving…' : submitLabel}
	</button>
	{#if message}
		<p class="error" role="alert">{message}</p>
	{/if}
</form>

<style>
	.field {
		margin-block-end: 1rem;
	}

	label {
		display: block;
		font-weight: 600;
	}

	input[type='checkbox'] + label {
		display: inline;
		font-weight: normal;
	}

	small {
		display: block;
	}

	.error {
		color: var(--mdt-error);
	}

	/* The server upper-cases the fare class, so that field shows a capital as it is typed, and what
	   the person sees is what is saved. This changes how the text is drawn, not the value it holds. */
	.code {
		text-transform: uppercase;
	}

	[aria-invalid='true'] {
		border-color: var(--mdt-error);
	}
</style>
