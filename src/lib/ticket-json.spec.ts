import { describe, expect, it } from 'vitest';
import { MAX_TICKET_FLIGHTS, TICKET_MESSAGES, parseTicketJson } from './ticket-json.ts';

// Every id and figure is fictional.
const A = '1aaaaaaa-0000-4000-8000-000000000001';
const B = '2bbbbbbb-0000-4000-8000-000000000002';
const C = '3ccccccc-0000-4000-8000-000000000003';

function errorsOf(body: unknown): Record<string, string> {
	const result = parseTicketJson(body);
	if (result.ok) throw new Error('The body was accepted.');
	return result.errors;
}

/** `count` distinct lower-case UUIDv4s. */
function ids(count: number): string[] {
	return Array.from(
		{ length: count },
		(_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`
	);
}

describe('parseTicketJson', () => {
	it('accepts an airfare and a list of flights, and returns the ids sorted', () => {
		expect(parseTicketJson({ airfareCents: 123456, flightIds: [C, A, B] })).toEqual({
			ok: true,
			value: { airfareCents: 123456, flightIds: [A, B, C] }
		});
	});

	it('accepts one flight, and the most a ticket holds', () => {
		expect(parseTicketJson({ airfareCents: 1, flightIds: [A] }).ok).toBe(true);
		expect(MAX_TICKET_FLIGHTS).toBe(100);
		expect(parseTicketJson({ airfareCents: 1, flightIds: ids(MAX_TICKET_FLIGHTS) }).ok).toBe(true);
	});

	it('accepts the largest safe airfare', () => {
		const body = { airfareCents: Number.MAX_SAFE_INTEGER, flightIds: [A] };
		expect(parseTicketJson(body).ok).toBe(true);
	});

	it('ignores id and flights, as a GET gives them, whatever they hold', () => {
		for (const readOnly of [
			{ id: B, flights: [{ id: A, shareCents: 1 }] },
			{ id: 5, flights: 'x' },
			{ id: null, flights: null }
		]) {
			expect(parseTicketJson({ airfareCents: 99, flightIds: [A], ...readOnly })).toEqual({
				ok: true,
				value: { airfareCents: 99, flightIds: [A] }
			});
		}
	});

	it.each<[string, unknown, string]>([
		['a missing airfare', undefined, TICKET_MESSAGES.required],
		['a null airfare', null, TICKET_MESSAGES.required],
		['an airfare as text', '123', TICKET_MESSAGES.airfareNotNumber],
		['an airfare as a boolean', true, TICKET_MESSAGES.airfareNotNumber],
		['an airfare of zero', 0, TICKET_MESSAGES.airfare],
		['a negative airfare', -100, TICKET_MESSAGES.airfare],
		['a fractional airfare', 123.45, TICKET_MESSAGES.airfare],
		[
			'an airfare past the largest safe number',
			Number.MAX_SAFE_INTEGER + 2,
			TICKET_MESSAGES.airfareTooLarge
		]
	])('refuses %s, keyed airfareCents', (_, airfareCents, message) => {
		const body: Record<string, unknown> = { flightIds: [A] };
		if (airfareCents !== undefined) body.airfareCents = airfareCents;
		expect(errorsOf(body)).toEqual({ airfareCents: message });
	});

	it.each<[string, unknown, string]>([
		['a missing list', undefined, TICKET_MESSAGES.required],
		['a null list', null, TICKET_MESSAGES.required],
		['a list that is not an array', A, TICKET_MESSAGES.flightIdsNotArray],
		['an empty list', [], TICKET_MESSAGES.flightIdsEmpty],
		[
			'a list over the most a ticket holds',
			ids(MAX_TICKET_FLIGHTS + 1),
			TICKET_MESSAGES.flightIdsTooMany
		],
		['an id in upper case', [A.toUpperCase()], TICKET_MESSAGES.flightId],
		['an id that is not a UUID', ['flight'], TICKET_MESSAGES.flightId],
		['an id that is a number', [5], TICKET_MESSAGES.flightId],
		['a null id', [A, null], TICKET_MESSAGES.flightId],
		['one id twice', [A, B, A], TICKET_MESSAGES.flightIdTwice]
	])('refuses %s, keyed flightIds', (_, flightIds, message) => {
		const body: Record<string, unknown> = { airfareCents: 100 };
		if (flightIds !== undefined) body.flightIds = flightIds;
		expect(errorsOf(body)).toEqual({ flightIds: message });
	});

	it('refuses an unknown key by its name, and reports every bad field at once', () => {
		expect(errorsOf({ airfareCents: 0, flightIds: [], extra: 1 })).toEqual({
			extra: TICKET_MESSAGES.unknown,
			airfareCents: TICKET_MESSAGES.airfare,
			flightIds: TICKET_MESSAGES.flightIdsEmpty
		});
	});

	it('names only the first 20 unknown keys, and still refuses the body', () => {
		const many = Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`extra${i}`, i]));
		const errors = errorsOf({ airfareCents: 1, flightIds: [A], ...many });
		expect(Object.keys(errors)).toHaveLength(20);
	});

	it('treats a key named __proto__ as an unknown field', () => {
		const body: unknown = JSON.parse(`{"__proto__":{"x":1},"airfareCents":1,"flightIds":["${A}"]}`);
		expect(Object.keys(errorsOf(body))).toEqual(['__proto__']);
	});

	it.each([null, undefined, [], 'text', 5, true])('refuses %j, which is not an object', (body) => {
		expect(parseTicketJson(body)).toEqual({
			ok: false,
			detail: TICKET_MESSAGES.notObject,
			errors: {}
		});
	});
});
