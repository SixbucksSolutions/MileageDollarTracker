import { describe, it, expect } from 'vitest';
import {
	CABINS,
	emptyFlightFormValues,
	flightToFormValues,
	formatCents,
	isRealDate,
	parseFlightForm,
	parsePriceCents,
	parseWholeNumber
} from './flight-form';
import type { FlightFormValue } from './flight-form';

// All data here is fictional: made-up routes on dates far in the past or the future.
const GOOD: Record<string, string> = {
	departureDate: '2199-11-30',
	origin: 'AAA',
	destination: 'BBB',
	flightNumber: '1234',
	cabin: 'economy',
	fareClass: 'Y',
	priceCents: '123.45',
	pqp: '250',
	pqf: 'on',
	flownMiles: '1,000'
};

function formOf(overrides: Record<string, string | null> = {}): FormData {
	const form = new FormData();
	for (const [name, value] of Object.entries({ ...GOOD, ...overrides })) {
		if (value !== null) form.set(name, value);
	}
	return form;
}

function errorsOf(overrides: Record<string, string | null>): Record<string, string> {
	const result = parseFlightForm(formOf(overrides));
	if (result.ok) throw new Error('Expected the form to be rejected.');
	return result.errors;
}

function valueOf(overrides: Record<string, string | null> = {}): FlightFormValue {
	const result = parseFlightForm(formOf(overrides));
	if (!result.ok) throw new Error(`Expected the form to pass: ${JSON.stringify(result.errors)}`);
	return result.value;
}

describe('parseFlightForm', () => {
	it('returns the contract fields for a good form', () => {
		expect(valueOf()).toEqual({
			departureDate: '2199-11-30',
			origin: 'AAA',
			destination: 'BBB',
			flightNumber: 1234,
			cabin: 'economy',
			fareClass: 'Y',
			priceCents: 12345,
			pqp: 250,
			pqf: true,
			flownMiles: 1000
		});
	});

	it('does not return an id', () => {
		expect('id' in valueOf()).toBe(false);
	});

	it('keeps the submitted text and reports no error for the good fields', () => {
		const result = parseFlightForm(formOf({ origin: 'aa', priceCents: 'abc' }));
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(Object.keys(result.errors).sort()).toEqual(['origin', 'priceCents']);
		expect(result.values).toEqual({ ...GOOD, origin: 'aa', priceCents: 'abc' });
	});

	it('reports every bad field at once, keyed by the camelCase field name', () => {
		const errors = errorsOf({
			departureDate: '',
			origin: '',
			destination: '',
			flightNumber: '',
			cabin: '',
			fareClass: '',
			priceCents: '',
			pqp: '',
			flownMiles: '0'
		});
		expect(Object.keys(errors).sort()).toEqual([
			'cabin',
			'departureDate',
			'destination',
			'fareClass',
			'flightNumber',
			'flownMiles',
			'origin',
			'pqp',
			'priceCents'
		]);
		for (const message of Object.values(errors)) {
			expect(message).toMatch(/^[A-Z]/);
		}
	});

	it('treats a missing field and a file upload as empty text', () => {
		const form = formOf({ origin: null });
		form.set('destination', new File(['x'], 'x.txt'));
		const result = parseFlightForm(form);
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.values.origin).toBe('');
		expect(result.values.destination).toBe('');
		expect(result.errors.origin).toBeDefined();
		expect(result.errors.destination).toBeDefined();
	});
});

describe('departure date', () => {
	it.each(['2000-02-29', '2400-02-29', '2024-02-29', '1901-03-04', '2199-12-31', '1000-01-01'])(
		'accepts %s',
		(date) => {
			expect(valueOf({ departureDate: date }).departureDate).toBe(date);
			expect(isRealDate(date)).toBe(true);
		}
	);

	it.each([
		['2023-02-29', 'not a leap year'],
		['2100-02-29', 'a century that is not a leap year'],
		['2023-13-01', 'month 13'],
		['2023-00-10', 'month 00'],
		['2023-01-00', 'day 00'],
		['2023-04-31', 'April has 30 days'],
		['2023-01-32', 'day 32'],
		['0999-12-31', 'a year before 1000'],
		['0000-01-01', 'year 0000'],
		['99-01-01', 'a two-digit year'],
		['12345-01-01', 'a five-digit year'],
		['2023-1-5', 'no zero padding'],
		['2023/01/05', 'wrong separator'],
		['01-05-2023', 'wrong order'],
		['2023-01-05T00:00:00Z', 'a UTC timestamp'],
		['', 'empty'],
		['soon', 'text']
	])('rejects %s (%s)', (date, why) => {
		expect(errorsOf({ departureDate: date }).departureDate, why).toMatch(/^Enter a real date/);
		expect(isRealDate(date)).toBe(false);
	});

	it('does not accept a trailing newline', () => {
		expect(isRealDate('2023-01-05\n')).toBe(false);
	});

	it('trims surrounding whitespace', () => {
		expect(valueOf({ departureDate: '  1901-03-04  ' }).departureDate).toBe('1901-03-04');
	});
});

