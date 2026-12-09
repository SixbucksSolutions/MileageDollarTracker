// A Svelte action that keeps a text input to one character set, whether the person types, pastes
// or drops. Use it as `use:allowCharacters={'digits'}`.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// The action MUST take the edit itself when the browser lets it cancel the edit (`beforeinput`),
// because then the field never shows a refused character. It MUST also clean the value after any
// `input` event, for the edits the browser does not let it cancel: autofill, some Android keyboards
// and a drop. It MUST NOT touch the field while an IME composition is in progress, and MUST clean
// it when the composition ends. Deleting, undoing and moving the caret MUST be left to the browser.
import type { Action } from 'svelte/action';
import { insertFiltered, sanitizeValue } from '#lib/field-characters.ts';
import type { CharacterSet, FieldEdit } from '#lib/field-characters.ts';

// The edits that put text in the field at the selection, where the text is known beforehand. A drop
// is left out: the browser decides where it lands, and the `input` listener cleans it afterwards.
const INSERTING = new Set([
	'insertText',
	'insertFromPaste',
	'insertReplacementText',
	'insertFromYank'
]);

function maxLengthOf(input: HTMLInputElement): number | undefined {
	return input.maxLength >= 0 ? input.maxLength : undefined;
}

function selectionOf(input: HTMLInputElement): FieldEdit {
	const end = input.value.length;
	return {
		value: input.value,
		selectionStart: input.selectionStart ?? end,
		selectionEnd: input.selectionEnd ?? end
	};
}

// An `InputEvent` carries the kind of edit; a runtime without one, such as Node, gets a plain event.
function inputEvent(inputType: string): Event {
	return typeof InputEvent === 'function'
		? new InputEvent('input', { bubbles: true, inputType })
		: new Event('input', { bubbles: true });
}

function apply(input: HTMLInputElement, edit: FieldEdit): void {
	input.value = edit.value;
	input.setSelectionRange(edit.selectionStart, edit.selectionEnd);
}

export const allowCharacters: Action<HTMLInputElement, CharacterSet> = (input, initial) => {
	let set = initial;

	function onBeforeInput(event: InputEvent): void {
		if (event.isComposing || !event.cancelable || !INSERTING.has(event.inputType)) return;
		const inserted = event.data ?? event.dataTransfer?.getData('text/plain') ?? null;
		if (inserted === null) return;
		event.preventDefault();
		const current = selectionOf(input);
		const edit = insertFiltered(set, current, inserted, maxLengthOf(input));
		if (edit === current) return;
		apply(input, edit);
		// A listener, such as a binding, MUST see the change as it would see a typed one.
		input.dispatchEvent(inputEvent(event.inputType));
	}

	function clean(): void {
		const current = selectionOf(input);
		const edit = sanitizeValue(set, current.value, current.selectionStart, maxLengthOf(input));
		if (edit.value === current.value) return;
		apply(input, edit);
		input.dispatchEvent(inputEvent('insertReplacementText'));
	}

	function onInput(event: Event): void {
		if ((event as InputEvent).isComposing) return;
		clean();
	}

	input.addEventListener('beforeinput', onBeforeInput);
	input.addEventListener('input', onInput);
	input.addEventListener('compositionend', clean);

	return {
		update(next) {
			set = next;
		},
		destroy() {
			input.removeEventListener('beforeinput', onBeforeInput);
			input.removeEventListener('input', onInput);
			input.removeEventListener('compositionend', clean);
		}
	};
};
