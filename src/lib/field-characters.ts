// The characters each flight-form field accepts, and the one place that filters them.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// This file MUST stay free of the DOM, so that the caret logic is unit-testable without a browser.
// The Svelte action in `actions/allow-characters.ts` applies these functions to an input.
//
// The sets are ASCII only. A full-width digit such as `１`, an accented letter such as `é` and a
// letter with no ASCII capital, such as `ß` or `ı`, MUST be dropped and MUST NOT be transliterated.
// This matches `parseFlightForm`, which upper-cases `a-z` only.

/** The character sets, one per kind of field. */
export type CharacterSet = 'digits' | 'letters' | 'decimal';

/** A text field's contents and selection. The caret is `selectionStart` when both are equal. */
export interface FieldEdit {
	value: string;
	selectionStart: number;
	selectionEnd: number;
}

/**
 * The `pattern` for a field with no JavaScript, written for the `v` flag that browsers compile an
 * HTML `pattern` with. `exactly` is the number of letters a `letters` field needs.
 */
export function characterPattern(set: CharacterSet, exactly?: number): string {
	switch (set) {
		case 'digits':
			return '[0-9]*';
		case 'decimal':
			return '[0-9]*\\.?[0-9]*';
		case 'letters':
			return exactly === undefined ? '[A-Za-z]*' : `[A-Za-z]{${exactly}}`;
	}
}

/** Maps one character to the character the set keeps for it, or `''` when the set refuses it. */
function keep(set: CharacterSet, char: string): string {
	if (char >= '0' && char <= '9') return set === 'letters' ? '' : char;
	if (set === 'decimal' && char === '.') return char;
	if (set === 'letters') {
		if (char >= 'A' && char <= 'Z') return char;
		if (char >= 'a' && char <= 'z') return char.toUpperCase();
	}
	return '';
}

/** Keeps the set's characters of `text`, in order, and drops the rest. */
function filterCharacters(set: CharacterSet, text: string): string {
	let out = '';
	for (const char of text) out += keep(set, char);
	return out;
}

/** Drops every `.` from `text` after the first, or every one when `pointTaken` is true. */
function limitPoints(text: string, pointTaken: boolean): string {
	let seen = pointTaken;
	let out = '';
	for (const char of text) {
		if (char === '.') {
			if (seen) continue;
			seen = true;
		}
		out += char;
	}
	return out;
}

/**
 * The whole of `value` as the set accepts it: other characters dropped, lower-case letters made
 * capitals for `letters`, and only the first `.` kept for `decimal`.
 */
export function filterValue(set: CharacterSet, value: string): string {
	const kept = filterCharacters(set, value);
	return set === 'decimal' ? limitPoints(kept, false) : kept;
}

/**
 * The text of `inserted` that the set keeps when it goes in at the selection: other characters
 * dropped, lower-case letters made capitals, and for `decimal` no `.` when the rest of the value
 * already has one and only the first `.` otherwise. The field's `maxlength` is not applied.
 *
 * When this equals `inserted`, the browser MAY make the edit itself, which keeps undo, `maxlength`
 * and the caret exactly as they are for any typed text.
 */
export function filterInsertion(set: CharacterSet, current: FieldEdit, inserted: string): string {
	const kept = filterCharacters(set, inserted);
	if (set !== 'decimal') return kept;
	const rest =
		current.value.slice(0, current.selectionStart) + current.value.slice(current.selectionEnd);
	return limitPoints(kept, rest.includes('.'));
}

/**
 * The edit that inserting `inserted` at the selection makes, as typing or pasting does: the
 * selection is replaced, and the caret ends right after the inserted text that the set kept.
 *
 * When nothing of `inserted` is kept, the edit is unchanged, selection included, so that typing a
 * refused character does not delete a selected range. `maxLength` is the field's `maxlength`, if it
 * has one; the kept text is cut to fit the room left once the selection is replaced.
 */
export function insertFiltered(
	set: CharacterSet,
	current: FieldEdit,
	inserted: string,
	maxLength?: number
): FieldEdit {
	const before = current.value.slice(0, current.selectionStart);
	const after = current.value.slice(current.selectionEnd);
	let kept = filterInsertion(set, current, inserted);
	if (maxLength !== undefined && maxLength >= 0) {
		kept = kept.slice(0, Math.max(0, maxLength - before.length - after.length));
	}
	if (kept === '') return current;
	const caret = before.length + kept.length;
	return { value: before + kept + after, selectionStart: caret, selectionEnd: caret };
}

/**
 * Cleans a value that already holds refused characters, as when a keyboard, autofill or a drop
 * changed the field without a chance to cancel it. The caret stays after the same kept characters
 * it followed before; `caret` is the caret in `value`, and `maxLength` is as for `insertFiltered`.
 *
 * `previous` is the last value the field held while it was clean. For `decimal`, a `.` that was in
 * it and is still there, outside the text that changed, is the point that stays; without one, the
 * first `.` stays. So 12.5 with 3.4 dropped at the start becomes 3412.5, not 3.4125.
 */
export function sanitizeValue(
	set: CharacterSet,
	value: string,
	caret: number,
	maxLength?: number,
	previous = ''
): FieldEdit {
	const point = set === 'decimal' ? pointToKeep(value, previous) : -1;
	let clean = '';
	let keptBeforeCaret = 0;
	for (let i = 0; i < value.length; i++) {
		const kept = value[i] === '.' && i !== point ? '' : keep(set, value[i]);
		clean += kept;
		if (i < caret) keptBeforeCaret += kept.length;
	}
	if (maxLength !== undefined && maxLength >= 0) {
		clean = clean.slice(0, maxLength);
		keptBeforeCaret = Math.min(keptBeforeCaret, clean.length);
	}
	return { value: clean, selectionStart: keptBeforeCaret, selectionEnd: keptBeforeCaret };
}

/**
 * The index in `value` of the `.` to keep, or -1 when it has none. The text that changed is what
 * lies between the characters `value` shares with `previous` at its start and at its end; a point
 * of `previous` outside that text is the one to keep, and otherwise the first `.` is.
 */
function pointToKeep(value: string, previous: string): number {
	const old = previous.indexOf('.');
	if (old >= 0) {
		let head = 0;
		const shortest = Math.min(value.length, previous.length);
		while (head < shortest && value[head] === previous[head]) head++;
		let tail = 0;
		while (
			tail < shortest - head &&
			value[value.length - 1 - tail] === previous[previous.length - 1 - tail]
		) {
			tail++;
		}
		if (old < head) return value[old] === '.' ? old : value.indexOf('.');
		if (old >= previous.length - tail) {
			const moved = old + value.length - previous.length;
			return value[moved] === '.' ? moved : value.indexOf('.');
		}
	}
	return value.indexOf('.');
}

/** The patterns of the two fields whose range is narrower than their characters. */
export const FLIGHT_NUMBER_PATTERN = '[1-9][0-9]{0,3}';
export const POSITIVE_WHOLE_PATTERN = '[1-9][0-9]*';