describe('airports', () => {
	it('trims and upper-cases', () => {
		const value = valueOf({ origin: ' aaa ', destination: 'bBb' });
		expect(value.origin).toBe('AAA');
		expect(value.destination).toBe('BBB');
	});

	it.each(['AA', 'AAAA', 'A1A', 'A A', '123', '', 'ÄÄÄ', 'ßßß', 'AA-'])('rejects %j', (code) => {
		expect(errorsOf({ origin: code }).origin).toMatch(/three-letter airport code/);
		expect(errorsOf({ destination: code }).destination).toMatch(/three-letter airport code/);
	});

	it('does not turn a non-ASCII letter into an ASCII one', () => {
		expect(errorsOf({ origin: 'ß' }).origin).toBeDefined();
		expect(errorsOf({ origin: 'ſſſ' }).origin).toBeDefined();
		expect(errorsOf({ origin: 'ııı' }).origin).toBeDefined();
	});

	it('requires the origin and destination to differ, after upper-casing', () => {
		expect(errorsOf({ origin: 'AAA', destination: 'AAA' }).destination).toBe(
			'The destination is the same as the origin.'
		);
		expect(errorsOf({ origin: 'aaa', destination: ' AAA' }).destination).toMatch(
			/is the same as the origin/
		);
	});

	it('does not add a same-airport error when the origin itself is bad', () => {
		const errors = errorsOf({ origin: 'A', destination: 'A' });
		expect(errors.origin).toBeDefined();
		expect(errors.destination).toBeDefined();
		expect(errors.destination).not.toMatch(/is the same as the origin/);
	});
});

describe('airline', () => {
	it('is not read from the form, whatever field name it is submitted under', () => {
		const value = valueOf({
			operatingCarrier: 'ZZ',
			marketingCarrier: 'Z9',
			airline: 'ZQ',
			carrier: 'ZX'
		});
		expect(value).toEqual(valueOf());
		expect(JSON.stringify(value)).not.toMatch(/arrier|airline|ZZ|Z9|ZQ|ZX/);
	});

	it('is not a field of the form values', () => {
		expect(Object.keys(emptyFlightFormValues())).not.toContain('operatingCarrier');
		expect(Object.keys(emptyFlightFormValues())).not.toContain('marketingCarrier');
		expect(Object.keys(emptyFlightFormValues())).not.toContain('airline');
	});

	it('is not reported as an error when a bad carrier is submitted', () => {
		expect(Object.keys(errorsOf({ operatingCarrier: '!', origin: '' }))).toEqual(['origin']);
	});
});

describe('flight number', () => {
	it.each([
		['1', 1],
		['9999', 9999],
		['1234', 1234],
		['10', 10],
		[' 42 ', 42]
	])('accepts %j', (flightNumber, expected) => {
		expect(valueOf({ flightNumber }).flightNumber).toBe(expected);
	});

	it.each(['', '   ', null])('asks for a number when it is %j', (flightNumber) => {
		expect(errorsOf({ flightNumber }).flightNumber).toBe(
			'Enter the flight number, a whole number from 1 to 9999.'
		);
	});

	it.each([
		['0', 'zero'],
		['00', 'zeros'],
		['0123', 'a leading zero'],
		['10000', 'five digits'],
		['99999', 'five digits'],
		['12.0', 'a decimal point'],
		['1.5', 'a fraction'],
		['1e3', 'an exponent'],
		['+5', 'a plus sign'],
		['-5', 'a minus sign'],
		['0x10', 'a hex prefix'],
		['1,234', 'a thousands comma'],
		['12 34', 'a space inside'],
		['ab', 'letters'],
		['１２３', 'full-width digits'],
		['٣٤', 'Arabic-Indic digits']
	])('rejects %j (%s)', (flightNumber) => {
		expect(errorsOf({ flightNumber }).flightNumber).toBe(
			'Enter the flight number as a whole number from 1 to 9999, with no leading zero.'
		);
	});

	it('words its messages without a lowercase start', () => {
		for (const flightNumber of ['', '0']) {
			expect(errorsOf({ flightNumber }).flightNumber).toMatch(/^[A-Z]/);
		}
	});
});

