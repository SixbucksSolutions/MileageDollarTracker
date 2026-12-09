// The keyboard and focus rules of the airport input's suggestion list, kept free of the DOM so that
// they are unit-testable without a browser. `components/AirportInput.svelte` applies them.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// The list follows the ARIA authoring practices' combobox with a list popup and no automatic
// selection: no suggestion is highlighted until the person moves to one, so Enter with nothing
// highlighted MUST be left to the browser (it submits the surrounding form), and Enter with one
// highlighted MUST choose it and MUST NOT submit the form. Nothing here changes the text typed.

/** What the list is doing. `highlight` is an index into the matches, or -1 for none. */
export interface ComboState {
	open: boolean;
	highlight: number;
}

/** What a key press asks the component to do. */
export interface KeyOutcome {
	state: ComboState;
	/** Whether the component MUST call `preventDefault`, so that the browser does not also act on the key. */
	handled: boolean;
	/** The index of the match to choose, or null. */
	choose: number | null;
}

export const CLOSED: ComboState = { open: false, highlight: -1 };

/** Whether the list is showing: it is open and has something to show. */
export function isExpanded(state: ComboState, count: number): boolean {
	return state.open && count > 0;
}

/** The state after the person typed: the list opens, with nothing highlighted. */
export function afterInput(): ComboState {
	return { open: true, highlight: -1 };
}

/**
 * The state after the field lost focus. The list closes, except while a pointer is held down on a
 * suggestion (`pressing`), because closing it then would remove the suggestion before the click
 * that chooses it.
 */
export function afterBlur(state: ComboState, pressing: boolean): ComboState {
	return pressing ? state : CLOSED;
}

/** Where a pointer that was pressed on a suggestion ended. */
export interface Release {
	/** Whether the field has focus when the pointer ends. */
	focused: boolean;
	/** Whether the pointer ended on the list. */
	onList: boolean;
	/** Whether the browser took the pointer away, as when a scroll begins, instead of releasing it. */
	cancelled: boolean;
}

/**
 * The state after a pointer pressed on a suggestion is released or cancelled. A release on the list
 * leaves it open, because `pointerup` comes before the `click` that chooses a suggestion, and
 * closing the list then would lose the click. A pointer the browser cancels, as when a drag on the
 * list begins to scroll it, leaves the list open too while the field has focus. When the field has
 * lost focus, the blur that was held back has no click left to wait for, so the list closes after a
 * cancel and after a release outside the list.
 */
export function afterRelease(state: ComboState, end: Release): ComboState {
	if (!end.focused && (end.cancelled || !end.onList)) return CLOSED;
	return state;
}

/**
 * The outcome of `key` (a `KeyboardEvent.key`) with `count` matches. A key not listed here is left
 * to the browser, so typing, deleting and moving the caret are never taken over.
 */
export function onKey(state: ComboState, key: string, count: number): KeyOutcome {
	const expanded = isExpanded(state, count);
	const unhandled: KeyOutcome = { state, handled: false, choose: null };
	switch (key) {
		case 'ArrowDown':
			if (count === 0) return unhandled;
			if (!expanded) return { state: { open: true, highlight: 0 }, handled: true, choose: null };
			return {
				state: { open: true, highlight: (state.highlight + 1) % count },
				handled: true,
				choose: null
			};
		case 'ArrowUp':
			if (count === 0) return unhandled;
			if (!expanded) {
				return { state: { open: true, highlight: count - 1 }, handled: true, choose: null };
			}
			return {
				state: { open: true, highlight: state.highlight <= 0 ? count - 1 : state.highlight - 1 },
				handled: true,
				choose: null
			};
		case 'Enter':
			// With nothing highlighted, Enter is the form's: it MUST NOT be taken.
			if (!expanded || state.highlight < 0 || state.highlight >= count) return unhandled;
			return { state: CLOSED, handled: true, choose: state.highlight };
		case 'Escape':
			// A closed list leaves Escape to whatever else listens for it, such as a dialog.
			return expanded ? { state: CLOSED, handled: true, choose: null } : unhandled;
		case 'Tab':
			// Tab moves on, and MUST NOT choose the highlighted suggestion.
			return { state: CLOSED, handled: false, choose: null };
		default:
			return unhandled;
	}
}

/** The text of a suggestion, such as `SFO San Francisco International, San Francisco, US`. */
export function describeAirport(airport: {
	code: string;
	name: string;
	municipality: string;
	country: string;
}): string {
	const place = [airport.name, airport.municipality, airport.country].filter((part) => part !== '');
	return `${airport.code} ${place.join(', ')}`;
}
