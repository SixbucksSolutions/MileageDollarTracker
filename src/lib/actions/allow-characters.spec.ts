// No DOM library is installed, so this spec drives the action with a small stand-in for an input
// that has the parts the action uses: a value, a selection, `maxLength` and events. It checks the
// action's wiring, which is real, and not a browser's behavior, which is not in Node.
import { describe, expect, it } from 'vitest';
import { allowCharacters } from './allow-characters.ts';
import type { CharacterSet } from '#lib/field-characters.ts';

class FakeInput extends EventTarget {
	value = '';
	selectionStart: number | null = 0;
	selectionEnd: number | null = 0;
	maxLength = -1;
	inputs = 0;

	constructor() {
		super();
		this.addEventListener('input', () => (this.inputs += 1));
	}

	setSelectionRange(start: number, end: number): void {
		this.selectionStart = start;
		this.selectionEnd = end;
	}

	/** Puts `value` in the field with the selection from `at` to `to`. */
	set(value: string, at: number = value.length, to: number = at): void {
		this.value = value;
		this.setSelectionRange(at, to);
	}

	/** The value with `|` at the caret. */
	get shown(): string {
		const at = this.selectionStart ?? 0;
		return this.value.slice(0, at) + '|' + this.value.slice(at);
	}
}

interface Fire {
	inputType?: string;
	data?: string | null;
	pasted?: string;
	isComposing?: boolean;
	cancelable?: boolean;
}

function mount(set: CharacterSet) {
	const input = new FakeInput();
	const action = allowCharacters(input as unknown as HTMLInputElement, set);
	if (!action) throw new Error('The action returned nothing.');

	/** Sends a `beforeinput`, and applies the browser's default edit when it is not cancelled. */
	function beforeInput(fire: Fire): boolean {
		const event = Object.assign(new Event('beforeinput', { cancelable: fire.cancelable ?? true }), {
			inputType: fire.inputType ?? 'insertText',
			data: fire.data ?? null,
			isComposing: fire.isComposing ?? false,
			dataTransfer: fire.pasted === undefined ? null : { getData: () => fire.pasted }
		});
		input.dispatchEvent(event);
		if (!event.defaultPrevented) {
			// What a browser does by default: insert the text, then fire `input`.
			const text = fire.data ?? fire.pasted ?? '';
			const start = input.selectionStart ?? 0;
			const end = input.selectionEnd ?? 0;
			input.set(input.value.slice(0, start) + text + input.value.slice(end), start + text.length);
			input.dispatchEvent(
				Object.assign(new Event('input'), { isComposing: fire.isComposing ?? false })
			);
		}
		return event.defaultPrevented;
	}

	return { input, action, beforeInput };
}

describe('allowCharacters', () => {
	it('takes a typed allowed character itself and tells listeners with an input event', () => {
		const { input, beforeInput } = mount('digits');
		input.set('12', 1);
		expect(beforeInput({ data: '9' })).toBe(true);
		expect(input.shown).toBe('19|2');
		expect(input.inputs).toBe(1);
	});

	it('cancels a typed refused character and changes nothing', () => {
		const { input, beforeInput } = mount('digits');
		input.set('1234', 1, 3);
		expect(beforeInput({ data: 'a' })).toBe(true);
		expect(input.value).toBe('1234');
		expect([input.selectionStart, input.selectionEnd]).toEqual([1, 3]);
		expect(input.inputs).toBe(0);
	});

	it('filters a paste from its text and keeps the caret after it', () => {
		const { input, beforeInput } = mount('decimal');
		input.set('', 0);
		beforeInput({ inputType: 'insertFromPaste', pasted: '$1,234.50' });
		expect(input.shown).toBe('1234.50|');
		input.set('', 0);
		beforeInput({ inputType: 'insertFromPaste', pasted: '1.2.3' });
		expect(input.shown).toBe('1.23|');
	});

	it('makes typed lower-case letters capitals in the value', () => {
		const { input, beforeInput } = mount('letters');
		input.set('', 0);
		beforeInput({ data: 'a' });
		beforeInput({ data: 'b' });
		expect(input.value).toBe('AB');
	});

	it('cuts a paste to the field’s maxlength', () => {
		const { input, beforeInput } = mount('digits');
		input.maxLength = 4;
		input.set('12', 2);
		beforeInput({ inputType: 'insertFromPaste', pasted: '98765' });
		expect(input.shown).toBe('1298|');
	});

	it('leaves deleting, undoing and a line break to the browser', () => {
		const { input, beforeInput } = mount('digits');
		input.set('123', 3);
		for (const inputType of [
			'deleteContentBackward',
			'deleteByCut',
			'historyUndo',
			'historyRedo',
			'insertLineBreak',
			'insertFromDrop'
		]) {
			expect(beforeInput({ inputType, data: 'a' })).toBe(false);
		}
	});

	it('does not cancel an edit the browser says is not cancelable', () => {
		const { input, beforeInput } = mount('digits');
		input.set('', 0);
		expect(beforeInput({ data: 'a', cancelable: false })).toBe(false);
		// The `input` listener then cleans the value the browser wrote.
		expect(input.shown).toBe('|');
	});

	it('does not touch the field while a composition is in progress', () => {
		const { input, beforeInput } = mount('letters');
		input.set('', 0);
		expect(beforeInput({ inputType: 'insertCompositionText', data: 'に', isComposing: true })).toBe(
			false
		);
		expect(input.value).toBe('に');
	});

	it('cleans the value when the composition ends, caret after the kept characters', () => {
		const { input, beforeInput } = mount('letters');
		input.set('', 0);
		beforeInput({ inputType: 'insertCompositionText', data: 'aにb', isComposing: true });
		input.dispatchEvent(new Event('compositionend'));
		expect(input.shown).toBe('AB|');
	});

	it('cleans a value written without a cancelable edit, as autofill does', () => {
		const { input } = mount('digits');
		input.set('ab1c2', 3);
		input.dispatchEvent(new Event('input'));
		expect(input.shown).toBe('1|2');
		expect(input.inputs).toBe(2);
	});

	it('stops listening when destroyed, and follows an updated set', () => {
		const { input, action, beforeInput } = mount('digits');
		input.set('', 0);
		action.update?.('letters');
		beforeInput({ data: 'q' });
		expect(input.value).toBe('Q');
		action.destroy?.();
		expect(beforeInput({ data: '7' })).toBe(false);
		expect(input.value).toBe('Q7');
	});
});
