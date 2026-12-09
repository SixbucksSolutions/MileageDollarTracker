import { describe, expect, it } from 'vitest';
import {
	characterPattern,
	filterInsertion,
	filterValue,
	insertFiltered,
	sanitizeValue,
	type CharacterSet,
	type FieldEdit
} from './field-characters.ts';

/** A field holding `value` with the caret at `at`, or the selection from `at` to `to`. */
function field(value: string, at: number = value.length, to: number = at): FieldEdit {
	return { value, selectionStart: at, selectionEnd: to };
}

/** The value and the caret after an insertion, as a string with `|` at the caret. */
function typed(set: CharacterSet, current: FieldEdit, text: string, maxLength?: number): string {
	const edit = insertFiltered(set, current, text, maxLength);
	expect(edit.selectionStart).toBe(edit.selectionEnd);
	return edit.value.slice(0, edit.selectionStart) + '|' + edit.value.slice(edit.selectionStart);
}

describe('digits', () => {
	it('types a digit at the start, the middle and the end', () => {
		expect(typed('digits', field('123', 0), '9')).toBe('9|123');
		expect(typed('digits', field('123', 2), '9')).toBe('129|3');
		expect(typed('digits', field('123', 3), '9')).toBe('1239|');
	});

	it('leaves the value and the caret unchanged for a refused character', () => {
		for (const char of ['a', 'Z', '.', ',', '$', ' ', '-', '+', 'e']) {
			const current = field('123', 1);
			expect(insertFiltered('digits', current, char)).toBe(current);
		}
	});

	it('keeps a selection when the character typed over it is refused', () => {
		const current = field('1234', 1, 3);
		expect(insertFiltered('digits', current, 'x')).toBe(current);
	});

	it('replaces a selection with a digit and puts the caret after it', () => {
		expect(typed('digits', field('1234', 1, 3), '9')).toBe('19|4');
		expect(typed('digits', field('1234', 0, 4), '9')).toBe('9|');
	});

	it('keeps only the digits of a pasted mixed string, caret right after them', () => {
		expect(typed('digits', field('', 0), 'abc123')).toBe('123|');
		expect(typed('digits', field('15', 1), '$1,234.50')).toBe('1123450|5');
		expect(typed('digits', field('78', 1, 2), 'a1b2c3')).toBe('7123|');
	});

	it('drops full-width digits and other non-ASCII digits instead of converting them', () => {
		expect(typed('digits', field('', 0), '１２３')).toBe('|');
		expect(typed('digits', field('', 0), '٣4')).toBe('4|');
	});

	it('cuts a paste to the room left by maxlength', () => {
		expect(typed('digits', field('12', 2), '3456', 4)).toBe('1234|');
		expect(typed('digits', field('12', 1, 2), '3456', 4)).toBe('1345|');
		expect(typed('digits', field('12', 0), 'ab3456', 3)).toBe('3|12');
	});

	it('refuses an insertion when the field is full and nothing is selected', () => {
		const current = field('1234', 2);
		expect(insertFiltered('digits', current, '5', 4)).toBe(current);
	});

	it('does not count a replaced selection against maxlength', () => {
		expect(typed('digits', field('1234', 0, 4), '5678', 4)).toBe('5678|');
	});
});

describe('letters', () => {
	it('types a letter as a capital, at the start, the middle and the end', () => {
		expect(typed('letters', field('BC', 0), 'a')).toBe('A|BC');
		expect(typed('letters', field('AC', 1), 'b')).toBe('AB|C');
		expect(typed('letters', field('AB', 2), 'c')).toBe('ABC|');
	});

	it('keeps a capital as typed', () => {
		expect(typed('letters', field('', 0), 'Q')).toBe('Q|');
	});

	it('leaves the field unchanged for a digit or a symbol', () => {
		for (const char of ['1', '0', '.', '-', ' ', '$']) {
			const current = field('AB', 1);
			expect(insertFiltered('letters', current, char)).toBe(current);
		}
	});

	it('makes a pasted mixed string capitals and drops the rest', () => {
		expect(typed('letters', field('', 0), 'zz a')).toBe('ZZA|');
		expect(typed('letters', field('', 0), 'abc123')).toBe('ABC|');
		expect(typed('letters', field('', 0), 'z z a')).toBe('ZZA|');
		expect(typed('letters', field('XY', 1), 'a1b')).toBe('XAB|Y');
	});

	it('drops non-ASCII letters instead of transliterating them', () => {
		expect(typed('letters', field('', 0), 'é')).toBe('|');
		expect(typed('letters', field('', 0), 'ß')).toBe('|');
		expect(typed('letters', field('', 0), 'ı')).toBe('|');
		expect(typed('letters', field('', 0), 'ａｂｃ')).toBe('|');
		expect(typed('letters', field('', 0), 'aéßıb')).toBe('AB|');
	});

	it('cuts a paste to maxlength after filtering', () => {
		expect(typed('letters', field('', 0), '12 abcdef', 3)).toBe('ABC|');
		expect(typed('letters', field('A', 1), 'bcdef', 3)).toBe('ABC|');
	});

	it('replaces a selection', () => {
		expect(typed('letters', field('ABC', 0, 3), 'xyz', 3)).toBe('XYZ|');
		expect(typed('letters', field('ABC', 1, 2), 'z', 3)).toBe('AZ|C');
	});
});

