<script lang="ts">
	// The flight form, shared by the add and edit pages. It is a plain HTML form that posts
	// without JavaScript. The page shows the values it was given, as strings, so that a failed
	// submit can fill the form in again, and shows each field's error beside the field.
	import { AIRLINE, CURRENCY } from '#lib/deployment.ts';
	import { allowCharacters } from '#lib/actions/allow-characters.ts';
	import {
		characterPattern,
		FLIGHT_NUMBER_PATTERN,
		POSITIVE_WHOLE_PATTERN
	} from '#lib/field-characters.ts';
	import { CABINS } from '#lib/flight-form.ts';
	import type { FlightFormErrors, FlightFormField, FlightFormValues } from '#lib/flight-form.ts';

	interface Props {
		values: FlightFormValues;
		errors?: FlightFormErrors;
		submitLabel: string;
		/** The form's `action`; omitted, the form posts to the page it is on. */
		action?: string;
	}

	let { values, errors = {}, submitLabel, action }: Props = $props();

	const id = $props.id();

	const hints: Partial<Record<FlightFormField, string>> = {
		departureDate: 'The date in the departure airport’s local time.',
		flightNumber: 'A whole number from 1 to 9999.',
		priceCents: 'In dollars and cents, such as 123.45.',
		flownMiles: 'Optional. A whole number above zero.'
	};

	// Each field's `title` is the text a browser adds to its message when the `pattern` is not met,
	// which is the only check a form has without JavaScript.
	const titles = {
		airport: 'Three letters, such as AAA.',
		flightNumber: 'Digits only, a whole number from 1 to 9999.',
		fareClass: 'One letter, such as Y.',
		priceCents: 'Digits and at most one point, with at most two digits after it, such as 123.45.',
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

<form method="POST" {action}>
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

	<div class="field">
		<label for="{id}-origin">Origin airport</label>
		<input
			id="{id}-origin"
			name="origin"
			type="text"
			class="code"
			required
			maxlength="3"
			pattern={characterPattern('letters', 3)}
			title={titles.airport}
			use:allowCharacters={'letters'}
			autocomplete="off"
			autocapitalize="characters"
			spellcheck="false"
			placeholder="AAA"
			value={values.origin}
			aria-invalid={errors.origin ? 'true' : undefined}
			aria-describedby={describedBy('origin')}
		/>
		{@render notes('origin')}
	</div>

	<div class="field">
		<label for="{id}-destination">Destination airport</label>
		<input
			id="{id}-destination"
			name="destination"
			type="text"
			class="code"
			required
			maxlength="3"
			pattern={characterPattern('letters', 3)}
			title={titles.airport}
			use:allowCharacters={'letters'}
			autocomplete="off"
			autocapitalize="characters"
			spellcheck="false"
			placeholder="BBB"
			value={values.destination}
			aria-invalid={errors.destination ? 'true' : undefined}
			aria-describedby={describedBy('destination')}
		/>
		{@render notes('destination')}
	</div>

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
			required
			aria-invalid={errors.cabin ? 'true' : undefined}
			aria-describedby={describedBy('cabin')}
		>
			<option value="" selected={values.cabin === ''}>Choose a cabin</option>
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
			required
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
			required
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
			value={CURRENCY}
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

	<button type="submit">{submitLabel}</button>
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
		color: #b00020;
	}

	/* The server upper-cases an airport code and the fare class, so those fields show capitals as
	   they are typed, and what the person sees is what is saved. This changes how the text is drawn, not the value it holds. */
	.code {
		text-transform: uppercase;
	}

	[aria-invalid='true'] {
		border-color: #b00020;
	}
</style>
