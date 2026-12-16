<script lang="ts">
	// The PQP activity form, shared by the add and edit pages. JavaScript is required: the form never
	// submits natively. On submit it checks the fields in the browser, sends the row through the API
	// with the `save` it is given, and goes on to the activity list when the write is made.
	//
	// The page shows the values it was given, as strings, and a failed submit leaves what the person
	// typed in the fields. Each field's error shows beside the field, and a message that belongs to no
	// field shows in an alert by the submit button. The submit button is disabled while a request is in
	// flight. A Cancel link beside it, drawn as the secondary button, goes back to the list and saves
	// nothing.
	import { onMount, tick } from 'svelte';
	import { goto, invalidate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { pqpActivityPath } from '#lib/api.ts';
	import {
		createActivitySubmitter,
		handleActivitySubmit,
		type ActivityWriteResult
	} from '#lib/activity-client.ts';
	import { parseActivityForm } from '#lib/activity-form.ts';
	import { holdIfLeaving } from '#lib/new-version.ts';
	import type {
		ActivityFormErrors,
		ActivityFormField,
		ActivityFormValue,
		ActivityFormValues
	} from '#lib/activity-form.ts';
	import { MAX_DESCRIPTION_LENGTH } from '#lib/pqp-activity-rules.ts';

	interface Props {
		values: ActivityFormValues;
		submitLabel: string;
		/** Sends the row through the API: `createActivity` or `updateActivity`, with the page's `fetch`. */
		save: (value: ActivityFormValue) => Promise<ActivityWriteResult>;
		/** The errors to show beside the fields. The form sets it after a submit that is refused. */
		errors?: ActivityFormErrors;
		/** The message to show by the submit button. The form sets it after a write that fails. */
		message?: string;
	}

	// `errors` and `message` are bindable only so that a test can render the form with them set. A
	// page does not bind them, and the form then keeps its own.
	let {
		values,
		submitLabel,
		save,
		errors = $bindable({}),
		message = $bindable('')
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

	const submitter = createActivitySubmitter({
		parse: parseActivityForm,
		save: (value) => save(value),
		// The list is read again, so that it shows the row that was just written.
		onSaved: async () => {
			if (gone) {
				// Only the list's read is run again, because it alone fetches this path. The page the
				// person is on now may hold what they have typed, and a load that reran would reset it.
				await invalidate((url) => url.pathname === pqpActivityPath());
				return;
			}
			await goto(resolve('/activity'), { invalidateAll: true });
			// After a deploy the layout starts a full load and cancels this navigation, so the guard
			// MUST stay busy until the new page arrives. See src/lib/new-version.ts.
			await holdIfLeaving();
		},
		onBusyChange: (value) => (busy = value)
	});

	let submitButton: HTMLButtonElement | undefined = $state();

	// The browser's constraint check has run before the submit event. `handleActivitySubmit` stops the
	// browser's own submit, so nothing is ever posted.
	async function submit(event: SubmitEvent) {
		const outcome = await handleActivitySubmit(event, {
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

	const hints: Partial<Record<ActivityFormField, string>> = {
		activityDate: 'The date United posted the activity.',
		description: `Up to ${MAX_DESCRIPTION_LENGTH} characters, such as Seat purchase.`,
		pqp: 'A number other than 0, with at most one decimal place, such as 250 or -12.5.',
		pqf: 'Check this only for a partner flight that earned one.',
		annualRecurring:
			'Comes once a year, such as starter PQP. It counts in full, and is left out of the monthly rate.'
	};

	function describedBy(field: ActivityFormField): string | undefined {
		const ids: string[] = [];
		if (hints[field]) ids.push(`${id}-${field}-hint`);
		if (errors[field]) ids.push(`${id}-${field}-error`);
		return ids.length > 0 ? ids.join(' ') : undefined;
	}
</script>

{#snippet notes(field: ActivityFormField)}
	{#if hints[field]}
		<small id="{id}-{field}-hint" class="hint">{hints[field]}</small>
	{/if}
	{#if errors[field]}
		<small id="{id}-{field}-error" class="error">{errors[field]}</small>
	{/if}
{/snippet}

<!--
	A checkbox inside its label, so that a press anywhere on the line changes it, and its notes below,
	outside the label, so that they describe the box and are not part of its name.
-->
{#snippet checkbox(field: 'pqf' | 'annualRecurring', label: string)}
	<label class="check">
		<input
			id="{id}-{field}"
			name={field}
			type="checkbox"
			checked={values[field] !== ''}
			aria-invalid={errors[field] ? 'true' : undefined}
			aria-describedby={describedBy(field)}
		/>
		<span>{label}</span>
	</label>
	{@render notes(field)}
{/snippet}

<!--
	The method is post, so that a native submit that got through would be answered with a 405, and
	would not put the row in the address.
-->
<form method="post" bind:this={form} onsubmit={submit}>
	{#if Object.keys(errors).length > 0}
		<p class="error" role="alert">Fix the fields marked below, then submit again.</p>
	{/if}

	<div class="field">
		<label for="{id}-activityDate">Activity date</label>
		<input
			id="{id}-activityDate"
			name="activityDate"
			type="date"
			required
			value={values.activityDate}
			aria-invalid={errors.activityDate ? 'true' : undefined}
			aria-describedby={describedBy('activityDate')}
		/>
		{@render notes('activityDate')}
	</div>

	<div class="field">
		<label for="{id}-description">Description</label>
		<input
			id="{id}-description"
			name="description"
			type="text"
			required
			autocomplete="off"
			placeholder="Seat purchase"
			value={values.description}
			aria-invalid={errors.description ? 'true' : undefined}
			aria-describedby={describedBy('description')}
		/>
		{@render notes('description')}
	</div>

	<div class="field">
		<label for="{id}-pqp">PQP</label>
		<input
			id="{id}-pqp"
			name="pqp"
			type="text"
			required
			autocomplete="off"
			spellcheck="false"
			placeholder="250"
			value={values.pqp}
			aria-invalid={errors.pqp ? 'true' : undefined}
			aria-describedby={describedBy('pqp')}
		/>
		{@render notes('pqp')}
	</div>

	<div class="field">
		{@render checkbox('pqf', 'Counted as a Premier qualifying flight (PQF)')}
	</div>

	<!-- The mark's one control (card #153). An unchecked box sends false, which clears a saved mark. -->
	<div class="field">
		{@render checkbox('annualRecurring', 'Annual recurring')}
	</div>

	<div class="actions">
		<button type="submit" bind:this={submitButton} disabled={busy || !ready} class="primary">
			{busy ? 'Saving…' : submitLabel}
		</button>
		<a class="button" href={resolve('/activity')}>Cancel</a>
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

	/* A checkbox's label holds the box and its text on one line, as tall as a text field and no wider
	   than what it holds. */
	label.check {
		display: flex;
		align-items: center;
		width: fit-content;
		min-height: 2.75rem;
		margin: 0;
		font-weight: normal;
	}

	label.check input {
		flex: none;
	}

	/* The label's height already leaves room below its text. */
	label.check + small {
		margin-block-start: 0;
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
</style>
