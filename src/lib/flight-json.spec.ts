import { describe, expect, it } from 'vitest';
import { parseFlightForm } from './flight-form.ts';
import {
	EDITABLE_FIELDS,
	JSON_MESSAGES,
	MAX_UNKNOWN_FIELDS,
	READ_ONLY_FIELDS,
	parseFlightJson
} from './flight-json.ts';
import { MESSAGES, type FlightField } from './flight-rules.ts';
import { omit } from './server/test-support/api-request.ts';

// Every flight is fictional: real airport codes, which the rules require, on dates far in the future.
const validJson = {
	departureDate: '2199-11-30',
	origin: 'ORD',
	destination: 'DEN',
	flightNumber: 4321,
	cabin: 'premium_economy',
	fareClass: 'Q',
	priceCents: 12345,
	pqp: 678,
	pqf: true
};

// What `parseFlightJson` returns for `validJson`: its fields, and no flown miles, which are read-only.
const validValue = { ...validJson, flownMiles: null };

// The same flight as the form sends it: text, dollars, and a checked box.
const validForm: Record<string, string> = {
	departureDate: '2199-11-30',
	origin: 'ORD',
	destination: 'DEN',
	flightNumber: '4321',
	cabin: 'premium_economy',
	fareClass: 'Q',
	priceCents: '123.45',
	pqp: '678',
	pqf: 'on'
};

function formOf(fields: Record<string, string>): FormData {
	const form = new FormData();
	for (const [name, value] of Object.entries(fields)) form.set(name, value);
	return form;
}

function errorsOf(body: unknown): Record<string, string> {
	const result = parseFlightJson(body);
	if (result.ok) throw new Error('The body was accepted.');
	return result.errors;
}

