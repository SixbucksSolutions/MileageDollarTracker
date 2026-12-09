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

function mount(set: CharacterSet, initial = '') {
	const input = new FakeInput();
	input.set(initial);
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
			const start = input.selectionStart ?? 0;
			const end = input.selectionEnd ?? 0;
			let text = fire.data ?? fire.pasted ?? '';
			// A browser cuts the insertion to `maxlength`.
			if (input.maxLength >= 0) {
				text = text.slice(0, Math.max(0, input.maxLength - (input.value.length - (end - start))));
			}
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
	it('leaves text that needs no filtering to the browser, which keeps undo', () => {
		const { input, beforeInput } = mount('digits');
		input.set('12', 1);
		expect(beforeInput({ data: '9' })).toBe(false);
		expect(input.shown).toBe('19|2');
		// Only the browser's own `input` event; the action added none.
		expect(input.inputs).toBe(1);
	});

	it('leaves a clean paste to the browser, which cuts it to maxlength', () => {
		const { input, beforeInput } = mount('digits');
		input.maxLength = 4;
		input.set('12', 2);
		expect(beforeInput({ inputType: 'insertFromPaste', pasted: '98765' })).toBe(false);
		expect(input.shown).toBe('1298|');
	});

	it('leaves a point to the browser when the value has none, and takes a second one', () => {
		const { input, beforeInput } = mount('decimal');
		input.set('12', 2);
		expect(beforeInput({ data: '.' })).toBe(false);
		expect(input.shown).toBe('12.|');
		expect(beforeInput({ data: '.' })).toBe(true);
		expect(input.shown).toBe('12.|');
	});

	it('takes over an edit that needs filtering, and tells listeners with an input event', () => {
		const { input, beforeInput } = mount('letters');
		input.set('LA', 2);
		expect(beforeInput({ data: 'x' })).toBe(true);
		expect(input.shown).toBe('LAX|');
		expect(input.inputs).toBe(1);
	});

	it('does not take over a replacement such as a keyboard suggestion', () => {
		const { input, beforeInput } = mount('letters');
		input.set('LA', 2);
		// The action MUST NOT insert the suggestion at the caret, because on an input the browser
		// gives no range for the word it replaces. The `input` listener cleans the result instead,
		// which a stand-in that only inserts at the caret cannot show, so this asserts the event alone.
		expect(beforeInput({ inputType: 'insertReplacementText', data: 'lax' })).toBe(false);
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

	it('cancels a third decimal typed, and leaves the value and the caret as they were', () => {
		const { input, beforeInput } = mount('decimal');
		input.set('', 0);
		for (const char of '123.45') expect(beforeInput({ data: char })).toBe(false);
		expect(input.shown).toBe('123.45|');
		const inputs = input.inputs;
		expect(beforeInput({ data: '3' })).toBe(true);
		expect(beforeInput({ data: '3' })).toBe(true);
		expect(input.shown).toBe('123.45|');
		// A third decimal typed in the middle of the decimals is refused too.
		input.set('123.45', 5);
		expect(beforeInput({ data: '9' })).toBe(true);
		expect(input.shown).toBe('123.4|5');
		expect(input.inputs).toBe(inputs);
	});

	it('leaves a digit typed before the point to the browser when two decimals follow', () => {
		const { input, beforeInput } = mount('decimal');
		input.set('12.34', 0);
		expect(beforeInput({ data: '9' })).toBe(false);
		expect(input.shown).toBe('9|12.34');
		expect(input.inputs).toBe(1);
	});

	it('keeps what fits of a long decimal pasted, and the caret after it', () => {
		const { input, beforeInput } = mount('decimal');
		input.set('', 0);
		expect(beforeInput({ inputType: 'insertFromPaste', pasted: '1234.567' })).toBe(true);
		expect(input.shown).toBe('1234.56|');
		input.set('12.5', 4);
		expect(beforeInput({ inputType: 'insertFromPaste', pasted: '678' })).toBe(true);
		expect(input.shown).toBe('12.56|');
	});

	it('cleans a long decimal that was dropped in, keeping the digits nearest the point', () => {
		const { input } = mount('decimal', '12.5');
		// Chrome leaves the dropped text selected: here `678` dropped at the end.
		input.set('12.5678', 4, 7);
		input.dispatchEvent(new Event('input'));
		expect(input.value).toBe('12.56');
		expect(input.shown).toBe('12.56|');
		// A drop in front of the point keeps every digit before it.
		input.set('78.912.56', 0, 4);
		input.dispatchEvent(new Event('input'));
		expect(input.shown).toBe('789|12.56');
	});

	it('gives a drop the value of a paste, and refuses a digit a keyboard inserted between decimals', () => {
		const { input } = mount('decimal', '12.5');
		// Chrome leaves the dropped text selected: here `678` dropped right after the point.
		input.set('12.6785', 3, 6);
		input.dispatchEvent(new Event('input'));
		expect(input.shown).toBe('12.6|5');
		// A keyboard whose insertText cannot be cancelled typed 6 between the 4 and the 5.
		const second = mount('decimal', '12.45').input;
		second.set('12.465', 5);
		second.dispatchEvent(new Event('input'));
		expect(second.shown).toBe('12.4|5');
	});

	it('trims a value of three decimals that was in the field when the action started', () => {
		const { input } = mount('decimal', '123.4533');
		expect(input.value).toBe('123.45');
		expect(input.inputs).toBe(1);
	});

	it('makes typed lower-case letters capitals in the value', () => {
		const { input, beforeInput } = mount('letters');
		input.set('', 0);
		beforeInput({ data: 'a' });
		beforeInput({ data: 'b' });
		expect(input.value).toBe('AB');
	});

	it('cuts a paste that needs filtering to the field’s maxlength', () => {
		const { input, beforeInput } = mount('digits');
		input.maxLength = 4;
		input.set('12', 2);
		expect(beforeInput({ inputType: 'insertFromPaste', pasted: '9x8y765' })).toBe(true);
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

	it('keeps the old point and puts the caret after a drop that was cleaned', () => {
		const { input } = mount('decimal', '12.5');
		// Chrome leaves the dropped text selected: here `3.4` dropped at the start.
		input.set('3.412.5', 0, 3);
		input.dispatchEvent(new Event('input'));
		expect(input.value).toBe('3412.5');
		expect(input.shown).toBe('34|12.5');
	});

	it('cleans text that was already in the field when the action started', () => {
		const { input } = mount('digits', 'a12');
		expect(input.value).toBe('12');
		expect(input.inputs).toBe(1);
		expect(mount('digits', '12').input.inputs).toBe(0);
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
