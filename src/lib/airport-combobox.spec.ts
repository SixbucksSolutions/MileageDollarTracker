import { describe, expect, it } from 'vitest';
import {
	afterBlur,
	afterInput,
	afterRelease,
	CLOSED,
	describeAirport,
	isExpanded,
	onKey,
	type ComboState
} from './airport-combobox.ts';
import { searchAirports } from './airports.ts';

const open = (highlight: number): ComboState => ({ open: true, highlight });

describe('the suggestions for what is typed', () => {
	it('offers San Francisco for SF, and its code is SFO', () => {
		const matches = searchAirports('SF');
		const sfo = matches.find((airport) => airport.code === 'SFO');
		expect(sfo).toBeDefined();
		expect(describeAirport(sfo!)).toBe(
			'SFO San Francisco International Airport, San Francisco, US'
		);
	});

	it('finds a city by its first three letters, which the field can hold', () => {
		expect(searchAirports('chi').map((a) => a.code)).toEqual(
			expect.arrayContaining(['ORD', 'MDW'])
		);
	});

	it('is case-insensitive and offers nothing for a code that matches nothing', () => {
		expect(searchAirports('sfo')[0].code).toBe('SFO');
		expect(searchAirports('ZZZ')).toEqual([]);
		expect(searchAirports('')).toEqual([]);
	});

	it('leaves out an empty city', () => {
		expect(
			describeAirport({ code: 'AAA', name: 'Test Field', municipality: '', country: 'US' })
		).toBe('AAA Test Field, US');
	});
});

describe('opening and closing the list', () => {
	it('opens on input, with nothing highlighted', () => {
		expect(afterInput()).toEqual({ open: true, highlight: -1 });
	});

	it('shows the list only when it is open and has a match', () => {
		expect(isExpanded(open(-1), 3)).toBe(true);
		expect(isExpanded(open(-1), 0)).toBe(false);
		expect(isExpanded(CLOSED, 3)).toBe(false);
	});

	it('closes on blur', () => {
		expect(afterBlur(open(1), false)).toEqual(CLOSED);
	});

	it('stays open on blur while a pointer is down on a suggestion, so that the click lands', () => {
		const state = open(-1);
		expect(afterBlur(state, true)).toBe(state);
	});
});

describe('the end of a press on a suggestion', () => {
	const state = open(1);

	it('leaves the list open for the click when the pointer is released on the list, focused or not', () => {
		for (const focused of [true, false]) {
			expect(afterRelease(state, { focused, onList: true, cancelled: false })).toBe(state);
		}
	});

	it('closes the list when the pointer is released outside it and the field has lost focus', () => {
		expect(afterRelease(state, { focused: false, onList: false, cancelled: false })).toEqual(
			CLOSED
		);
	});

	it('keeps the list open when the pointer is released outside it and the field still has focus', () => {
		expect(afterRelease(state, { focused: true, onList: false, cancelled: false })).toBe(state);
	});

	it('keeps the list open when the browser cancels the pointer while the field has focus, as a scroll does', () => {
		for (const onList of [true, false]) {
			expect(afterRelease(state, { focused: true, onList, cancelled: true })).toBe(state);
		}
	});

	it('closes the list when the browser cancels the pointer and the field has lost focus', () => {
		for (const onList of [true, false]) {
			expect(afterRelease(state, { focused: false, onList, cancelled: true })).toEqual(CLOSED);
		}
	});
});

describe('the keys', () => {
	it('moves down from nothing to the first suggestion, and takes the key', () => {
		const out = onKey(open(-1), 'ArrowDown', 3);
		expect(out).toEqual({ state: open(0), handled: true, choose: null });
	});

	it('moves down, and wraps from the last to the first', () => {
		expect(onKey(open(0), 'ArrowDown', 3).state.highlight).toBe(1);
		expect(onKey(open(2), 'ArrowDown', 3).state.highlight).toBe(0);
	});

	it('moves up, and wraps from the first, or from nothing, to the last', () => {
		expect(onKey(open(2), 'ArrowUp', 3).state.highlight).toBe(1);
		expect(onKey(open(0), 'ArrowUp', 3).state.highlight).toBe(2);
		expect(onKey(open(-1), 'ArrowUp', 3).state.highlight).toBe(2);
	});

	it('opens a closed list with the first suggestion for Down and the last for Up', () => {
		expect(onKey(CLOSED, 'ArrowDown', 3).state).toEqual(open(0));
		expect(onKey(CLOSED, 'ArrowUp', 3).state).toEqual(open(2));
	});

	it('leaves the arrows to the browser when there is nothing to show', () => {
		for (const key of ['ArrowDown', 'ArrowUp']) {
			const out = onKey(open(-1), key, 0);
			expect(out.handled).toBe(false);
			expect(out.choose).toBeNull();
		}
	});

	it('chooses the highlighted suggestion on Enter, takes the key so that the form is not submitted, and closes', () => {
		expect(onKey(open(1), 'Enter', 3)).toEqual({ state: CLOSED, handled: true, choose: 1 });
	});

	it('leaves Enter to the form when nothing is highlighted or the list is closed', () => {
		expect(onKey(open(-1), 'Enter', 3)).toEqual({ state: open(-1), handled: false, choose: null });
		expect(onKey(CLOSED, 'Enter', 3).handled).toBe(false);
		expect(onKey({ open: true, highlight: 5 }, 'Enter', 3).handled).toBe(false);
	});

	it('closes on Escape, taking the key, and keeps what was typed because it holds no text', () => {
		expect(onKey(open(1), 'Escape', 3)).toEqual({ state: CLOSED, handled: true, choose: null });
	});

	it('leaves Escape to a surrounding dialog when the list is closed', () => {
		expect(onKey(CLOSED, 'Escape', 3).handled).toBe(false);
	});

	it('closes on Tab without choosing, and lets focus move on', () => {
		expect(onKey(open(1), 'Tab', 3)).toEqual({ state: CLOSED, handled: false, choose: null });
	});

	it('leaves typing, deleting and the caret keys alone', () => {
		for (const key of ['a', 'S', 'Backspace', 'Delete', 'ArrowLeft', 'ArrowRight', 'Home', 'End']) {
			const state = open(1);
			expect(onKey(state, key, 3)).toEqual({ state, handled: false, choose: null });
		}
	});
});