describe('parseFlightJson', () => {
	it('accepts a valid flight and returns its fields', () => {
		expect(parseFlightJson(validJson)).toEqual({ ok: true, value: validValue });
	});

	it('ignores flownMiles, estimatedPriceCents and ticketId whatever they hold (card #181)', () => {
		for (const readOnly of [
			{
				flownMiles: 910,
				estimatedPriceCents: 67800,
				ticketId: '00000000-0000-4000-8000-000000000000'
			},
			{ flownMiles: '910', estimatedPriceCents: 'x', ticketId: 5 },
			{ flownMiles: -1.5, estimatedPriceCents: null, ticketId: null }
		]) {
			expect(parseFlightJson({ ...validJson, ...readOnly })).toEqual({
				ok: true,
				value: validValue
			});
		}
	});

	it('lists the read-only fields that a flight from GET carries beside the editable ones', () => {
		expect([...READ_ONLY_FIELDS]).toEqual([
			'id',
			'airline',
			'currency',
			'flownMiles',
			'estimatedPriceCents',
			'ticketId'
		]);
		expect(EDITABLE_FIELDS).not.toContain('flownMiles');
	});

	it('turns a missing or null cabin, fareClass and priceCents into null', () => {
		const unknown = { ...validJson, cabin: null, fareClass: null, priceCents: null };
		for (const body of [unknown, omit(omit(omit(validJson, 'cabin'), 'fareClass'), 'priceCents')]) {
			expect(parseFlightJson(body)).toEqual({ ok: true, value: { ...unknown, flownMiles: null } });
		}
	});

	it('keeps the rules for a cabin, fareClass or priceCents that is not null', () => {
		expect(errorsOf({ ...validJson, cabin: '', fareClass: '' })).toEqual({
			cabin: MESSAGES.cabin,
			fareClass: MESSAGES.fareClass
		});
		expect(errorsOf({ ...validJson, cabin: 5, fareClass: false, priceCents: '' })).toEqual({
			cabin: JSON_MESSAGES.notString,
			fareClass: JSON_MESSAGES.notString,
			priceCents: JSON_MESSAGES.notNumber
		});
		expect(errorsOf({ ...validJson, priceCents: -1 })).toEqual({
			priceCents: MESSAGES.priceNegative
		});
	});

	it('refuses an airport code that is not in the airport table', () => {
		expect(errorsOf({ ...validJson, origin: 'ZZZ', destination: 'zzy' })).toEqual({
			origin: MESSAGES.unknownAirport,
			destination: MESSAGES.unknownAirport
		});
	});

	it('trims and upper-cases codes, as the form does', () => {
		const result = parseFlightJson({
			...validJson,
			origin: ' ord ',
			fareClass: ' q ',
			departureDate: ' 2199-11-30 ',
			cabin: ' premium_economy '
		});
		expect(result).toEqual({ ok: true, value: validValue });
	});

	it('turns -0 into 0', () => {
		const result = parseFlightJson({ ...validJson, priceCents: -0, pqp: -0 });
		expect(result.ok && Object.is(result.value.priceCents, 0)).toBe(true);
		expect(result.ok && Object.is(result.value.pqp, 0)).toBe(true);
	});

	it('ignores id, airline, currency and ticketId whatever they hold, and does not return them', () => {
		for (const readOnly of [
			{
				id: '00000000-0000-4000-8000-000000000000',
				airline: 'ZZ',
				currency: 'EUR',
				ticketId: '00000000-0000-4000-8000-0000000000d1'
			},
			{ id: 5, airline: null, currency: { a: 1 }, ticketId: null },
			{ id: [], airline: true, currency: '', ticketId: 7 }
		]) {
			const result = parseFlightJson({ ...validJson, ...readOnly });
			expect(result).toEqual({ ok: true, value: validValue });
		}
	});

	it('refuses an unknown field, keyed by its name', () => {
		expect(errorsOf({ ...validJson, extra: 1 })).toEqual({ extra: JSON_MESSAGES.unknown });
		expect(errorsOf({ ...validJson, PQP: 1, Id: 'x' })).toEqual({
			PQP: JSON_MESSAGES.unknown,
			Id: JSON_MESSAGES.unknown
		});
	});

	it('names only the first 20 unknown keys, and still refuses the body', () => {
		const many = Object.fromEntries(Array.from({ length: 500 }, (_, i) => [`extra${i}`, i]));
		const errors = errorsOf({ ...validJson, ...many });
		expect(MAX_UNKNOWN_FIELDS).toBe(20);
		expect(Object.keys(errors)).toEqual(
			Array.from({ length: MAX_UNKNOWN_FIELDS }, (_, i) => `extra${i}`)
		);
		// A body of unknown keys and nothing else is refused as well.
		expect(Object.keys(errorsOf(many)).filter((key) => key.startsWith('extra'))).toHaveLength(
			MAX_UNKNOWN_FIELDS
		);
	});

	it('treats a key named __proto__ as an unknown field', () => {
		const body: unknown = JSON.parse(
			`{"__proto__":{"origin":"ZZZ"},${JSON.stringify(validJson).slice(1)}`
		);
		const errors = errorsOf(body);
		expect(Object.keys(errors)).toEqual(['__proto__']);
		expect(Object.getPrototypeOf(errors)).toBe(Object.prototype);
	});

	it.each([null, undefined, [], [validJson], 'text', 5, true])(
		'refuses %j as a body that is not a JSON object',
		(body) => {
			const result = parseFlightJson(body);
			expect(result).toEqual({ ok: false, detail: JSON_MESSAGES.notObject, errors: {} });
		}
	);

	it.each<[string, string, unknown, string]>([
		['a number for text', 'origin', 5, JSON_MESSAGES.notString],
		['an object for text', 'cabin', {}, JSON_MESSAGES.notString],
		['a string for a number', 'flightNumber', '4321', JSON_MESSAGES.notNumber],
		['a string for the price', 'priceCents', '12345', JSON_MESSAGES.notNumber],
		['a string for pqp', 'pqp', '1', JSON_MESSAGES.notNumber],
		['a number for pqf', 'pqf', 1, JSON_MESSAGES.notBoolean],
		['a string for pqf', 'pqf', 'true', JSON_MESSAGES.notBoolean],
		['an array for a number', 'pqp', [1], JSON_MESSAGES.notNumber],
		['null for a required string', 'departureDate', null, JSON_MESSAGES.required],
		['null for a required number', 'flightNumber', null, JSON_MESSAGES.required],
		['null for pqf', 'pqf', null, JSON_MESSAGES.required]
	])('refuses %s with a message for that field only', (_, field, value, message) => {
		expect(errorsOf({ ...validJson, [field]: value })).toEqual({ [field]: message });
	});

	it.each(
		Object.keys(validJson).filter((field) => !['cabin', 'fareClass', 'priceCents'].includes(field))
	)('refuses a missing %s', (field) => {
		const body: Record<string, unknown> = { ...validJson };
		delete body[field];
		expect(errorsOf(body)).toEqual({ [field]: JSON_MESSAGES.required });
	});

	it('refuses a float where an integer goes', () => {
		for (const field of ['flightNumber', 'priceCents', 'pqp']) {
			expect(Object.keys(errorsOf({ ...validJson, [field]: 1.5 })), field).toEqual([field]);
		}
	});

	it('reports every bad field at once', () => {
		const errors = errorsOf({ ...validJson, origin: 5, pqp: -1, extra: 1, flightNumber: 0 });
		expect(Object.keys(errors).sort()).toEqual(['extra', 'flightNumber', 'origin', 'pqp']);
	});
});