describe('fare class', () => {
	it('trims and upper-cases', () => {
		expect(valueOf({ fareClass: ' k ' }).fareClass).toBe('K');
	});

	it.each(['', 'YY', '1', '-', 'ß'])('rejects the fare class %j', (code) => {
		expect(errorsOf({ fareClass: code }).fareClass).toMatch(/one-letter fare class/);
	});
});

describe('cabin', () => {
	it.each(CABINS.map((c) => c.value))('accepts %s', (cabin) => {
		expect(valueOf({ cabin }).cabin).toBe(cabin);
	});

	it.each(['', 'Economy', 'coach', 'premium economy', 'economy,first'])('rejects %j', (cabin) => {
		expect(errorsOf({ cabin }).cabin).toBe('Choose a cabin.');
	});

	it('lists the four cabins with labels', () => {
		expect(CABINS.map((c) => c.value)).toEqual(['economy', 'premium_economy', 'business', 'first']);
		for (const cabin of CABINS) expect(cabin.label).toMatch(/^[A-Z]/);
	});
});

describe('currency', () => {
	it('is not read from the form: a submitted currency changes nothing', () => {
		for (const currency of ['EUR', 'US', 'USDD', '$', '', 'ßßß']) {
			const result = parseFlightForm(formOf({ currency }));
			expect(result).toEqual(parseFlightForm(formOf({ currency: null })));
			expect(result.ok).toBe(true);
			if (result.ok) expect('currency' in result.value).toBe(false);
		}
	});

	it('is not in the values a rejected form hands back', () => {
		const result = parseFlightForm(formOf({ currency: 'EUR', origin: '' }));
		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect('currency' in result.values).toBe(false);
			expect('currency' in result.errors).toBe(false);
		}
	});
});

describe('parsePriceCents', () => {
	it.each([
		['123.45', 12345],
		['$1,234.50', 123450],
		['1,234.56', 123456],
		['1234.56', 123456],
		['0', 0],
		['0.00', 0],
		['$0.01', 1],
		['0.1', 10],
		['0.10', 10],
		['.5', 50],
		['$.5', 50],
		['.05', 5],
		['12', 1200],
		['12.5', 1250],
		['12.50', 1250],
		['$12', 1200],
		['1,000', 100000],
		['12,345,678.90', 1234567890],
		['  99.99  ', 9999],
		// Values where a float would lose a cent.
		['0.07', 7],
		['0.29', 29],
		['1.15', 115],
		['19.99', 1999],
		['4.35', 435],
		['8.2', 820],
		// The largest amount that fits.
		['90,071,992,547,409.91', Number.MAX_SAFE_INTEGER]
	])('converts %j to %d cents', (input, cents) => {
		expect(parsePriceCents(input)).toEqual({ value: cents });
	});

	it.each([
		['1.005', /at most two decimal places/],
		['1.234', /at most two decimal places/],
		['0.001', /at most two decimal places/],
		['$1,234.5678', /at most two decimal places/],
		['', /Enter the price/],
		['   ', /Enter the price/],
		['-5', /Enter a price of zero or more/],
		['-0.01', /Enter a price of zero or more/],
		['$-5', /Enter a price of zero or more/],
		['−5', /Enter a price of zero or more/],
		['(5.00)', /Enter a price of zero or more/],
		['abc', /Enter the price/],
		['$', /Enter the price/],
		['.', /Enter the price/],
		['$.', /Enter the price/],
		['12.', /Enter the price/],
		['1.2.3', /Enter the price/],
		['1e3', /Enter the price/],
		['0x10', /Enter the price/],
		['+5', /Enter the price/],
		['5 USD', /Enter the price/],
		['1 234', /Enter the price/],
		['1,23', /Enter the price/],
		['1,2345', /Enter the price/],
		['1234,567', /Enter the price/],
		[',123', /Enter the price/],
		['1,,234', /Enter the price/],
		['1,234,', /Enter the price/],
		['1,23,456', /Enter the price/],
		['1,234.5,6', /Enter the price/],
		['$$5', /Enter the price/],
		['5$', /Enter the price/],
		['007', /Enter the price/],
		['00.50', /Enter the price/],
		['0,123', /Enter the price/],
		['１２', /Enter the price/],
		['NaN', /Enter the price/],
		['Infinity', /Enter the price/]
	])('rejects %j', (input, message) => {
		const result = parsePriceCents(input);
		expect('error' in result).toBe(true);
		if ('error' in result) expect(result.error).toMatch(message);
	});

	it('rejects an amount beyond Number.MAX_SAFE_INTEGER cents, in the form', () => {
		// The parser does not limit the amount, and the rule for the price does. This is one cent more
		// than the largest safe integer.
		for (const price of [
			'90,071,992,547,409.92',
			'90071992547409.92',
			'99999999999999999999999999999999.99',
			'9'.repeat(5000)
		]) {
			expect(errorsOf({ priceCents: price }).priceCents, price).toBe('The price is too large.');
		}
		expect(valueOf({ priceCents: '90071992547409.91' }).priceCents).toBe(Number.MAX_SAFE_INTEGER);
	});

	it('gives the same cents whatever the comma and dollar-sign decoration', () => {
		const plain = parsePriceCents('1234567.89');
		expect(parsePriceCents('1,234,567.89')).toEqual(plain);
		expect(parsePriceCents('$1,234,567.89')).toEqual(plain);
		expect(parsePriceCents('$1234567.89')).toEqual(plain);
	});

	it('is used by the form for the priceCents field', () => {
		expect(valueOf({ priceCents: '$1,234.50' }).priceCents).toBe(123450);
		expect(errorsOf({ priceCents: '1.005' }).priceCents).toMatch(/at most two decimal places/);
		expect(errorsOf({ priceCents: '' }).priceCents).toBeDefined();
	});
});

