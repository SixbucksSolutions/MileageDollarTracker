import { describe, expect, it } from 'vitest';
import { cabinLabel, formatFlownMiles, formatPrice } from './flight-display.ts';

describe('formatPrice', () => {
	it('shows US dollars with a dollar sign and no code', () => {
		expect(formatPrice(12345, 'USD')).toBe('$123.45');
		expect(formatPrice(0, 'USD')).toBe('$0.00');
		expect(formatPrice(5, 'USD')).toBe('$0.05');
	});

	it('shows another currency as the amount and its code', () => {
		expect(formatPrice(12345, 'EUR')).toBe('123.45 EUR');
	});

	it('does not lose precision on a large amount', () => {
		expect(formatPrice(Number.MAX_SAFE_INTEGER, 'USD')).toBe('$90071992547409.91');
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