// One value of one field, as the form's text and as the typed JSON value.
type Row = {
	field: FlightField;
	/** The form's text, or null when the form does not send the field, as an unchecked box does. */
	form: string | null;
	json: unknown;
	// False when the form and the API read the value differently before the rule applies, so each
	// has its own message for a refusal.
	sameMessage?: boolean;
};

// Rows where the form's text and the JSON value say the same thing. Both paths accept both or
// refuse both, and for a refusal by a rule they give the rule's message.
const rows: Row[] = [
	{ field: 'departureDate', form: '2199-11-30', json: '2199-11-30' },
	{ field: 'departureDate', form: ' 2199-11-30 ', json: ' 2199-11-30 ' },
	{ field: 'departureDate', form: '2196-02-29', json: '2196-02-29' },
	{ field: 'departureDate', form: '2197-02-29', json: '2197-02-29' },
	{ field: 'departureDate', form: '2199-13-01', json: '2199-13-01' },
	{ field: 'departureDate', form: '0999-12-31', json: '0999-12-31' },
	{ field: 'departureDate', form: '2199-1-1', json: '2199-1-1' },
	{ field: 'departureDate', form: '', json: '' },
	{ field: 'origin', form: 'ORD', json: 'ORD' },
	{ field: 'origin', form: ' ord ', json: ' ord ' },
	{ field: 'origin', form: 'ZZ', json: 'ZZ' },
	{ field: 'origin', form: 'ZZAA', json: 'ZZAA' },
	{ field: 'origin', form: 'Z1A', json: 'Z1A' },
	{ field: 'origin', form: 'ßßß', json: 'ßßß' },
	{ field: 'origin', form: 'ZZZ', json: 'ZZZ' },
	{ field: 'origin', form: 'zzz', json: 'zzz' },
	{ field: 'origin', form: 'sfo', json: 'sfo' },
	{ field: 'origin', form: '', json: '' },
	{ field: 'destination', form: 'ORD', json: 'ORD' },
	{ field: 'destination', form: 'ord', json: 'ord' },
	{ field: 'destination', form: 'ZZ', json: 'ZZ' },
	{ field: 'destination', form: 'DEN', json: 'DEN' },
	{ field: 'destination', form: 'ZZY', json: 'ZZY' },
	{ field: 'cabin', form: 'economy', json: 'economy' },
	{ field: 'cabin', form: ' first ', json: ' first ' },
	{ field: 'cabin', form: 'Economy', json: 'Economy' },
	{ field: 'cabin', form: 'steerage', json: 'steerage' },
	{ field: 'cabin', form: '', json: null },
	{ field: 'cabin', form: ' ', json: null },
	{ field: 'fareClass', form: 'Q', json: 'Q' },
	{ field: 'fareClass', form: ' q ', json: ' q ' },
	{ field: 'fareClass', form: 'QQ', json: 'QQ' },
	{ field: 'fareClass', form: '1', json: '1' },
	{ field: 'fareClass', form: '', json: null },
	{ field: 'flightNumber', form: '1', json: 1 },
	{ field: 'flightNumber', form: '9999', json: 9999 },
	{ field: 'flightNumber', form: '10000', json: 10000 },
	{ field: 'flightNumber', form: '0', json: 0 },
	{ field: 'flightNumber', form: '-5', json: -5, sameMessage: true },
	{ field: 'flightNumber', form: '', json: null, sameMessage: false },
	{ field: 'priceCents', form: '0', json: 0 },
	{ field: 'priceCents', form: '0.01', json: 1 },
	{ field: 'priceCents', form: '$1,234.50', json: 123450 },
	{ field: 'priceCents', form: '-1', json: -100 },
	{ field: 'priceCents', form: '90071992547409.91', json: 9007199254740991 },
	{ field: 'priceCents', form: '90071992547409.92', json: 9007199254740992 },
	{ field: 'priceCents', form: '99999999999999999', json: 1e19 },
	{ field: 'priceCents', form: '', json: null },
	{ field: 'pqp', form: '0', json: 0 },
	{ field: 'pqp', form: '1,250', json: 1250 },
	{ field: 'pqp', form: '-1', json: -1 },
	{ field: 'pqp', form: '9007199254740991', json: 9007199254740991 },
	{ field: 'pqp', form: '9007199254740993', json: Number.MAX_SAFE_INTEGER + 2 },
	{ field: 'pqp', form: '', json: null, sameMessage: false },
	{ field: 'pqf', form: 'on', json: true },
	{ field: 'pqf', form: null, json: false }
];

