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
	let kept = filterCharacters(set, inserted);
	if (set === 'decimal') kept = limitPoints(kept, before.includes('.') || after.includes('.'));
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
 */
export function sanitizeValue(
	set: CharacterSet,
	value: string,
	caret: number,
	maxLength?: number
): FieldEdit {
	let clean = filterValue(set, value);
	let keptBeforeCaret = filterValue(set, value.slice(0, caret)).length;
	if (maxLength !== undefined && maxLength >= 0) {
		clean = clean.slice(0, maxLength);
		keptBeforeCaret = Math.min(keptBeforeCaret, clean.length);
	}
	return { value: clean, selectionStart: keptBeforeCaret, selectionEnd: keptBeforeCaret };
}
