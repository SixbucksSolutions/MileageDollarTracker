import { describe, expect, it } from 'vitest';
import {
	CENTS_PER_DOLLAR,
	estimatedPrice,
	flightPrices,
	splitAirfare,
	type PriceFlight,
	type SplitFlight
} from './ticket-split.ts';

// Every value here is fictional: made-up ids, dates far in the future and made-up airfares and PQP.

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const C = '00000000-0000-4000-8000-00000000000c';
const D = '00000000-0000-4000-8000-00000000000d';
const TICKET = '00000000-0000-4000-9000-000000000001';
const OTHER_TICKET = '00000000-0000-4000-9000-000000000002';

function flight(
	id: string,
	departureDate: string,
	pqp: number,
	flightNumber: number | null = 100
): SplitFlight {
	return { id, departureDate, flightNumber, pqp };
}

/** The shares as a plain object, keyed by id, so that a test can compare them whole. */
function shares(airfareCents: number, flights: SplitFlight[]): Record<string, number> {
	return Object.fromEntries(splitAirfare(airfareCents, flights));
}

function sum(values: Record<string, number>): number {
	return Object.values(values).reduce((total, cents) => total + cents, 0);
}

describe('splitAirfare', () => {
	it('splits by PQP, adding up to the airfare exactly, with the leftover on the last flight by date', () => {
		// 12345 cents over 300, 200 and 100 PQP is 6172.5, 4115 and 2057.5: each rounds down, and the
		// one cent left goes on the last flight by date, which has the least PQP.
		const split = shares(12345, [
			flight(A, '2101-05-01', 300),
			flight(B, '2101-05-02', 200),
			flight(C, '2101-05-03', 100)
		]);
		expect(split).toEqual({ [A]: 6172, [B]: 4115, [C]: 2058 });
		expect(sum(split)).toBe(12345);
	});

	it('splits evenly by equal PQP with the leftover on the last flight by date, in any order given', () => {
		const flights = [
			flight(C, '2101-01-03', 50),
			flight(A, '2101-01-01', 50),
			flight(B, '2101-01-02', 50)
		];
		const split = shares(10000, flights);
		expect(split).toEqual({ [A]: 3333, [B]: 3333, [C]: 3334 });
		expect(shares(10000, [...flights].reverse())).toEqual(split);
	});

	it('gives the whole airfare to a ticket of one flight', () => {
		expect(shares(98765, [flight(A, '2101-01-01', 7)])).toEqual({ [A]: 98765 });
	});

	it('breaks a tie on date by flight number, then by id', () => {
		// Three flights of one PQP each on one date: the leftover cent goes on the highest flight number.
		expect(
			shares(200, [
				flight(A, '2101-02-02', 1, 30),
				flight(B, '2101-02-02', 1, 20),
				flight(C, '2101-02-02', 1, 10)
			])
		).toEqual({ [A]: 68, [B]: 66, [C]: 66 });
		// The same flight number too, so the greater id is last.
		expect(
			shares(200, [
				flight(D, '2101-02-02', 1, 10),
				flight(B, '2101-02-02', 1, 10),
				flight(C, '2101-02-02', 1, 10)
			])
		).toEqual({ [B]: 66, [C]: 66, [D]: 68 });
	});

	it('puts a flight with no flight number before one with a number on the same date', () => {
		expect(
			shares(200, [
				flight(A, '2101-02-02', 1, 5),
				flight(B, '2101-02-02', 1, null),
				flight(C, '2101-02-02', 1, null)
			])
		).toEqual({ [A]: 68, [B]: 66, [C]: 66 });
	});

	it('gives nothing to a flight with zero PQP, even the last by date', () => {
		// 100 cents over 1 and 2 PQP is 33.3 and 66.7: the cent left goes on the last flight with PQP.
		const split = shares(100, [
			flight(A, '2101-03-01', 1),
			flight(B, '2101-03-02', 2),
			flight(C, '2101-03-03', 0)
		]);
		expect(split).toEqual({ [A]: 33, [B]: 67, [C]: 0 });
		expect(sum(split)).toBe(100);
	});

	it('splits a ticket whose flights all have zero PQP evenly, with the leftover on the last', () => {
		const split = shares(1000, [
			flight(B, '2101-04-02', 0),
			flight(C, '2101-04-03', 0),
			flight(A, '2101-04-01', 0)
		]);
		expect(split).toEqual({ [A]: 333, [B]: 333, [C]: 334 });
		expect(sum(split)).toBe(1000);
	});

	it('re-splits when a PQP is corrected, because nothing is stored', () => {
		const before = [flight(A, '2101-06-01', 100), flight(B, '2101-06-02', 100)];
		expect(shares(5001, before)).toEqual({ [A]: 2500, [B]: 2501 });
		const corrected = [before[0], { ...before[1], pqp: 400 }];
		expect(shares(5001, corrected)).toEqual({ [A]: 1000, [B]: 4001 });
	});

	it('is exact for the largest airfare a number holds, where a float product would round', () => {
		const airfare = Number.MAX_SAFE_INTEGER;
		const split = shares(airfare, [
			flight(A, '2101-07-01', 3),
			flight(B, '2101-07-02', 7),
			flight(C, '2101-07-03', 11)
		]);
		const exact = (pqp: number) => (BigInt(airfare) * BigInt(pqp)) / 21n;
		expect(BigInt(split[A])).toBe(exact(3));
		expect(BigInt(split[B])).toBe(exact(7));
		expect(Object.values(split).reduce((total, cents) => total + BigInt(cents), 0n)).toBe(
			BigInt(airfare)
		);
	});

	it('gives no shares for no flights', () => {
		expect(splitAirfare(100, []).size).toBe(0);
	});

	it.each([0, -1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1])(
		'refuses an airfare of %s cents',
		(airfare) => {
			expect(() => splitAirfare(airfare, [flight(A, '2101-01-01', 1)])).toThrow(RangeError);
		}
	);

	it.each([-1, 0.5, Number.NaN])('refuses a PQP of %s', (pqp) => {
		expect(() => splitAirfare(100, [flight(A, '2101-01-01', pqp)])).toThrow(RangeError);
	});

	it('refuses one flight twice', () => {
		expect(() =>
			splitAirfare(100, [flight(A, '2101-01-01', 1), flight(A, '2101-01-02', 1)])
		).toThrow(RangeError);
	});
});

