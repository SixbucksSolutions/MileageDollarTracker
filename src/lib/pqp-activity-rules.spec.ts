import { describe, expect, it } from 'vitest';
import {
	checkActivityDate,
	checkDescription,
	checkPqf,
	checkPqp,
	checkPqpActivity,
	MAX_DESCRIPTION_LENGTH,
	MAX_PQP_TENTHS,
	PQP_ACTIVITY_MESSAGES as M,
	PQP_TENTHS_PER_PQP,
	pqpFromTenths,
	pqpToTenths
} from './pqp-activity-rules.ts';

// Every value is fictional.

describe('the conversion between PQP and tenths', () => {
	it('stores ten tenths in one PQP', () => {
		expect(PQP_TENTHS_PER_PQP).toBe(10);
	});

	it.each([
		[12.5, 125],
		[-12.5, -125],
		[250, 2500],
		[0.1, 1],
		[-0.1, -1],
		[12.3, 123],
		[1234.9, 12349],
		[0, 0],
		[-0, 0]
	])('turns %d PQP into %d tenths and back', (pqp, tenths) => {
		expect(Object.is(pqpToTenths(pqp), tenths)).toBe(true);
		expect(pqpFromTenths(tenths)).toBe(pqp === 0 ? 0 : pqp);
	});

	it.each([
		['two decimal places', 12.25],
		['a sum that is not exactly one decimal place', 0.1 + 0.2],
		['NaN', Number.NaN],
		['Infinity', Number.POSITIVE_INFINITY],
		['too many tenths', MAX_PQP_TENTHS]
	])('refuses %s', (_name, pqp) => {
		expect(pqpToTenths(pqp)).toBeNull();
	});

	it('adds tenths exactly where floats would not', () => {
		const tenths = [1, 2].map((pqp) => pqpToTenths(pqp / 10) as number);
		expect(pqpFromTenths(tenths[0] + tenths[1])).toBe(0.3);
	});
});

describe('checkActivityDate', () => {
	it('accepts a real date, trimmed', () => {
		expect(checkActivityDate(' 2099-01-01 ')).toEqual({ value: '2099-01-01' });
		expect(checkActivityDate('2096-02-29')).toEqual({ value: '2096-02-29' });
	});

	it.each(['', '2099-02-29', '2099-13-01', '2099-1-01', '01/01/2099', '0999-01-01'])(
		'refuses %j',
		(raw) => {
			expect(checkActivityDate(raw)).toEqual({ error: M.activityDate });
		}
	);
});

describe('checkDescription', () => {
	it('trims the description', () => {
		expect(checkDescription('  Fictional seat purchase  ')).toEqual({
			value: 'Fictional seat purchase'
		});
	});

	it('accepts exactly the most characters, counted in code points', () => {
		const emoji = '\u{1F6EB}'.repeat(MAX_DESCRIPTION_LENGTH);
		expect(checkDescription(emoji)).toEqual({ value: emoji });
		expect(checkDescription('é'.repeat(MAX_DESCRIPTION_LENGTH))).toHaveProperty('value');
	});

	it('refuses one character more than the most', () => {
		expect(checkDescription('x'.repeat(MAX_DESCRIPTION_LENGTH + 1))).toEqual({
			error: M.descriptionTooLong
		});
	});

	it('counts after trimming', () => {
		expect(checkDescription(` ${'x'.repeat(MAX_DESCRIPTION_LENGTH)} `)).toHaveProperty('value');
	});

	it.each([
		['missing', null],
		['empty', ''],
		['only spaces', '   ']
	])('refuses a description that is %s', (_name, raw) => {
		expect(checkDescription(raw)).toEqual({ error: M.descriptionEmpty });
	});

	it.each([
		['a tab', 'Fictional\tpurchase'],
		['a line break', 'Fictional\npurchase'],
		['a NUL', 'Fictional\0purchase'],
		['a DEL', 'Fictional\u007fpurchase'],
		['a line separator', 'Fictional purchase'],
		['a lone surrogate', 'Fictional \ud800 purchase']
	])('refuses %s', (_name, raw) => {
		expect(checkDescription(raw)).toEqual({ error: M.descriptionCharacters });
	});
});

describe('checkPqp', () => {
	it.each([
		[250, 2500],
		[-12.5, -125],
		[0.1, 1],
		[-0.1, -1]
	])('accepts %d as %d tenths', (pqp, tenths) => {
		expect(checkPqp(pqp)).toEqual({ value: tenths });
	});

	it('refuses a missing PQP', () => {
		expect(checkPqp(null)).toEqual({ error: M.pqpEmpty });
	});

	it.each([0, -0])('refuses %d', (pqp) => {
		expect(checkPqp(pqp)).toEqual({ error: M.pqpZero });
	});

	it.each([12.25, -0.05, Number.NaN, Number.POSITIVE_INFINITY])('refuses %d', (pqp) => {
		expect(checkPqp(pqp)).toEqual({ error: M.pqp });
	});

	it('refuses a PQP whose tenths a number cannot hold exactly', () => {
		expect(checkPqp(MAX_PQP_TENTHS)).toEqual({ error: M.pqpTooLarge });
		expect(checkPqp(-MAX_PQP_TENTHS)).toEqual({ error: M.pqpTooLarge });
	});

	it('accepts the largest whole PQP whose tenths are exact', () => {
		const pqp = Math.floor(MAX_PQP_TENTHS / 10);
		expect(checkPqp(pqp)).toEqual({ value: pqp * 10 });
	});
});

describe('checkPqf', () => {
	it.each([
		[null, false],
		[false, false],
		[0, false],
		[true, true],
		[1, true]
	])('reads %j as %j', (raw, pqf) => {
		expect(checkPqf(raw)).toEqual({ value: pqf });
	});

	it.each([2, -1, 0.5, Number.NaN])('refuses %d', (raw) => {
		expect(checkPqf(raw)).toEqual({ error: M.pqf });
	});
});

describe('checkPqpActivity', () => {
	it('returns the canonical fields, with the PQP in tenths', () => {
		expect(
			checkPqpActivity({
				activityDate: ' 2099-01-01',
				description: ' Fictional partner flight SFO-NRT ',
				pqp: 312.5,
				pqf: 1
			})
		).toEqual({
			ok: true,
			value: {
				activityDate: '2099-01-01',
				description: 'Fictional partner flight SFO-NRT',
				pqpTenths: 3125,
				pqf: true
			}
		});
	});

	it('defaults the PQF to none', () => {
		const checked = checkPqpActivity({
			activityDate: '2099-01-01',
			description: 'Fictional seat purchase',
			pqp: -40,
			pqf: null
		});
		expect(checked).toMatchObject({ ok: true, value: { pqpTenths: -400, pqf: false } });
	});

	it('gives one message for every field that failed', () => {
		expect(
			checkPqpActivity({ activityDate: '2099-02-30', description: '', pqp: 0, pqf: 2 })
		).toEqual({
			ok: false,
			errors: {
				activityDate: M.activityDate,
				description: M.descriptionEmpty,
				pqp: M.pqpZero,
				pqf: M.pqf
			}
		});
	});

	it('names only the field that failed', () => {
		expect(
			checkPqpActivity({
				activityDate: '2099-01-01',
				description: 'Fictional seat purchase',
				pqp: 1.25,
				pqf: false
			})
		).toEqual({ ok: false, errors: { pqp: M.pqp } });
	});
});

describe('every message', () => {
	it('starts with a capital and ends with a full stop', () => {
		for (const message of Object.values(M)) expect(message).toMatch(/^[A-Z].*\.$/);
	});
});
