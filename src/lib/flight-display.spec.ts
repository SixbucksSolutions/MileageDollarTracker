import { describe, expect, it } from 'vitest';
import {
	cabinLabel,
	departureYear,
	describeFlight,
	flightToFormValues,
	formatCount,
	formatFareClass,
	formatFlightNumber,
	formatFlownMiles,
	formatPrice,
	groupByYear,
	splitPrice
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

describe('departureYear and groupByYear', () => {
	// Fictional dates far in the future.
	const at = (departureDate: string, id: string) => ({ departureDate, id });

	it('takes the calendar year of the date', () => {
		expect(departureYear('2199-12-31')).toBe('2199');
		expect(departureYear('2198-01-01')).toBe('2198');
	});

	it('groups consecutive flights of one year, keeping their order', () => {
		const flights = [
			at('2199-12-31', 'a'),
			at('2199-01-01', 'b'),
			at('2198-12-31', 'c'),
			at('2197-06-01', 'd')
		];
		expect(groupByYear(flights)).toEqual([
			{ year: '2199', flights: [flights[0], flights[1]] },
			{ year: '2198', flights: [flights[2]] },
			{ year: '2197', flights: [flights[3]] }
		]);
		expect(groupByYear([])).toEqual([]);
	});

	it('never reorders: a year that comes back starts a second group', () => {
		const flights = [at('2199-01-01', 'a'), at('2198-01-01', 'b'), at('2199-02-01', 'c')];
		expect(groupByYear(flights).map((group) => group.year)).toEqual(['2199', '2198', '2199']);
		expect(groupByYear(flights).flatMap((group) => group.flights)).toEqual(flights);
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
});

describe('cabinLabel', () => {
	it('returns the label the form shows', () => {
		expect(cabinLabel('premium_economy')).toBe('Premium economy');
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
		expect(values.flownMiles).toBe('5000');
		expect(submit(values)).toEqual({ ok: true, value: flight });
	});

	it('shows an empty flight number for an old row that has none', () => {
		const values = flightToFormValues({ ...flight, flightNumber: null });
		expect(values.flightNumber).toBe('');
		const result = submit(values);
		expect(result.ok).toBe(false);
		if (!result.ok) expect(Object.keys(result.errors)).toEqual(['flightNumber']);
	});

	it('shows no flown miles and an unchecked PQF for a flight without them', () => {
		const values = flightToFormValues({ ...flight, pqf: false, flownMiles: null });
		expect(values.pqf).toBe('');
		expect(values.flownMiles).toBe('');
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
		expect(submit(values)).toEqual({ ok: true, value: unknown });
	});

	it('shows a zero price as 0.00, not as empty', () => {
		expect(flightToFormValues({ ...flight, priceCents: 0 }).priceCents).toBe('0.00');
	});
});
