import { describe, expect, it } from 'vitest';
import {
	emptyActivityFormValues,
	parseActivityForm,
	parsePqpText,
	type ActivityFormValue
} from './activity-form.ts';
import { parsePqpActivityJson } from './pqp-activity-json.ts';
import { MAX_DESCRIPTION_LENGTH, PQP_ACTIVITY_MESSAGES } from './pqp-activity-rules.ts';

// Every value is fictional: made-up rows on dates far in the future.
function formData(overrides: Record<string, string | null> = {}): FormData {
	const fields: Record<string, string | null> = {
		activityDate: '2099-01-01',
		description: 'Fictional seat purchase',
		pqp: '250',
		pqf: null,
		annualRecurring: null,
		...overrides
	};
	const form = new FormData();
	for (const [name, text] of Object.entries(fields)) if (text !== null) form.set(name, text);
	return form;
}

function accepted(overrides: Record<string, string | null> = {}): ActivityFormValue {
	const result = parseActivityForm(formData(overrides));
	if (!result.ok) throw new Error(`The form was refused: ${JSON.stringify(result.errors)}`);
	return result.value;
}

function refused(overrides: Record<string, string | null> = {}) {
	const result = parseActivityForm(formData(overrides));
	if (result.ok) throw new Error('The form was accepted.');
	return result;
}

describe('parsePqpText', () => {
	it.each([
		['250', 250],
		['12.5', 12.5],
		['-12.5', -12.5],
		['−12.5', -12.5],
		['  1,250.5  ', 1250.5],
		['1,250,000', 1250000],
		['.5', 0.5],
		['-.5', -0.5],
		['0.5', 0.5],
		['12.0', 12],
		['0', 0]
	])('reads %j as %d', (text, expected) => {
		expect(parsePqpText(text)).toEqual({ value: expected });
	});

	it('reads blank text as a missing value, for the rule to refuse', () => {
		expect(parsePqpText('')).toEqual({ value: null });
		expect(parsePqpText('   ')).toEqual({ value: null });
	});

	it.each([
		'12.',
		'.',
		'-',
		'--5',
		'+5',
		'1e3',
		'0x10',
		'12,34',
		'1,23',
		',123',
		'1234,567',
		'abc',
		'5 0'
	])('refuses %j with the message for a PQP that is not a number', (text) => {
		expect(parsePqpText(text)).toEqual({ error: PQP_ACTIVITY_MESSAGES.pqp });
	});

	it('refuses more than one decimal place', () => {
		expect(parsePqpText('12.25')).toEqual({ error: PQP_ACTIVITY_MESSAGES.pqp });
	});

	it('gives the out-of-range message for a number too large to be finite', () => {
		expect(parsePqpText('9'.repeat(400))).toEqual({ error: PQP_ACTIVITY_MESSAGES.pqpTooLarge });
	});
});

