import { describe, expect, it } from 'vitest';
import {
	MAX_UNKNOWN_PQP_ACTIVITY_FIELDS,
	PQP_ACTIVITY_JSON_MESSAGES,
	parsePqpActivityJson
} from './pqp-activity-json.ts';
import { PQP_ACTIVITY_MESSAGES } from './pqp-activity-rules.ts';
import { omit } from './server/test-support/api-request.ts';

// Every row is fictional, on a date far in the future.
const validJson = {
	activityDate: '2099-01-01',
	description: 'Fictional seat purchase',
	pqp: 12.5,
	pqf: 0
};

const validFields = {
	activityDate: '2099-01-01',
	description: 'Fictional seat purchase',
	pqpTenths: 125,
	pqf: false,
	annualRecurring: false
};

function errorsOf(body: unknown): Record<string, string> {
	const result = parsePqpActivityJson(body);
	if (result.ok) throw new Error('The body was accepted.');
	expect(result.detail).toBe(PQP_ACTIVITY_JSON_MESSAGES.invalid);
	return result.errors;
}

describe('parsePqpActivityJson', () => {
	it('accepts a valid row and returns its fields, with the PQP in tenths', () => {
		expect(parsePqpActivityJson(validJson)).toEqual({ ok: true, value: validFields });
	});

	it.each([
		[12.5, 125],
		[-12.5, -125],
		[250, 2500],
		[0.1, 1],
		[-0.1, -1],
		[1_000_000, 10_000_000],
		[-1_000_000, -10_000_000]
	])('accepts a PQP of %s as %s tenths', (pqp, tenths) => {
		expect(parsePqpActivityJson({ ...validJson, pqp })).toEqual({
			ok: true,
			value: { ...validFields, pqpTenths: tenths }
		});
	});

	it('reads the value of a JSON number, so 12.50 and 1.25e1 are 12.5', () => {
		for (const text of ['12.50', '1.25e1', '12.500000']) {
			const body: unknown = JSON.parse(
				`{"activityDate":"2099-01-01","description":"x","pqp":${text}}`
			);
			const result = parsePqpActivityJson(body);
			expect(result.ok && result.value.pqpTenths, text).toBe(125);
		}
	});

	it.each([
		['two decimal places', 12.25, PQP_ACTIVITY_MESSAGES.pqp],
		['0', 0, PQP_ACTIVITY_MESSAGES.pqpZero],
		['-0', -0, PQP_ACTIVITY_MESSAGES.pqpZero],
		['a value that rounds to 0 tenths', 0.04, PQP_ACTIVITY_MESSAGES.pqp],
		['more than 1,000,000', 1_000_000.1, PQP_ACTIVITY_MESSAGES.pqpTooLarge],
		['less than -1,000,000', -1_000_001, PQP_ACTIVITY_MESSAGES.pqpTooLarge],
		['a string', '12.5', PQP_ACTIVITY_JSON_MESSAGES.notNumber],
		['a boolean', true, PQP_ACTIVITY_JSON_MESSAGES.notNumber],
		['an object', {}, PQP_ACTIVITY_JSON_MESSAGES.notNumber],
		['null', null, PQP_ACTIVITY_JSON_MESSAGES.required]
	])('refuses a PQP of %s', (_, pqp, message) => {
		expect(errorsOf({ ...validJson, pqp })).toEqual({ pqp: message });
	});

	it('accepts a PQF of 0 or 1, and reads a missing or null one as 0', () => {
		expect(parsePqpActivityJson({ ...validJson, pqf: 1 })).toEqual({
			ok: true,
			value: { ...validFields, pqf: true }
		});
		for (const body of [omit(validJson, 'pqf'), { ...validJson, pqf: null }, validJson]) {
			expect(parsePqpActivityJson(body)).toEqual({ ok: true, value: validFields });
		}
	});

	it.each([
		['true', true],
		['false', false],
		['2', 2],
		['-1', -1],
		['0.5', 0.5],
		['the string "1"', '1'],
		['the string "0"', '0'],
		['an array', [1]]
	])('refuses a PQF of %s', (_, pqf) => {
		expect(errorsOf({ ...validJson, pqf })).toEqual({ pqf: PQP_ACTIVITY_MESSAGES.pqf });
	});

	it('accepts a boolean annualRecurring, and reads a missing or null one as false', () => {
		expect(parsePqpActivityJson({ ...validJson, annualRecurring: true })).toEqual({
			ok: true,
			value: { ...validFields, annualRecurring: true }
		});
		for (const annualRecurring of [false, null, undefined]) {
			expect(parsePqpActivityJson({ ...validJson, annualRecurring })).toEqual({
				ok: true,
				value: validFields
			});
		}
		expect(Object.hasOwn(validJson, 'annualRecurring')).toBe(false);
	});

	it.each([1, 0, 'true', '', [true], {}])('refuses an annualRecurring of %j', (annualRecurring) => {
		expect(errorsOf({ ...validJson, annualRecurring })).toEqual({
			annualRecurring: PQP_ACTIVITY_MESSAGES.annualRecurring
		});
	});

	it('refuses each missing or null required field, naming only that field', () => {
		for (const field of ['activityDate', 'description', 'pqp'] as const) {
			expect(errorsOf(omit(validJson, field)), field).toEqual({
				[field]: PQP_ACTIVITY_JSON_MESSAGES.required
			});
			expect(errorsOf({ ...validJson, [field]: null }), field).toEqual({
				[field]: PQP_ACTIVITY_JSON_MESSAGES.required
			});
		}
	});

	it('refuses an empty object with a message for every required field', () => {
		expect(errorsOf({})).toEqual({
			activityDate: PQP_ACTIVITY_JSON_MESSAGES.required,
			description: PQP_ACTIVITY_JSON_MESSAGES.required,
			pqp: PQP_ACTIVITY_JSON_MESSAGES.required
		});
	});

	it('refuses text of another JSON type, and applies the rules to text', () => {
		expect(errorsOf({ ...validJson, activityDate: 20990101, description: 5 })).toEqual({
			activityDate: PQP_ACTIVITY_JSON_MESSAGES.notString,
			description: PQP_ACTIVITY_JSON_MESSAGES.notString
		});
		expect(errorsOf({ ...validJson, activityDate: '2099-02-30', description: ' ' })).toEqual({
			activityDate: PQP_ACTIVITY_MESSAGES.activityDate,
			description: PQP_ACTIVITY_MESSAGES.descriptionEmpty
		});
	});

	it('trims the date and the description', () => {
		expect(
			parsePqpActivityJson({
				...validJson,
				activityDate: ' 2099-01-01 ',
				description: '  Fictional seat purchase  '
			})
		).toEqual({ ok: true, value: validFields });
	});

	it('ignores an id whatever it holds, and does not return it', () => {
		for (const id of ['00000000-0000-4000-8000-000000000000', 5, null, { a: 1 }]) {
			expect(parsePqpActivityJson({ ...validJson, id })).toEqual({ ok: true, value: validFields });
		}
	});

	it('refuses an unknown field, keyed by its name', () => {
		expect(errorsOf({ ...validJson, pqpTenths: 125, createdAt: 'x' })).toEqual({
			pqpTenths: PQP_ACTIVITY_JSON_MESSAGES.unknown,
			createdAt: PQP_ACTIVITY_JSON_MESSAGES.unknown
		});
		const proto: unknown = JSON.parse(
			'{"activityDate":"2099-01-01","description":"x","pqp":1,"__proto__":{"pqf":1}}'
		);
		expect(Object.keys(errorsOf(proto))).toEqual(['__proto__']);
	});

	it('names only the first 20 unknown keys, and still refuses the body', () => {
		const many = Object.fromEntries(Array.from({ length: 500 }, (_, i) => [`extra${i}`, i]));
		expect(MAX_UNKNOWN_PQP_ACTIVITY_FIELDS).toBe(20);
		expect(Object.keys(errorsOf({ ...validJson, ...many }))).toEqual(
			Array.from({ length: MAX_UNKNOWN_PQP_ACTIVITY_FIELDS }, (_, i) => `extra${i}`)
		);
	});

	it.each([null, [], 'text', 5, true])('refuses a body of %j, which is not an object', (body) => {
		expect(parsePqpActivityJson(body)).toEqual({
			ok: false,
			detail: PQP_ACTIVITY_JSON_MESSAGES.notObject,
			errors: {}
		});
	});
});
