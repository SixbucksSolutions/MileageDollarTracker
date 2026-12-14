<script lang="ts">
	// A labelled airport field that suggests airports as the person types. It holds only the
	// three-letter code, in `value`. The flight form uses it for Origin and Destination (card #46).
	//
	// RFC 2119 keywords; the capitals are load-bearing.
	//
	// The field is a plain text input kept to the letters A to Z by `allowCharacters` and to three of
	// them, so what is typed is a code, or the start of one. The list shows `searchAirports`' matches
	// for those letters: airports whose code starts with them, then those whose city or name has a
	// word that does, so `SF` offers San Francisco and `CHI` offers Chicago. The field MUST NOT take
	// longer text, because it would then hold more than the code. Typing a code by hand MUST always
	// work, and the component MUST NOT change what was typed unless a suggestion is chosen.
	//
	// This is the ARIA combobox pattern with a list popup: `role="combobox"` on the input, naming the
	// `role="listbox"` it controls, and `aria-activedescendant` naming the highlighted `role="option"`
	// while focus stays in the input. Keys and focus follow `airport-combobox.ts`.
	//
	// A suggestion is chosen by a click, which a tap also makes. A pointer pressed on the list MUST
	// NOT move focus out of the field, or the field's blur would close the list before the click:
	// `pointerdown` and `mousedown` are cancelled on the list, and `pressing` keeps the list open
	// until the pointer is released, for a browser that moves focus anyway. The release is heard on
	// `window`, because a mouse released outside the list never reaches it, and `afterRelease`
	// decides what it does: a release on the list leaves the list open for the click that follows
	// it, since `pointerup` comes before `click`. The suggestions have `cursor: pointer` because
	// WebKit on iOS does not send a click to an element that looks unclickable when a listener sits
	// on an ancestor.
	//
	// This component MUST NOT be imported from a layout, so that only the routes that use it carry
	// the airport table, about 120 KB gzipped.
	import { tick } from 'svelte';
	import { allowCharacters } from '#lib/actions/allow-characters.ts';
	import { DEFAULT_SEARCH_LIMIT, searchAirports } from '#lib/airports.ts';
	import {
		afterBlur,
		afterInput,
		afterRelease,
		CLOSED,
		describeAirport,
		isExpanded,
		onKey
	} from '#lib/airport-combobox.ts';
	import type { ComboState } from '#lib/airport-combobox.ts';
	import { characterPattern } from '#lib/field-characters.ts';

	interface Props {
		/** The input's `id`, which the label names. It MUST be unique on the page. */
		id: string;
		/** The name the form submits the code under. */
		name: string;
		/** The label's text. */
		label: string;
		/** The three-letter code, or what has been typed of one. Bind it with `bind:value`. */
		value?: string;
		required?: boolean;
		/** The message to show beside the field. The field is marked invalid while it is not empty. */
		error?: string;
		/** A short hint to show beside the field. */
		hint?: string;
		placeholder?: string;
	}

	let {
		id,
		name,
		label,
		value = $bindable(''),
		required = false,
		error = '',
		hint = '',
		placeholder = 'AAA'
	}: Props = $props();

	const listId = $derived(`${id}-listbox`);
	const optionId = (index: number) => `${id}-option-${index}`;

	let input: HTMLInputElement | undefined = $state();
	let list: HTMLUListElement | undefined = $state();
	let combo: ComboState = $state(CLOSED);
	// True while a pointer is down on the list.
	let pressing = false;
	// Removes the `window` listeners that hear the pointer's release, or is undefined when none is set.
	let stopListening: (() => void) | undefined;

	// The matches for what is in the field, whether or not the list is open, so that the arrow keys
	// can open a closed list. The options are rendered only while the list is showing.
	const matches = $derived(searchAirports(value));
	const expanded = $derived(isExpanded(combo, matches.length));
	// At the search's limit the list is cut, so it says what it shows and not how many match.
	const status = $derived(
		!expanded
			? ''
			: matches.length >= DEFAULT_SEARCH_LIMIT
				? `Showing ${matches.length} airports.`
				: `${matches.length} ${matches.length === 1 ? 'airport matches' : 'airports match'}.`
	);

	$effect(() => () => stopListening?.());

	const describedBy = $derived(
		[hint ? `${id}-hint` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ') || undefined
	);

	function choose(index: number): void {
		const airport = matches[index];
		if (airport === undefined) return;
		value = airport.code;
		// A listener, such as a form's, sees the change as it would see a typed one. The field's own
		// `oninput` reopens the list, so the list is closed after it.
		if (input !== undefined) {
			input.value = airport.code;
			input.dispatchEvent(
				new InputEvent('input', { bubbles: true, inputType: 'insertReplacementText' })
			);
		}
		combo = CLOSED;
		pressing = false;
		// Focus stays in, or returns to, the field, with the caret after the code.
		input?.focus();
		void tick().then(() => input?.setSelectionRange(value.length, value.length));
	}

	function onkeydown(event: KeyboardEvent): void {
		if (event.isComposing) return;
		const outcome = onKey(combo, event.key, matches.length);
		if (outcome.handled) event.preventDefault();
		combo = outcome.state;
		if (outcome.choose !== null) choose(outcome.choose);
	}

	function oninput(): void {
		combo = afterInput();
	}

	function onblur(): void {
		combo = afterBlur(combo, pressing);
	}

	function keepFocus(event: Event): void {
		event.preventDefault();
	}

	function onListAt(x: number, y: number): boolean {
		const at = document.elementFromPoint(x, y);
		return at !== null && (list?.contains(at) ?? false);
	}

	function press(event: Event): void {
		pressing = true;
		keepFocus(event);
		stopListening?.();
		// One release or cancel ends the press, wherever the pointer is when it comes, in the capture
		// phase so that it runs before the click that a release on a suggestion goes on to make.
		const end = (released: PointerEvent) => {
			stopListening?.();
			pressing = false;
			combo = afterRelease(combo, {
				focused: input !== undefined && document.activeElement === input,
				// A touch is captured by the element it began on, so `target` is the suggestion even when
				// the finger slid off the list: the point it ended at says where it ended.
				onList: onListAt(released.clientX, released.clientY),
				cancelled: released.type === 'pointercancel'
			});
		};
		window.addEventListener('pointerup', end, true);
		window.addEventListener('pointercancel', end, true);
		stopListening = () => {
			window.removeEventListener('pointerup', end, true);
			window.removeEventListener('pointercancel', end, true);
			stopListening = undefined;
		};
	}
</script>

<div class="field">
	<label for={id}>{label}</label>
	<div class="combobox">
		<input
			{id}
			{name}
			bind:this={input}
			bind:value
			type="text"
			class="code"
			role="combobox"
			aria-autocomplete="list"
			aria-expanded={expanded}
			aria-controls={listId}
			aria-activedescendant={expanded && combo.highlight >= 0
				? optionId(combo.highlight)
				: undefined}
			aria-invalid={error ? 'true' : undefined}
			aria-describedby={describedBy}
			{required}
			maxlength="3"
			pattern={characterPattern('letters', 3)}
			title="Three letters, such as AAA."
			use:allowCharacters={'letters'}
			autocomplete="off"
			autocapitalize="characters"
			autocorrect="off"
			spellcheck="false"
			{placeholder}
			{oninput}
			{onkeydown}
			{onblur}
		/>
		<ul
			id={listId}
			bind:this={list}
			role="listbox"
			aria-label="{label} suggestions"
			hidden={!expanded}
		>
			{#if expanded}
				{#each matches as airport, index (airport.code)}
					<!--
					Focus stays in the input, so a suggestion is not focusable and takes no key: the input's
					keys choose it, and this click is for a pointer or a tap.
				-->
					<!-- svelte-ignore a11y_click_events_have_key_events -->
					<li
						id={optionId(index)}
						role="option"
						aria-selected={index === combo.highlight}
						class:highlight={index === combo.highlight}
						onpointerdown={press}
						onmousedown={keepFocus}
						onclick={() => choose(index)}
					>
						{describeAirport(airport)}
					</li>
				{/each}
			{/if}
		</ul>
	</div>
	<div id="{id}-status" class="visually-hidden" role="status">{status}</div>
	{#if hint}
		<small id="{id}-hint" class="hint">{hint}</small>
	{/if}
	{#if error}
		<small id="{id}-error" class="error">{error}</small>
	{/if}
</div>

<style>
	/* Every colour is a variable of global.css (AGENTS.md, Look and feel). */
	.field {
		margin-block-end: var(--mdt-space-4);
	}

	/* A label sits above its field. */
	label {
		display: block;
		margin-block-end: var(--mdt-space-1);
		font-weight: 600;
	}

	small {
		display: block;
		margin-block-start: var(--mdt-space-1);
	}

	.hint {
		color: var(--mdt-muted);
	}

	/* An error is marked by more than its colour: a bar beside it, a warning sign before it and bold
	   text. The sign is generated with an empty alternative text. */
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

	.combobox {
		position: relative;
		max-width: 100%;
	}

	/* A font size of 16 pixels or more keeps iOS from zooming the page when the field is focused. */
	input {
		width: 100%;
		font-size: 1rem;
	}

	/* The field holds capitals, as the server upper-cases a code. This changes how the text is
	   drawn, not the value it holds. */
	.code {
		text-transform: uppercase;
	}

	/* The list follows the scheme: the raised surface and the text colour, with a border that is
	   at least 3:1 against the page in both schemes. */
	ul {
		position: absolute;
		inset-inline: 0;
		z-index: 1;
		margin: 0;
		padding: 0;
		list-style: none;
		background: var(--mdt-surface);
		color: var(--mdt-ink);
		border: 2px solid var(--mdt-field-border);
		max-width: 100%;
		/* The list scrolls rather than run under the iOS keyboard. */
		max-height: 50vh;
		overflow-y: auto;
	}

	ul[hidden] {
		display: none;
	}

	/*
		Each suggestion is at least 44 pixels tall, a size a fingertip hits. The bar at its start is
		clear, and the highlighted suggestion's is in the text colour, so that the highlight is shown
		by more than its fill. That colour is at least 3:1 against the list in both schemes, and
		against the highlight's fill in the dark one. In the light scheme no colour is 3:1 against
		both, because the list is white and the fill is dark blue, so there the fill itself is the
		cue, at 8.4:1 against the list.
	*/
	li {
		min-height: 2.75rem;
		box-sizing: border-box;
		padding: 0.5rem 0.75rem;
		border-inline-start: 4px solid transparent;
		display: flex;
		align-items: center;
		cursor: pointer;
		touch-action: manipulation;
		-webkit-tap-highlight-color: transparent;
	}

	li.highlight {
		background: var(--mdt-option-highlight);
		border-inline-start-color: var(--mdt-ink);
		color: var(--mdt-on-option-highlight);
		font-weight: 600;
	}

	li:hover:not(.highlight) {
		background: var(--mdt-hover);
	}

	.visually-hidden {
		position: absolute;
		width: 1px;
		height: 1px;
		margin: -1px;
		padding: 0;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
</style>
