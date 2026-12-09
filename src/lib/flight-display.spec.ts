import { describe, expect, it } from 'vitest';
import {
	cabinLabel,
	describeFlight,
	formatCount,
	formatFlightNumber,
	formatFlownMiles,
	formatPrice
} from './flight-display.ts';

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
