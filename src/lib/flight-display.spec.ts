import { describe, expect, it } from 'vitest';
import {
	cabinLabel,
	describeFlight,
	flightToFormValues,
	formatCount,
	formatFareClass,
	formatFlightNumber,
	formatDollarsPerMile,
	formatFlightPrice,
	formatFlownMiles,
	formatPqpPerDollar,
	formatPrice,
	flightCount,
	formatTicket,
	ratiosOfFlight,
	splitPrice,
	summarizeTickets,
	toCostFlight
} from './flight-display.ts';
import { parseFlightForm, type FlightFormValue } from './flight-form.ts';

describe('formatPrice', () => {
	it('shows US dollars with a dollar sign and no code', () => {
		expect(formatPrice(12345, 'USD')).toBe('$123.45');
		expect(formatPrice(0, 'USD')).toBe('$0.00');
		expect(formatPrice(5, 'USD')).toBe('$0.05');
	});

	it('shows another currency as the amount and its code', () => {
		expect(formatPrice(12345, 'EUR')).toBe('123.45 EUR');
		expect(formatPrice(123450, 'EUR')).toBe('1,234.50 EUR');
	});

	it('groups the whole-dollar part with commas', () => {
		expect(formatPrice(99999, 'USD')).toBe('$999.99');
		expect(formatPrice(100000, 'USD')).toBe('$1,000.00');
		expect(formatPrice(123456705, 'USD')).toBe('$1,234,567.05');
	});

	it('does not lose precision on a large amount', () => {
		expect(formatPrice(Number.MAX_SAFE_INTEGER, 'USD')).toBe('$90,071,992,547,409.91');
	});
});

describe('splitPrice', () => {
	it('splits a price into the mark before, the figures and the mark after, which join unchanged', () => {
		const cases: [number | null, string, [string, string, string]][] = [
			[12345, 'USD', ['$', '123.45', '']],
			[123456705, 'USD', ['$', '1,234,567.05', '']],
			[0, 'USD', ['$', '0.00', '']],
			[123450, 'EUR', ['', '1,234.50', ' EUR']],
			[null, 'USD', ['', '', '']]
		];
		for (const [cents, currency, parts] of cases) {
			const text = formatPrice(cents, currency);
			const split = splitPrice(text);
			expect([split.before, split.figures, split.after]).toEqual(parts);
			expect(split.before + split.figures + split.after).toBe(text);
		}
	});

	it('keeps a text with no figures whole, as the figures', () => {
		expect(splitPrice('—')).toEqual({ before: '', figures: '—', after: '' });
	});
});

describe('formatCount', () => {
	it('leaves small values alone and groups larger ones', () => {
		expect(formatCount(0)).toBe('0');
		expect(formatCount(999)).toBe('999');
		expect(formatCount(1000)).toBe('1,000');
		expect(formatCount(1234)).toBe('1,234');
		expect(formatCount(Number.MAX_SAFE_INTEGER)).toBe('9,007,199,254,740,991');
	});

	it('writes a negative value with the minus sign U+2212, not a hyphen (card #130)', () => {
		expect(formatCount(-5)).toBe('\u22125');
		expect(formatCount(-250)).toBe('\u2212250');
		expect(formatCount(-1234)).toBe('\u22121,234');
		expect(formatCount(-0)).toBe('0');
	});
});

describe('cabinLabel', () => {
	it('gives each cabin the one name that every page shows (cards #167 and #168)', () => {
		expect(cabinLabel('economy')).toBe('Economy');
		expect(cabinLabel('premium_economy')).toBe('Economy Plus');
		expect(cabinLabel('premium_plus')).toBe('Premium Plus');
		expect(cabinLabel('business')).toBe('Polaris');
		expect(cabinLabel('first')).toBe('First');
	});
});

describe('formatFlownMiles', () => {
	it('shows a dash for null and commas for thousands', () => {
		expect(formatFlownMiles(null)).toBe('—');
		expect(formatFlownMiles(910)).toBe('910');
		expect(formatFlownMiles(1234567)).toBe('1,234,567');
	});
});

describe('formatFlightNumber', () => {
	it('shows the digits with no thousands comma', () => {
		expect(formatFlightNumber(1)).toBe('1');
		expect(formatFlightNumber(1234)).toBe('1234');
		expect(formatFlightNumber(9999)).toBe('9999');
	});

	it('shows a dash when the number is not known', () => {
		expect(formatFlightNumber(null)).toBe('—');
	});
});