describe('decimal', () => {
	it('types digits and one point', () => {
		expect(typed('decimal', field('12', 2), '.')).toBe('12.|');
		expect(typed('decimal', field('12', 1), '.')).toBe('1.|2');
		expect(typed('decimal', field('', 0), '.')).toBe('.|');
		expect(typed('decimal', field('12.', 3), '5')).toBe('12.5|');
	});

	it('refuses a second point typed anywhere', () => {
		for (const at of [0, 1, 2, 3, 4]) {
			const current = field('12.5', at);
			expect(insertFiltered('decimal', current, '.')).toBe(current);
		}
	});

	it('allows a point over a selection that holds the old one', () => {
		expect(typed('decimal', field('1.25', 1, 2), '.')).toBe('1.|25');
		expect(typed('decimal', field('1.25', 0, 4), '.')).toBe('.|');
	});

	it('refuses a pasted point when the value already has one', () => {
		expect(typed('decimal', field('1.5', 1), '2.3')).toBe('123|.5');
		expect(typed('decimal', field('1.5', 3), '.')).toBe('1.5|');
	});

	it('keeps only the first point of a pasted string', () => {
		expect(typed('decimal', field('', 0), '1.2.3')).toBe('1.23|');
		expect(typed('decimal', field('', 0), '...')).toBe('.|');
	});

	it('turns a pasted price into digits and a point', () => {
		expect(typed('decimal', field('', 0), '$1,234.50')).toBe('1234.50|');
		expect(typed('decimal', field('', 0), 'USD 99.9')).toBe('99.9|');
	});

	it('refuses letters, signs and an exponent', () => {
		for (const char of ['e', '-', '+', ',', '$', ' ', 'a']) {
			const current = field('1.5', 1);
			expect(insertFiltered('decimal', current, char)).toBe(current);
		}
	});

	it('drops a full-width digit and a full-width point', () => {
		expect(typed('decimal', field('', 0), '１２．５')).toBe('|');
	});

	it('cuts a paste to maxlength', () => {
		expect(typed('decimal', field('1', 1), '23.456', 5)).toBe('123.4|');
	});
});

describe('filterInsertion', () => {
	it('equals the text when the set keeps all of it, so that the browser may insert it', () => {
		expect(filterInsertion('digits', field('12', 1), '345')).toBe('345');
		expect(filterInsertion('letters', field('', 0), 'LAX')).toBe('LAX');
		expect(filterInsertion('decimal', field('12', 2), '.5')).toBe('.5');
	});

	it('differs from the text when the set drops, capitalizes or limits a character', () => {
		expect(filterInsertion('digits', field('', 0), '1a')).toBe('1');
		expect(filterInsertion('letters', field('', 0), 'lax')).toBe('LAX');
		expect(filterInsertion('decimal', field('1.5', 3), '.')).toBe('');
		expect(filterInsertion('decimal', field('', 0), '1.2.3')).toBe('1.23');
	});

	it('does not apply maxlength', () => {
		expect(filterInsertion('digits', field('1234', 4), '56')).toBe('56');
	});
});

describe('filterValue', () => {
	it('filters a whole value for each set', () => {
		expect(filterValue('digits', 'a1,2.3')).toBe('123');
		expect(filterValue('letters', 'a1b é')).toBe('AB');
		expect(filterValue('decimal', '$1,2.3.4')).toBe('12.34');
	});
});