describe('parseActivityForm', () => {
	it('returns the API’s five fields, with the PQP in PQP, the PQF as 0 and no mark', () => {
		expect(accepted()).toEqual({
			activityDate: '2099-01-01',
			description: 'Fictional seat purchase',
			pqp: 250,
			pqf: 0,
			annualRecurring: false
		});
	});

	it('turns an annual recurring field, hidden or a checked box, into true, and keeps it as text', () => {
		expect(accepted({ annualRecurring: 'on' }).annualRecurring).toBe(true);
		const { values } = refused({ annualRecurring: 'on', pqp: '0' });
		expect(values.annualRecurring).toBe('on');
	});

	it('turns a checked PQF box into 1', () => {
		expect(accepted({ pqf: 'on' }).pqf).toBe(1);
	});

	it('trims the date and the description, as the rules do', () => {
		const value = accepted({
			activityDate: ' 2099-01-01 ',
			description: '  Fictional card spend  '
		});
		expect(value.activityDate).toBe('2099-01-01');
		expect(value.description).toBe('Fictional card spend');
	});

	it('accepts a negative PQP and one with a decimal place and thousands commas', () => {
		expect(accepted({ pqp: '-12.5' }).pqp).toBe(-12.5);
		expect(accepted({ pqp: '1,250.5' }).pqp).toBe(1250.5);
	});

	it('refuses a PQP of 0, in any spelling, with the rule’s message', () => {
		for (const pqp of ['0', '0.0', '-0', '-0.0', '.0']) {
			expect(refused({ pqp }).errors).toEqual({ pqp: PQP_ACTIVITY_MESSAGES.pqpZero });
		}
	});

	it('refuses a blank PQP with the rule’s message for a missing one', () => {
		expect(refused({ pqp: '' }).errors).toEqual({ pqp: PQP_ACTIVITY_MESSAGES.pqpEmpty });
	});

	it('refuses a PQP beyond a million either way', () => {
		expect(accepted({ pqp: '1000000' }).pqp).toBe(1000000);
		expect(accepted({ pqp: '-1,000,000' }).pqp).toBe(-1000000);
		expect(refused({ pqp: '1000000.1' }).errors).toEqual({
			pqp: PQP_ACTIVITY_MESSAGES.pqpTooLarge
		});
	});

	it('refuses text that is not a PQP with the message for a number', () => {
		expect(refused({ pqp: 'lots' }).errors).toEqual({ pqp: PQP_ACTIVITY_MESSAGES.pqp });
		expect(refused({ pqp: '12.25' }).errors).toEqual({ pqp: PQP_ACTIVITY_MESSAGES.pqp });
	});

	it('refuses a date that is not real, and a missing one', () => {
		expect(refused({ activityDate: '2099-02-30' }).errors).toEqual({
			activityDate: PQP_ACTIVITY_MESSAGES.activityDate
		});
		expect(refused({ activityDate: '' }).errors).toEqual({
			activityDate: PQP_ACTIVITY_MESSAGES.activityDate
		});
	});

	it('refuses a blank, a too long and an unprintable description', () => {
		expect(refused({ description: '   ' }).errors).toEqual({
			description: PQP_ACTIVITY_MESSAGES.descriptionEmpty
		});
		expect(refused({ description: 'x'.repeat(MAX_DESCRIPTION_LENGTH + 1) }).errors).toEqual({
			description: PQP_ACTIVITY_MESSAGES.descriptionTooLong
		});
		expect(refused({ description: 'Two\nlines' }).errors).toEqual({
			description: PQP_ACTIVITY_MESSAGES.descriptionCharacters
		});
		expect(accepted({ description: 'x'.repeat(MAX_DESCRIPTION_LENGTH) }).description).toHaveLength(
			MAX_DESCRIPTION_LENGTH
		);
	});

	it('returns every field’s message at once, and the submitted text to fill the form again', () => {
		const result = refused({ activityDate: 'soon', description: '', pqp: 'lots', pqf: 'on' });
		expect(Object.keys(result.errors).sort()).toEqual(['activityDate', 'description', 'pqp']);
		expect(result.values).toEqual({
			activityDate: 'soon',
			description: '',
			pqp: 'lots',
			pqf: 'on',
			annualRecurring: ''
		});
	});

	it('is accepted by the API’s own body reader, with the same row in tenths', () => {
		const cases: Record<string, string | null>[] = [
			{},
			{ pqf: 'on' },
			{ annualRecurring: 'on' },
			{ pqp: '-12.5' },
			{ pqp: '0.1' },
			{ pqp: '999999.9' }
		];
		for (const overrides of cases) {
			const value = accepted(overrides);
			const body: unknown = JSON.parse(JSON.stringify(value));
			const read = parsePqpActivityJson(body);
			expect(read.ok).toBe(true);
			if (read.ok) {
				expect(read.value.pqpTenths).toBe(Math.round(value.pqp * 10));
				expect(read.value.pqf).toBe(value.pqf === 1);
				expect(read.value.annualRecurring).toBe('annualRecurring' in overrides);
			}
		}
	});
});

describe('emptyActivityFormValues', () => {
	it('is empty text for every field', () => {
		expect(emptyActivityFormValues()).toEqual({
			activityDate: '',
			description: '',
			pqp: '',
			pqf: '',
			annualRecurring: ''
		});
	});
});