describe('the form and the JSON API share their rules', () => {
	it.each(rows)('gives one decision for $field, form $form and JSON $json', (row) => {
		const fields = { ...validForm };
		if (row.form === null) delete fields[row.field];
		else fields[row.field] = row.form;
		const form = parseFlightForm(formOf(fields));
		const body = parseFlightJson({ ...validJson, [row.field]: row.json });

		// Both accept, or both refuse.
		expect(form.ok, 'the form and the API disagree').toBe(body.ok);

		if (form.ok && body.ok) {
			// The same canonical values come out of both.
			expect(body.value).toEqual(form.value);
		} else if (!form.ok && !body.ok) {
			// Only this field is refused, by both.
			expect(Object.keys(form.errors)).toEqual([row.field]);
			expect(Object.keys(body.errors)).toEqual([row.field]);
			if (row.sameMessage !== false)
				expect(body.errors[row.field]).toBe(
					(form.errors as Record<string, string | undefined>)[row.field]
				);
		}
	});

	it('covers every editable field', () => {
		expect(new Set(rows.map((row) => row.field))).toEqual(new Set(Object.keys(validJson)));
		expect(new Set<string>(EDITABLE_FIELDS)).toEqual(new Set(Object.keys(validJson)));
	});

	it('refuses the same route in both, and keeps the same message', () => {
		const form = parseFlightForm(formOf({ ...validForm, origin: 'ORD', destination: 'ord' }));
		const body = parseFlightJson({ ...validJson, origin: 'ORD', destination: 'ord' });
		expect(form.ok || body.ok).toBe(false);
		if (!form.ok && !body.ok) expect(body.errors).toEqual(form.errors);
	});

	it('gives the same decision for the whole valid flight', () => {
		const form = parseFlightForm(formOf(validForm));
		const body = parseFlightJson(validJson);
		expect(form.ok && body.ok && form.value).toEqual(body.ok && body.value);
	});
});