describe('describeFlight', () => {
	const flight = {
		departureDate: '2199-11-30',
		origin: 'ZZA',
		destination: 'ZZB',
		flightNumber: 4321
	};

	it('names a flight by its number, date and route', () => {
		expect(describeFlight(flight)).toBe('flight 4321 on 2199-11-30 from ZZA to ZZB');
	});

	it('leaves the number out when it is not known', () => {
		expect(describeFlight({ ...flight, flightNumber: null })).toBe(
			'the flight on 2199-11-30 from ZZA to ZZB'
		);
	});
});

describe('unknown cabin, fare class and price', () => {
	it('shows each as blank', () => {
		expect(cabinLabel(null)).toBe('');
		expect(formatFareClass(null)).toBe('');
		expect(formatPrice(null, 'USD')).toBe('');
		expect(formatPrice(null, 'EUR')).toBe('');
	});

	it('shows a known fare class as stored', () => {
		expect(formatFareClass('Y')).toBe('Y');
	});
});

describe('flightToFormValues', () => {
	// The flight is fictional: real airport codes, which the rules require, on a date far in the past.
	const flight: FlightFormValue = {
		departureDate: '1901-03-04',
		origin: 'ORD',
		destination: 'DEN',
		flightNumber: 4321,
		cabin: 'premium_economy',
		fareClass: 'W',
		priceCents: 100000,
		pqp: 1200,
		pqf: true,
		flownMiles: 5000
	};

	/** Submits the values as the form would: every field that is not empty. */
	function submit(values: Record<string, string>) {
		const form = new FormData();
		for (const [name, value] of Object.entries(values)) if (value !== '') form.set(name, value);
		return parseFlightForm(form);
	}

	it('turns a saved flight into the form text and back into the same flight', () => {
		const values = flightToFormValues(flight);
		expect(values.flightNumber).toBe('4321');
		expect(values.cabin).toBe('premium_economy');
		expect(values.fareClass).toBe('W');
		expect(values.priceCents).toBe('1000.00');
		expect(values.pqf).toBe('on');
		// The form has no miles field, so a saved flight's miles do not come back from it, and the
		// server works them out from the airports (card #185).
		expect(values).not.toHaveProperty('flownMiles');
		expect(submit(values)).toEqual({ ok: true, value: { ...flight, flownMiles: null } });
	});

	it('shows an empty flight number for an old row that has none', () => {
		const values = flightToFormValues({ ...flight, flightNumber: null });
		expect(values.flightNumber).toBe('');
		const result = submit(values);
		expect(result.ok).toBe(false);
		if (!result.ok) expect(Object.keys(result.errors)).toEqual(['flightNumber']);
	});

	it('shows an unchecked PQF for a flight without one', () => {
		const values = flightToFormValues({ ...flight, pqf: false, flownMiles: null });
		expect(values.pqf).toBe('');
	});

	it('shows an unknown cabin, fare class and price as empty, and the form saves them as null', () => {
		const unknown = { ...flight, cabin: null, fareClass: null, priceCents: null };
		const values = flightToFormValues(unknown);
		expect(values).toEqual({
			...flightToFormValues(flight),
			cabin: '',
			fareClass: '',
			priceCents: ''
		});
		expect(submit(values)).toEqual({ ok: true, value: { ...unknown, flownMiles: null } });
	});

	it('shows a zero price as 0.00, not as empty', () => {
		expect(flightToFormValues({ ...flight, priceCents: 0 }).priceCents).toBe('0.00');
	});

	it('never writes the minus sign U+2212, which is a number column’s (card #130)', () => {
		const values = flightToFormValues({ ...flight, pqp: -1200 });
		expect(values.pqp).toBe('-1200');
	});
});