describe('parseWholeNumber', () => {
	it.each([
		['0', 0],
		['7', 7],
		['250', 250],
		['1,000', 1000],
		['12,345,678', 12345678],
		['  42  ', 42],
		[String(Number.MAX_SAFE_INTEGER), Number.MAX_SAFE_INTEGER]
	])('accepts %j as %d', (input, n) => {
		expect(parseWholeNumber(input)).toEqual({ value: n });
	});

	it.each([
		'',
		'1.5',
		'1.0',
		'.5',
		'1e3',
		'1E3',
		'-1',
		'+1',
		'0x10',
		'0b1',
		'007',
		'01',
		'1 000',
		'1,00',
		'1,0000',
		',100',
		'1,',
		'abc',
		'NaN',
		'Infinity',
		'１２'
	])('rejects %j as a syntax error', (input) => {
		expect(parseWholeNumber(input)).toEqual({ error: 'syntax' });
	});

	it('does not limit the value, which the rule for the field does', () => {
		expect(parseWholeNumber('9'.repeat(400))).toEqual({ value: Infinity });
		const beyond = parseWholeNumber(String(Number.MAX_SAFE_INTEGER + 1));
		expect('value' in beyond && beyond.value > Number.MAX_SAFE_INTEGER).toBe(true);
		expect(errorsOf({ pqp: '9'.repeat(400) }).pqp).toBe('The PQP is too large.');
		expect(errorsOf({ flownMiles: '9'.repeat(400) }).flownMiles).toBe(
			'The flown miles are too large.'
		);
	});
});

describe('PQP', () => {
	it('accepts zero, whole numbers and thousands commas', () => {
		expect(valueOf({ pqp: '0' }).pqp).toBe(0);
		expect(valueOf({ pqp: '1,250' }).pqp).toBe(1250);
		expect(valueOf({ pqp: ' 80 ' }).pqp).toBe(80);
	});

	it.each(['1.5', '1e3', '-1', '0x10', 'abc', '1,25', '007'])('rejects %j', (pqp) => {
		expect(errorsOf({ pqp }).pqp).toMatch(/whole number of zero or more/);
	});

	it('requires a value, because the field is not optional', () => {
		expect(errorsOf({ pqp: '' }).pqp).toMatch(/Enter the PQP earned/);
		expect(errorsOf({ pqp: null }).pqp).toMatch(/Enter the PQP earned/);
	});

	it('rejects a value beyond the safe integers', () => {
		expect(errorsOf({ pqp: '9007199254740992' }).pqp).toBe('The PQP is too large.');
	});
});

