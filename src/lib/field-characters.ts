// The characters each flight-form field accepts, and the one place that filters them.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// This file MUST stay free of the DOM, so that the caret logic is unit-testable without a browser.
// The Svelte action in `actions/allow-characters.ts` applies these functions to an input.
//
// A `decimal` field takes digits, at most one point and at most `DECIMAL_PLACES` digits after it.
//
// The sets are ASCII only. A full-width digit such as `１`, an accented letter such as `é` and a
// letter with no ASCII capital, such as `ß` or `ı`, MUST be dropped and MUST NOT be transliterated.
// This matches `parseFlightForm`, which upper-cases `a-z` only.

/** The most digits a `decimal` field takes after its point: cents. */
const DECIMAL_PLACES = 2;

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
			return `[0-9]*(?:\\.[0-9]{1,${DECIMAL_PLACES}})?`;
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
 * Cuts `text`, which has no `.` after its first one, so that no more than `room` digits follow
 * its `.`. Nothing changes when `text` has no `.`. A negative `room` drops the `.` and everything
 * after it, because a point that would leave too many decimals is refused.
 */
function limitDecimals(text: string, room: number): string {
	const point = text.indexOf('.');
	if (point < 0) return text;
	return room < 0 ? text.slice(0, point) : text.slice(0, point + 1 + room);
}

/** The number of digits in `text`. */
function countDigits(text: string): number {
	let count = 0;
	for (const char of text) if (char >= '0' && char <= '9') count++;
	return count;
}

/**
 * The whole of `value` as the set accepts it: other characters dropped, lower-case letters made
 * capitals for `letters`, and for `decimal` only the first `.` kept, with the first
 * `DECIMAL_PLACES` digits after it.
 */
export function filterValue(set: CharacterSet, value: string): string {
	const kept = filterCharacters(set, value);
	return set === 'decimal' ? limitDecimals(limitPoints(kept, false), DECIMAL_PLACES) : kept;
}

/**
 * The text of `inserted` that the set keeps when it goes in at the selection: other characters
 * dropped, lower-case letters made capitals, and for `decimal` no `.` when the rest of the value
 * already has one and only the first `.` otherwise, then cut so that the digits after the point,
 * the value's own and the new ones together, number at most `DECIMAL_PLACES`. Digits that go in
 * before the point are never cut. The first digits of `inserted` are the ones kept, and the field's
 * `maxlength` is not applied.
 *
 * When this equals `inserted`, the browser MAY make the edit itself, which keeps undo, `maxlength`
 * and the caret exactly as they are for any typed text.
 */
export function filterInsertion(set: CharacterSet, current: FieldEdit, inserted: string): string {
	const kept = filterCharacters(set, inserted);
	if (set !== 'decimal') return kept;
	const before = current.value.slice(0, current.selectionStart);
	const after = current.value.slice(current.selectionEnd);
	const point = before.indexOf('.');
	if (point >= 0) {
		// The point is before the insertion, so every inserted digit comes after it.
		const used = countDigits(before.slice(point)) + countDigits(after);
		return limitPoints(kept, true).slice(0, Math.max(0, DECIMAL_PLACES - used));
	}
	// The point is after the insertion, so inserted digits go before it and none is cut.
	if (after.includes('.')) return limitPoints(kept, true);
	// The value has no point, so one in `inserted` is the point, and `after` follows it.
	return limitDecimals(limitPoints(kept, false), DECIMAL_PLACES - countDigits(after));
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
 * `previous` is the last value the field held while it was clean. The text that came in ends at
 * `caret` and is `value.length - previous.length` long, so removing it from `value` is expected to
 * give `previous` back. When it does, the edit is cleaned exactly as `insertFiltered` would have
 * made it had it been a paste at that point, so a drop and a keyboard that cannot be cancelled
 * behave as a paste does: 12.5 with 3.4 dropped at the start becomes 3412.5, not 3.4125, and 12.5
 * with 678 put right after the point becomes 12.65, because the 5 that was there keeps its place.
 *
 * When it does not, as with autofill, a replaced selection or a stale `previous`, the whole value is
 * cleaned: for `decimal`, the first `.` stays and the first `DECIMAL_PLACES` digits after it, and
 * every digit before it. The caret follows the characters before it that were kept.
 */
export function sanitizeValue(
	set: CharacterSet,
	value: string,
	caret: number,
	maxLength?: number,
	previous = ''
): FieldEdit {
	const start = insertionStart(value, previous, caret);
	if (start >= 0) {
		const edit = insertFiltered(
			set,
			{ value: previous, selectionStart: start, selectionEnd: start },
			value.slice(start, caret),
			maxLength
		);
		return {
			value: edit.value,
			selectionStart: edit.selectionStart,
			selectionEnd: edit.selectionEnd
		};
	}
	const point = set === 'decimal' ? value.indexOf('.') : -1;
	let clean = '';
	let keptBeforeCaret = 0;
	let decimals = 0;
	for (let i = 0; i < value.length; i++) {
		let kept = value[i] === '.' && i !== point ? '' : keep(set, value[i]);
		if (point >= 0 && i > point && kept !== '' && ++decimals > DECIMAL_PLACES) kept = '';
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
 * The index in `previous` where the text that ends at `caret` in `value` went in, or -1 when
 * removing that text from `value` does not give `previous` back.
 */
function insertionStart(value: string, previous: string, caret: number): number {
	const start = caret - (value.length - previous.length);
	if (start < 0 || start > caret || value.slice(0, start) + value.slice(caret) !== previous) {
		return -1;
	}
	return start;
}

/** The patterns of the two fields whose range is narrower than their characters. */
export const FLIGHT_NUMBER_PATTERN = '[1-9][0-9]{0,3}';
export const POSITIVE_WHOLE_PATTERN = '[1-9][0-9]*';