describe('sanitizeValue', () => {
	it('returns a clean value untouched, with the caret where it was', () => {
		expect(sanitizeValue('digits', '1234', 2)).toEqual(field('1234', 2));
	});

	it('keeps the caret after the same characters when earlier ones are dropped', () => {
		expect(sanitizeValue('digits', 'a1b2c', 3)).toEqual(field('12', 1));
		expect(sanitizeValue('digits', 'a1b2c', 5)).toEqual(field('12', 2));
		expect(sanitizeValue('digits', 'a1b2c', 0)).toEqual(field('12', 0));
	});

	it('makes letters capitals and keeps the caret', () => {
		expect(sanitizeValue('letters', 'ab', 1)).toEqual(field('AB', 1));
	});

	it('keeps only the first point, and the caret after the right characters', () => {
		expect(sanitizeValue('decimal', '1.2.3', 4)).toEqual(field('1.23', 3));
		expect(sanitizeValue('decimal', '$1,234.50', 9)).toEqual(field('1234.50', 7));
	});

	it('keeps the point the field had, not the first one, when text with a point is dropped in', () => {
		// 12.5 with 3.4 dropped at the start, the dropped text selected, so the caret is at 3.
		expect(sanitizeValue('decimal', '3.412.5', 3, undefined, '12.5')).toEqual(field('3412.5', 2));
		// The same drop at the end, and in the middle.
		expect(sanitizeValue('decimal', '12.53.4', 7, undefined, '12.5')).toEqual(field('12.534', 6));
		expect(sanitizeValue('decimal', '1.2.5', 4, undefined, '1.5')).toEqual(field('1.25', 3));
		expect(sanitizeValue('decimal', '12.5', 3, undefined, '12.5')).toEqual(field('12.5', 3));
	});

	it('keeps the old point for every small value with text holding a point put in anywhere', () => {
		const strings = (length: number): string[] =>
			length === 0
				? ['']
				: strings(length - 1).flatMap((head) => ['1', '2', '.'].map((char) => head + char));
		const previousValues = [1, 2, 3, 4]
			.flatMap(strings)
			.filter((text) => text.split('.').length === 2);
		const dropped = [1, 2, 3].flatMap(strings).filter((text) => text.includes('.'));
		let cases = 0;
		for (const previous of previousValues) {
			for (const text of dropped) {
				for (let at = 0; at <= previous.length; at++) {
					const value = previous.slice(0, at) + text + previous.slice(at);
					const expected = previous.slice(0, at) + text.replaceAll('.', '') + previous.slice(at);
					const edit = sanitizeValue('decimal', value, at + text.length, undefined, previous);
					expect(edit.value, `${text} put in ${previous} at ${at}`).toBe(expected);
					cases++;
				}
			}
		}
		expect(cases).toBeGreaterThan(5000);
		// The case that a trim of the shared head and tail gets wrong.
		expect(sanitizeValue('decimal', '1.1.', 2, undefined, '1.').value).toBe('11.');
	});

	it('falls back to the first point when previous is stale', () => {
		expect(sanitizeValue('decimal', '3.4', 3, undefined, '12.5').value).toBe('3.4');
		expect(sanitizeValue('decimal', '9.9.', 4, undefined, '9.').value).toBe('9.9');
		expect(sanitizeValue('decimal', '1.2.3', 5, undefined, '7.7').value).toBe('1.23');
	});

	it('keeps the first point when the old one was replaced or there was none', () => {
		expect(sanitizeValue('decimal', '2.2', 3, undefined, '1.5')).toEqual(field('2.2', 3));
		expect(sanitizeValue('decimal', '1.2.3', 5, undefined, '12')).toEqual(field('1.23', 4));
		expect(sanitizeValue('decimal', '1.2.3', 5)).toEqual(field('1.23', 4));
	});

	it('cuts to maxlength and keeps the caret inside the value', () => {
		expect(sanitizeValue('digits', '12345', 5, 3)).toEqual(field('123', 3));
	});
});

describe('characterPattern', () => {
	const cases: [string, string, CharacterSet, number | undefined][] = [
		['digits', '[0-9]*', 'digits', undefined],
		['decimal', '[0-9]*\\.?[0-9]*', 'decimal', undefined],
		['three letters', '[A-Za-z]{3}', 'letters', 3],
		['one letter', '[A-Za-z]{1}', 'letters', 1],
		['any letters', '[A-Za-z]*', 'letters', undefined]
	];

	it.each(cases)(
		'writes %s as a pattern valid under the v flag',
		(_name, pattern, set, exactly) => {
			expect(characterPattern(set, exactly)).toBe(pattern);
			// A browser compiles an HTML pattern as `^(?:pattern)$` with the `v` flag; one that does not
			// compile is silently ignored.
			expect(() => new RegExp(`^(?:${pattern})$`, 'v')).not.toThrow();
		}
	);

	it('matches what the set keeps and refuses what it drops', () => {
		const decimal = new RegExp(`^(?:${characterPattern('decimal')})$`, 'v');
		for (const ok of ['', '1', '123.45', '.5', '12.']) expect(decimal.test(ok)).toBe(true);
		for (const bad of ['1.2.3', '$1', '1,000', 'a', '１']) expect(decimal.test(bad)).toBe(false);
		const code = new RegExp(`^(?:${characterPattern('letters', 3)})$`, 'v');
		expect(code.test('aBc')).toBe(true);
		for (const bad of ['AB', 'ABCD', 'AB1', 'ÉAB']) expect(code.test(bad)).toBe(false);
	});
});