describe('PQF', () => {
	it('is true when the checkbox is present and false when it is absent', () => {
		expect(valueOf({ pqf: 'on' }).pqf).toBe(true);
		expect(valueOf({ pqf: 'yes' }).pqf).toBe(true);
		expect(valueOf({ pqf: null }).pqf).toBe(false);
	});

	it('shows the box checked again after a failed submit only when it was checked', () => {
		const checked = parseFlightForm(formOf({ origin: '' }));
		const unchecked = parseFlightForm(formOf({ origin: '', pqf: null }));
		if (checked.ok || unchecked.ok) throw new Error('Expected both forms to be rejected.');
		expect(checked.values.pqf).toBe('on');
		expect(unchecked.values.pqf).toBe('');
	});
});

describe('flown miles', () => {
	it('is null when empty, blank or missing', () => {
		expect(valueOf({ flownMiles: '' }).flownMiles).toBeNull();
		expect(valueOf({ flownMiles: '  ' }).flownMiles).toBeNull();
		expect(valueOf({ flownMiles: null }).flownMiles).toBeNull();
	});

	it('accepts whole numbers above zero and thousands commas', () => {
		expect(valueOf({ flownMiles: '1' }).flownMiles).toBe(1);
		expect(valueOf({ flownMiles: '2,451' }).flownMiles).toBe(2451);
		expect(valueOf({ flownMiles: '2451' }).flownMiles).toBe(2451);
	});

	it('rejects zero', () => {
		expect(errorsOf({ flownMiles: '0' }).flownMiles).toMatch(/Enter flown miles above zero/);
	});

	it.each(['1.5', '1e3', '-1', '0x10', 'abc', '1,00', '00'])('rejects %j', (flownMiles) => {
		expect(errorsOf({ flownMiles }).flownMiles).toBeDefined();
	});

	it('rejects a value beyond the safe integers', () => {
		expect(errorsOf({ flownMiles: '9007199254740992' }).flownMiles).toBe(
			'The flown miles are too large.'
		);
	});
});

describe('formatCents', () => {
	it.each([
		[0, '0.00'],
		[1, '0.01'],
		[10, '0.10'],
		[99, '0.99'],
		[100, '1.00'],
		[12345, '123.45'],
		[123450, '1234.50'],
		[Number.MAX_SAFE_INTEGER, '90071992547409.91']
	])('formats %d as %s', (cents, text) => {
		expect(formatCents(cents)).toBe(text);
	});

	it.each([-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1])(
		'throws for %d',
		(cents) => {
			expect(() => formatCents(cents)).toThrow(RangeError);
		}
	);

	it('round-trips through parsePriceCents', () => {
		for (const cents of [0, 1, 7, 10, 99, 100, 101, 12345, 99999999, Number.MAX_SAFE_INTEGER]) {
			expect(parsePriceCents(formatCents(cents))).toEqual({ value: cents });
		}
	});
});

describe('form values helpers', () => {
	it('starts an empty form with every field empty', () => {
		const values = emptyFlightFormValues();
		expect(Object.values(values).filter((v) => v !== '')).toEqual([]);
		expect('currency' in values).toBe(false);
	});

	it('turns a saved flight into the form text and back into the same flight', () => {
		const flight: FlightFormValue = {
			departureDate: '1901-03-04',
			origin: 'AAA',
			destination: 'BBB',
			flightNumber: 4321,
			cabin: 'premium_economy',
			fareClass: 'W',
			priceCents: 100000,
			pqp: 1200,
			pqf: true,
			flownMiles: 5000
		};
		const values = flightToFormValues(flight);
		expect(values.flightNumber).toBe('4321');
		expect(values.priceCents).toBe('1000.00');
		expect(values.pqf).toBe('on');
		expect(values.flownMiles).toBe('5000');
		const form = new FormData();
		for (const [name, value] of Object.entries(values)) if (value !== '') form.set(name, value);
		expect(parseFlightForm(form)).toEqual({ ok: true, value: flight });
	});

	it('shows an empty flight number for an old row that has none', () => {
		const values = flightToFormValues({ ...valueOf(), flightNumber: null });
		expect(values.flightNumber).toBe('');
		const form = new FormData();
		for (const [name, value] of Object.entries(values)) if (value !== '') form.set(name, value);
		const result = parseFlightForm(form);
		expect(result.ok).toBe(false);
		if (!result.ok) expect(Object.keys(result.errors)).toEqual(['flightNumber']);
	});

	it('shows no flown miles and an unchecked PQF for a flight without them', () => {
		const values = flightToFormValues({
			...valueOf(),
			pqf: false,
			flownMiles: null
		});
		expect(values.pqf).toBe('');
		expect(values.flownMiles).toBe('');
	});
});
