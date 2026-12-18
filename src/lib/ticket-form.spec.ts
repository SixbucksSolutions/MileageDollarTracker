import { describe, expect, it } from 'vitest';
import {
	TICKET_FORM_MESSAGES,
	airfareText,
	parseAirfareCents,
	parseTicketForm,
	ticketPreview,
	type PreviewFlight
} from './ticket-form.ts';
import { MAX_TICKET_FLIGHTS, TICKET_MESSAGES } from './ticket-json.ts';
import { splitAirfare } from './ticket-split.ts';

// Every value is fictional: made-up ids, dates far in the future and made-up amounts.
const A = '00000000-0000-4000-8000-0000000000a1';
const B = '00000000-0000-4000-8000-0000000000a2';
const C = '00000000-0000-4000-8000-0000000000a3';

const flights: PreviewFlight[] = [
	{ id: A, departureDate: '2199-05-20', flightNumber: 4101, pqp: 402 },
	{ id: B, departureDate: '2199-05-20', flightNumber: 4102, pqp: 896 },
	{ id: C, departureDate: '2199-06-03', flightNumber: 4103, pqp: 905 }
];

describe('parseAirfareCents', () => {
	it.each([
		['1284.50', 128450],
		['1,284.50', 128450],
		['$1,284.50', 128450],
		['  12  ', 1200],
		['12.5', 1250],
		['0.01', 1],
		['.5', 50],
		['100', 10000]
	])('reads %j as %i cents, with integer arithmetic', (text, cents) => {
		expect(parseAirfareCents(text)).toEqual({ cents });
	});

	it('refuses a blank airfare', () => {
		expect(parseAirfareCents('')).toEqual({ error: TICKET_FORM_MESSAGES.airfareEmpty });
		expect(parseAirfareCents('   ')).toEqual({ error: TICKET_FORM_MESSAGES.airfareEmpty });
	});

	it.each(['0', '0.00', '$0', '.00'])('refuses an airfare of zero, %j', (text) => {
		expect(parseAirfareCents(text)).toEqual({ error: TICKET_FORM_MESSAGES.airfareNotAbove });
	});

	it.each(['-5', '-0.01', '−5', '$-5', '(5)'])('refuses a negative airfare, %j', (text) => {
		expect(parseAirfareCents(text)).toEqual({ error: TICKET_FORM_MESSAGES.airfareNotAbove });
	});

	it('refuses more than two decimal places', () => {
		expect(parseAirfareCents('12.345')).toEqual({ error: TICKET_FORM_MESSAGES.airfareDecimals });
	});

	it.each(['abc', '12.', '1,23', '12e3', '1 2', '007', '€5'])(
		'refuses %j as not an amount',
		(text) => {
			expect(parseAirfareCents(text)).toEqual({ error: TICKET_FORM_MESSAGES.airfare });
		}
	);

	it('refuses an airfare too large to be exact', () => {
		expect(parseAirfareCents('90071992547409.92')).toEqual({
			error: TICKET_FORM_MESSAGES.airfareTooLarge
		});
		expect(parseAirfareCents('90071992547409.91')).toEqual({ cents: 9007199254740991 });
	});
});

describe('parseTicketForm', () => {
	it('gives the body the API takes, with the ids sorted', () => {
		expect(parseTicketForm('1,284.50', [C, A])).toEqual({
			ok: true,
			value: { airfareCents: 128450, flightIds: [A, C] }
		});
	});

	it('refuses a ticket with no flight, and says so beside the flights', () => {
		expect(parseTicketForm('10', [])).toEqual({
			ok: false,
			errors: { flights: TICKET_FORM_MESSAGES.noFlights }
		});
	});

	it.each([
		['', TICKET_FORM_MESSAGES.airfareEmpty],
		['0', TICKET_FORM_MESSAGES.airfareNotAbove],
		['-1', TICKET_FORM_MESSAGES.airfareNotAbove]
	])('refuses the airfare %j beside the airfare', (text, message) => {
		expect(parseTicketForm(text, [A])).toEqual({ ok: false, errors: { airfare: message } });
	});

	it('names both fields when both are wrong', () => {
		expect(parseTicketForm('', [])).toEqual({
			ok: false,
			errors: {
				airfare: TICKET_FORM_MESSAGES.airfareEmpty,
				flights: TICKET_FORM_MESSAGES.noFlights
			}
		});
	});

	it('refuses more flights than a ticket holds, with the API’s own message', () => {
		const ids = Array.from(
			{ length: MAX_TICKET_FLIGHTS + 1 },
			(_, index) => `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`
		);
		expect(parseTicketForm('10', ids)).toEqual({
			ok: false,
			errors: { flights: TICKET_MESSAGES.flightIdsTooMany }
		});
	});
});

describe('ticketPreview', () => {
	it('shows each picked flight’s share as splitAirfare works it out, and a total that is the airfare', () => {
		const preview = ticketPreview('1,284.50', flights, [A, B]);
		const expected = splitAirfare(128450, [flights[0], flights[1]]);
		expect(preview.shares).toEqual(expected);
		expect([...(preview.shares ?? []).values()].reduce((sum, cents) => sum + cents, 0)).toBe(
			128450
		);
		expect(preview).toMatchObject({ flights: 2, pqp: 1298, totalCents: 128450 });
		// The share of the flight with more PQP is the larger.
		expect(preview.shares?.get(B)).toBeGreaterThan(preview.shares?.get(A) ?? Infinity);
	});

	it('gives a share to no flight that is not picked', () => {
		const preview = ticketPreview('1284.50', flights, [A, B]);
		expect(preview.shares?.has(C)).toBe(false);
	});

	it('puts the leftover cents on the last flight, so that the shares add up exactly', () => {
		// One cent over three flights of equal PQP: each share is rounded down, and the last takes the rest.
		const equal = flights.map((flight) => ({ ...flight, pqp: 100 }));
		const preview = ticketPreview('0.01', equal, [A, B, C]);
		expect([...(preview.shares ?? [])].map(([id, cents]) => [id, cents])).toEqual([
			[A, 0],
			[B, 0],
			[C, 1]
		]);
		expect(preview.totalCents).toBe(1);
	});

	it('has no shares and no total while the airfare is not a valid amount, but still counts the flights', () => {
		for (const airfare of ['', '0', 'abc', '-3']) {
			expect(ticketPreview(airfare, flights, [A, C])).toEqual({
				flights: 2,
				pqp: 402 + 905,
				shares: null,
				totalCents: null
			});
		}
	});

	it('has no shares while no flight is picked', () => {
		expect(ticketPreview('100', flights, [])).toEqual({
			flights: 0,
			pqp: 0,
			shares: null,
			totalCents: null
		});
	});

	it('does not count a picked id that the page does not offer', () => {
		const preview = ticketPreview('100', flights, [A, '00000000-0000-4000-8000-0000000000ff']);
		expect(preview.flights).toBe(1);
		expect(preview.shares?.get(A)).toBe(10000);
	});
});

describe('ticketPreview, with a flight picked twice', () => {
	it('counts it once, as the form never lists a flight twice', () => {
		expect(ticketPreview('100', flights, [A, A]).flights).toBe(1);
	});
});

describe('airfareText', () => {
	it('writes cents as the dollars and cents the field takes back', () => {
		expect(airfareText(128450)).toBe('1284.50');
		expect(airfareText(5)).toBe('0.05');
		expect(parseAirfareCents(airfareText(87654))).toEqual({ cents: 87654 });
	});
});