// Card #185. Every figure is made up.
describe('the ratios of a saved flight', () => {
	const flight = {
		priceCents: 39782,
		estimatedPriceCents: null,
		pqp: 402,
		cabin: 'first' as const,
		flownMiles: 1445
	};

	it('takes the real price, a share included, and marks an estimate only for a flight with none', () => {
		expect(toCostFlight(flight)).toEqual({
			priceCents: 39782,
			isEstimate: false,
			pqp: 402,
			cabin: 'first',
			flownMiles: 1445
		});
		const estimated = { ...flight, priceCents: null, estimatedPriceCents: 40200 };
		expect(toCostFlight(estimated)).toMatchObject({ priceCents: 40200, isEstimate: true });
		const none = { ...flight, priceCents: null };
		expect(toCostFlight(none)).toMatchObject({ priceCents: null, isEstimate: false });
	});

	it('gives PQP per dollar in hundredths and dollars per mile in cents rounded up', () => {
		// 402 PQP over $397.82 is 1.01, and $397.82 over 1,445 miles is 27.5 cents, rounded up to 28.
		expect(ratiosOfFlight(flight)).toEqual({ pqpPerDollarHundredths: 101, centsPerMile: 28 });
	});

	it('gives an estimate no PQP per dollar, and still a dollars per mile', () => {
		const estimated = { ...flight, priceCents: null, estimatedPriceCents: 40200 };
		// $402.00 over 1,445 miles is 27.8 cents, rounded up to 28.
		expect(ratiosOfFlight(estimated)).toEqual({ pqpPerDollarHundredths: null, centsPerMile: 28 });
	});

	it('leaves out a ratio with nothing behind it', () => {
		expect(ratiosOfFlight({ ...flight, flownMiles: null })).toEqual({
			pqpPerDollarHundredths: 101,
			centsPerMile: null
		});
		expect(ratiosOfFlight({ ...flight, priceCents: null })).toEqual({
			pqpPerDollarHundredths: null,
			centsPerMile: null
		});
		// A price of zero counts as no price.
		expect(ratiosOfFlight({ ...flight, priceCents: 0 })).toEqual({
			pqpPerDollarHundredths: null,
			centsPerMile: null
		});
	});

	it('gives no ratio, and does not throw, for a flight with a negative PQP', () => {
		expect(ratiosOfFlight({ ...flight, pqp: -250 })).toEqual({
			pqpPerDollarHundredths: null,
			centsPerMile: null
		});
	});

	it('words each ratio, or leaves it blank, with no zero or dash in its place', () => {
		expect(formatPqpPerDollar(101)).toBe('1.01');
		expect(formatPqpPerDollar(5)).toBe('0.05');
		expect(formatPqpPerDollar(123456)).toBe('1,234.56');
		expect(formatPqpPerDollar(null)).toBe('');
		expect(formatDollarsPerMile(28)).toBe('$0.28');
		expect(formatDollarsPerMile(102)).toBe('$1.02');
		expect(formatDollarsPerMile(null)).toBe('');
	});
});

describe('formatFlightPrice', () => {
	it('shows a price as formatPrice does, and an estimate in dollars followed by est.', () => {
		const base = { priceCents: 28840, currency: 'USD', estimatedPriceCents: null };
		expect(formatFlightPrice(base)).toBe('$288.40');
		expect(formatFlightPrice({ ...base, currency: 'EUR' })).toBe('288.40 EUR');
		expect(formatFlightPrice({ ...base, priceCents: null, estimatedPriceCents: 65500 })).toBe(
			'$655.00 est.'
		);
		expect(formatFlightPrice({ ...base, priceCents: null })).toBe('');
	});

	it('splits so that est. is the mark after the figures', () => {
		expect(splitPrice('$655.00 est.')).toEqual({ before: '$', figures: '655.00', after: ' est.' });
	});
});

describe('tickets in a flight list', () => {
	const A = '5b1f3a7c-2d4e-4f60-8a1b-9c0d1e2f3a4b';
	const B = '6c2a4b8d-3e5f-4a71-9b2c-0d1e2f3a4b5c';

	it('adds up each ticket’s shares into its airfare and counts its flights, from the list alone', () => {
		const tickets = summarizeTickets([
			{ ticketId: A, priceCents: 39782 },
			{ ticketId: null, priceCents: 5000 },
			{ ticketId: B, priceCents: 100 },
			{ ticketId: A, priceCents: 88668 },
			{ ticketId: null, priceCents: null }
		]);
		expect(tickets.size).toBe(2);
		expect(tickets.get(A)).toEqual({ airfareCents: 128450, flights: 2 });
		expect(tickets.get(B)).toEqual({ airfareCents: 100, flights: 1 });
	});

	it('words a ticket as its airfare and its number of flights, as a flight’s own page names it', () => {
		expect(formatTicket(128450, 2)).toBe('$1,284.50, 2 flights');
		expect(formatTicket(128450, 1)).toBe('$1,284.50, 1 flight');
		expect(formatTicket(12345678, 12)).toBe('$123,456.78, 12 flights');
	});

	it('words the flight list’s Ticket cell as the number of flights alone (card #188)', () => {
		expect(flightCount(2)).toBe('2 flights');
		expect(flightCount(1)).toBe('1 flight');
		expect(flightCount(1234)).toBe('1,234 flights');
	});
});