function priceFlight(id: string, values: Partial<PriceFlight> = {}): PriceFlight {
	return {
		id,
		departureDate: '2101-08-01',
		flightNumber: 100,
		pqp: 250,
		ticketId: null,
		ticketAirfareCents: null,
		priceCents: null,
		currency: 'USD',
		...values
	};
}

function onTicket(
	id: string,
	departureDate: string,
	pqp: number,
	values: Partial<PriceFlight> = {}
): PriceFlight {
	return priceFlight(id, {
		departureDate,
		pqp,
		ticketId: TICKET,
		ticketAirfareCents: 30001,
		...values
	});
}

function prices(flights: PriceFlight[]) {
	return Object.fromEntries(flightPrices(flights));
}

describe('flightPrices', () => {
	it("gives a flight on a ticket its share, the ticket's other flights included", () => {
		expect(
			prices([onTicket(A, '2101-08-01', 100), onTicket(B, '2101-08-02', 200), priceFlight(C)])
		).toEqual({
			[A]: { cents: 10000, source: 'ticket' },
			[B]: { cents: 20001, source: 'ticket' },
			[C]: { cents: 25000, source: 'estimate' }
		});
	});

	it('gives a share over a typed price, so a real price from the ticket wins', () => {
		expect(prices([onTicket(A, '2101-08-01', 100, { priceCents: 777 })])).toEqual({
			[A]: { cents: 30001, source: 'ticket' }
		});
	});

	it('gives a flight on a ticket with zero PQP a share of nothing, which is not an estimate', () => {
		expect(prices([onTicket(A, '2101-08-01', 100), onTicket(B, '2101-08-02', 0)])).toEqual({
			[A]: { cents: 30001, source: 'ticket' },
			[B]: { cents: 0, source: 'ticket' }
		});
	});

	it('splits each ticket on its own', () => {
		expect(
			prices([
				onTicket(A, '2101-08-01', 1),
				onTicket(B, '2101-08-02', 1, { ticketId: OTHER_TICKET, ticketAirfareCents: 501 }),
				onTicket(C, '2101-08-03', 1),
				onTicket(D, '2101-08-04', 1, { ticketId: OTHER_TICKET, ticketAirfareCents: 501 })
			])
		).toEqual({
			[A]: { cents: 15000, source: 'ticket' },
			[B]: { cents: 250, source: 'ticket' },
			[C]: { cents: 15001, source: 'ticket' },
			[D]: { cents: 251, source: 'ticket' }
		});
	});

	it('re-splits a ticket when one of its PQP is corrected', () => {
		const flights = [onTicket(A, '2101-08-01', 100), onTicket(B, '2101-08-02', 200)];
		expect(prices(flights)[A]).toEqual({ cents: 10000, source: 'ticket' });
		expect(prices([{ ...flights[0], pqp: 400 }, flights[1]])).toEqual({
			[A]: { cents: 20000, source: 'ticket' },
			[B]: { cents: 10001, source: 'ticket' }
		});
	});

	it('gives a flight on no ticket its typed price in US dollars', () => {
		expect(prices([priceFlight(A, { priceCents: 45678 })])).toEqual({
			[A]: { cents: 45678, source: 'typed' }
		});
	});

	it('counts a typed price of zero as no price, so it is estimated, or has none at zero PQP', () => {
		expect(
			prices([
				priceFlight(A, { priceCents: 0, pqp: 250 }),
				priceFlight(B, { priceCents: 0, pqp: 0 })
			])
		).toEqual({ [A]: { cents: 25000, source: 'estimate' }, [B]: null });
	});

	it('counts a typed price in another currency as no price', () => {
		expect(
			prices([
				priceFlight(A, { priceCents: 45678, currency: 'EUR' }),
				priceFlight(B, { priceCents: 45678, currency: 'EUR', pqp: 0 })
			])
		).toEqual({ [A]: { cents: 25000, source: 'estimate' }, [B]: null });
	});

	it('estimates a flight with no price at its PQP in dollars', () => {
		expect(prices([priceFlight(A, { pqp: 1234 })])).toEqual({
			[A]: { cents: 1234 * CENTS_PER_DOLLAR, source: 'estimate' }
		});
		expect(estimatedPrice(1)).toEqual({ cents: 100, source: 'estimate' });
	});

	it('gives a flight with no price and zero PQP no price and no estimate', () => {
		expect(prices([priceFlight(A, { pqp: 0 })])).toEqual({ [A]: null });
		expect(estimatedPrice(0)).toBeNull();
	});

	it('treats a ticket that is not saved as no ticket', () => {
		expect(
			prices([
				priceFlight(A, { ticketId: TICKET, priceCents: 999 }),
				priceFlight(B, { ticketId: TICKET })
			])
		).toEqual({
			[A]: { cents: 999, source: 'typed' },
			[B]: { cents: 25000, source: 'estimate' }
		});
	});

	it('refuses the flights of one ticket with two airfares', () => {
		expect(() =>
			flightPrices([
				onTicket(A, '2101-08-01', 1),
				onTicket(B, '2101-08-02', 1, { ticketAirfareCents: 1 })
			])
		).toThrow(RangeError);
	});
});
