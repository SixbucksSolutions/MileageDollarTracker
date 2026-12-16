import { describe, expect, it } from 'vitest';
import {
	activityToFormValues,
	describeActivity,
	formatActivityPqf,
	formatAnnualRecurring,
	formatPqp,
	formatPqpCell,
	pqpToInputText
} from './activity-display.ts';
import { parseActivityForm } from './activity-form.ts';
import { MAX_PQP_TENTHS } from './pqp-activity-rules.ts';

describe('formatPqp', () => {
	it.each([
		[2500, '250'],
		[125, '12.5'],
		[-125, '-12.5'],
		[1, '0.1'],
		[-1, '-0.1'],
		[10, '1'],
		[12505, '1,250.5'],
		[12500, '1,250'],
		[-12500000, '-1,250,000'],
		[MAX_PQP_TENTHS, '1,000,000'],
		[-MAX_PQP_TENTHS, '-1,000,000']
	])('shows %d tenths as %s', (tenths, text) => {
		expect(formatPqp(tenths)).toBe(text);
	});

	it('shows a decimal place only when the PQP has one', () => {
		expect(formatPqp(100)).toBe('10');
		expect(formatPqp(101)).toBe('10.1');
	});

	it('stays exact beyond the range a row holds', () => {
		expect(formatPqp(9007199254740991)).toBe('900,719,925,474,099.1');
	});

	it('refuses a value that is not a safe integer', () => {
		expect(() => formatPqp(1.5)).toThrow(RangeError);
		expect(() => formatPqp(Number.NaN)).toThrow(RangeError);
	});
});

describe('formatPqpCell', () => {
	it.each([
		[2500, '250'],
		[12505, '1,250.5'],
		[-1, '\u22120.1'],
		[-125, '\u221212.5'],
		[-2500, '\u2212250'],
		[-12500000, '\u22121,250,000'],
		[-MAX_PQP_TENTHS, '\u22121,000,000']
	])('shows %d tenths in a number column as %s, with the minus sign U+2212', (tenths, text) => {
		expect(formatPqpCell(tenths)).toBe(text);
	});

	it('leaves formatPqp and the form’s text with their hyphen', () => {
		expect(formatPqp(-12505)).toBe('-1,250.5');
		expect(pqpToInputText(-12505)).toBe('-1250.5');
	});
});

describe('pqpToInputText', () => {
	it('is the list’s text without thousands commas', () => {
		expect(pqpToInputText(12505)).toBe('1250.5');
		expect(pqpToInputText(-12500000)).toBe('-1250000');
	});
});

describe('formatActivityPqf', () => {
	it('is Yes or No, as the flight list shows it', () => {
		expect(formatActivityPqf(true)).toBe('Yes');
		expect(formatActivityPqf(false)).toBe('No');
	});
});

describe('formatAnnualRecurring', () => {
	it('is Yes for a marked row and No for any other', () => {
		expect(formatAnnualRecurring(true)).toBe('Yes');
		expect(formatAnnualRecurring(false)).toBe('No');
	});
});

describe('activityToFormValues', () => {
	const row = {
		activityDate: '2099-01-01',
		description: 'Fictional seat purchase',
		pqpTenths: -125,
		pqf: false,
		annualRecurring: false
	};

	it('gives the form’s text for a row', () => {
		expect(activityToFormValues(row)).toEqual({
			activityDate: '2099-01-01',
			description: 'Fictional seat purchase',
			pqp: '-12.5',
			pqf: '',
			annualRecurring: ''
		});
		expect(activityToFormValues({ ...row, pqf: true }).pqf).toBe('on');
		expect(activityToFormValues({ ...row, annualRecurring: true }).annualRecurring).toBe('on');
	});

	it('gives text that the form reads back as the same row', () => {
		for (const pqpTenths of [-125, 2500, 12505, 1, -1, MAX_PQP_TENTHS]) {
			const values = activityToFormValues({ ...row, pqpTenths, pqf: true });
			const form = new FormData();
			form.set('activityDate', values.activityDate);
			form.set('description', values.description);
			form.set('pqp', values.pqp);
			form.set('pqf', 'on');
			const result = parseActivityForm(form);
			expect(result.ok).toBe(true);
			if (result.ok) expect(Math.round(result.value.pqp * 10)).toBe(pqpTenths);
		}
	});
});

describe('describeActivity', () => {
	it('names a row by its description and date', () => {
		expect(
			describeActivity({ activityDate: '2099-01-01', description: 'Fictional seat purchase' })
		).toBe('PQP activity Fictional seat purchase on 2099-01-01');
	});
});
