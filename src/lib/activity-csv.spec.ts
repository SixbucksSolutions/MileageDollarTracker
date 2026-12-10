import { describe, expect, it } from 'vitest';
import {
	parseActivityCsv,
	parseActivityDate,
	parseActivityNumber,
	REQUIRED_COLUMNS,
	type ActivityRow
} from './activity-csv.ts';

// Every value here is fictional: carrier ZZ, flight 9999, airports AAA and BBB, dates in 1901 and 2099.

const HEADER = 'Transaction Date,Activity Type,Description,PQF,PQP,PQM,PQS,PQD,Miles';

/** The reason for a row whose Activity Type is a flight and whose Description is not. */
const NOT_A_FLIGHT =
	'The activity is a flight, but its Description is not a carrier, a number and a route.';

/** One row of the documented format, with a date, a type, a description, PQF and PQP. */
function row(date: string, type: string, description: string, pqf = '', pqp = ''): string {
	return `${date},${type},${description},${pqf},${pqp},,,,`;
}

function rowsOf(text: string): readonly ActivityRow[] {
	const result = parseActivityCsv(text);
	if (!result.ok) throw new Error(result.message);
	return result.rows;
}

function refusal(text: string): string {
	const result = parseActivityCsv(text);
	if (result.ok) throw new Error('The file was not refused.');
	return result.message;
}

describe('the kinds of row', () => {
	it('reads a flight', () => {
		const rows = rowsOf(
			[HEADER, row('2099-01-01', 'Flight', 'ZZ 9999 AAA - BBB', '1', '500')].join('\n')
		);
		expect(rows).toEqual([
			{
				kind: 'flight',
				line: 2,
				activityType: 'Flight',
				date: '2099-01-01',
				carrier: 'ZZ',
				flightNumber: 9999,
				origin: 'AAA',
				destination: 'BBB',
				pqp: 500,
				pqf: 1
			}
		]);
	});

	it('reads non-flight activity that earns PQP', () => {
		const rows = rowsOf(
			[HEADER, row('2099-02-03', 'Purchase', 'A fictional upgrade', '0', '120')].join('\n')
		);
		expect(rows).toMatchObject([{ kind: 'pqp-activity', line: 2, pqp: 120 }]);
	});

	it('reads other activity', () => {
		const rows = rowsOf(
			[HEADER, row('2099-02-03', 'Partner', 'A fictional award mileage bonus', '0', '0')].join('\n')
		);
		expect(rows).toEqual([
			{
				kind: 'other',
				line: 2,
				activityType: 'Partner',
				description: 'A fictional award mileage bonus'
			}
		]);
	});

	it('reads a bad row, with its line and a reason', () => {
		const rows = rowsOf(
			[HEADER, row('not a date', 'Flight', 'ZZ 9999 AAA - BBB', '1', '500')].join('\n')
		);
		expect(rows).toEqual([
			{
				kind: 'bad',
				line: 2,
				activityType: 'Flight',
				reason: 'The Transaction Date is not a date in a known format.'
			}
		]);
	});

	it('keeps the rows in the order of the file, each with its own line', () => {
		const rows = rowsOf(
			[
				HEADER,
				row('2099-01-01', 'Flight', 'ZZ 9999 AAA - BBB', '1', '500'),
				row('2099-01-02', 'Purchase', 'A fictional purchase', '0', '50'),
				row('2099-01-03', 'Partner', 'A fictional bonus', '0', ''),
				row('2099-01-04', 'Flight', 'ZZ 9998 BBB - AAA', '1', '400'),
				row('nope', 'Flight', 'ZZ 9997 BBB - AAA', '1', '400')
			].join('\n')
		);
		expect(rows.map((r) => [r.kind, r.line])).toEqual([
			['flight', 2],
			['pqp-activity', 3],
			['other', 4],
			['flight', 5],
			['bad', 6]
		]);
	});
});

describe('non-flight activity that earns PQP', () => {
	it('carries its date, description, PQP and PQF', () => {
		const rows = rowsOf(
			[
				HEADER,
				row('2099-02-03', 'Purchase', 'A fictional upgrade', '0', '120'),
				row('2099-02-04', 'Partner', 'A fictional partner segment', '1.0', '80'),
				row('2099-02-05', 'Purchase', 'A fictional upgrade', '', '30')
			].join('\n')
		);
		expect(rows).toEqual([
			{
				kind: 'pqp-activity',
				line: 2,
				activityType: 'Purchase',
				date: '2099-02-03',
				description: 'A fictional upgrade',
				pqp: 120,
				pqf: 0
			},
			{
				kind: 'pqp-activity',
				line: 3,
				activityType: 'Partner',
				date: '2099-02-04',
				description: 'A fictional partner segment',
				pqp: 80,
				pqf: 1
			},
			{
				kind: 'pqp-activity',
				line: 4,
				activityType: 'Purchase',
				date: '2099-02-05',
				description: 'A fictional upgrade',
				pqp: 30,
				pqf: 0
			}
		]);
	});

	it('is a bad row when its PQF is not 0 or 1, or not a number', () => {
		const rows = rowsOf(
			[
				HEADER,
				row('2099-02-03', 'Purchase', 'A fictional upgrade', '2', '120'),
				row('2099-02-03', 'Purchase', 'A fictional upgrade', 'one', '120'),
				row('2099-02-03', 'Purchase', 'A fictional upgrade', '0.5', '120')
			].join('\n')
		);
		expect(rows).toEqual([
			{ kind: 'bad', line: 2, activityType: 'Purchase', reason: 'The PQF is not 0 or 1.' },
			{ kind: 'bad', line: 3, activityType: 'Purchase', reason: 'The PQF is not a number.' },
			{ kind: 'bad', line: 4, activityType: 'Purchase', reason: 'The PQF is not 0 or 1.' }
		]);
	});

	it('is a bad row, not other activity, when it earns a PQF and no PQP', () => {
		const reason =
			'The activity earned a PQF and no PQP, and PQP activity needs PQP other than 0, so it is not imported.';
		const rows = rowsOf(
			[
				HEADER,
				row('2099-02-03', 'Partner', 'A fictional segment', '1.0', '0.0'),
				row('2099-02-03', 'Partner', 'A fictional segment', '1', ''),
				row('2099-02-03', 'Partner', 'A fictional segment', 'x', '0')
			].join('\n')
		);
		expect(rows).toEqual([
			{ kind: 'bad', line: 2, activityType: 'Partner', reason },
			{ kind: 'bad', line: 3, activityType: 'Partner', reason },
			{ kind: 'bad', line: 4, activityType: 'Partner', reason: 'The PQF is not a number.' }
		]);
	});

	it('is a row that is not a flight and whose PQP is not 0, negative PQP included', () => {
		const rows = rowsOf(
			[
				HEADER,
				row('2099-02-03', 'Purchase', 'A fictional refund', '0', '-120'),
				row('2099-02-03', 'Purchase', 'A fictional fraction', '0', '0.5')
			].join('\n')
		);
		expect(rows.map((r) => r.kind)).toEqual(['pqp-activity', 'pqp-activity']);
	});

	it('is other activity when the PQP is blank or 0, in any spelling of 0', () => {
		const rows = rowsOf(
			[
				HEADER,
				row('2099-02-03', 'Partner', 'A fictional bonus', '0', ''),
				row('2099-02-03', 'Partner', 'A fictional bonus', '0', '  '),
				row('2099-02-03', 'Partner', 'A fictional bonus', '0', '0'),
				row('2099-02-03', 'Partner', 'A fictional bonus', '0', '0.00')
			].join('\n')
		);
		expect(rows.map((r) => r.kind)).toEqual(['other', 'other', 'other', 'other']);
	});

	it('is a bad row when the PQP is not a number or the date is unreadable', () => {
		const rows = rowsOf(
			[
				HEADER,
				row('2099-02-03', 'Purchase', 'A fictional upgrade', '0', 'twelve'),
				row('2099-13-03', 'Purchase', 'A fictional upgrade', '0', '12')
			].join('\n')
		);
		expect(rows).toEqual([
			{ kind: 'bad', line: 2, activityType: 'Purchase', reason: 'The PQP is not a number.' },
			{
				kind: 'bad',
				line: 3,
				activityType: 'Purchase',
				reason: 'The Transaction Date is not a date in a known format.'
			}
		]);
	});

	it('does not need a readable date when the row is other activity', () => {
		const rows = rowsOf(
			[HEADER, row('someday', 'Partner', 'A fictional bonus', '0', '0')].join('\n')
		);
		expect(rows.map((r) => r.kind)).toEqual(['other']);
	});
});

describe('a flight', () => {
	it('needs a flight Activity Type as well as a flight Description', () => {
		const rows = rowsOf(
			[
				HEADER,
				row('2099-01-01', 'Airline', 'ZZ 9999 AAA - BBB', '1.0', '500.0'),
				row('2099-01-01', 'Flight', 'ZZ 9999 AAA - BBB', '1', '500')
			].join('\n')
		);
		expect(rows.map((r) => r.kind)).toEqual(['flight', 'flight']);
	});

	it('is non-flight PQP activity, not a flight, under another Activity Type, whatever the Description', () => {
		const rows = rowsOf(
			[
				HEADER,
				row('2099-01-01', 'Non-Air', 'ZZ 9999 AAA - BBB', '0.0', '50.0'),
				row('2099-01-02', 'Award', 'ZZ 9999 AAA - BBB', '0.0', '50.0'),
				row('2099-01-03', '', 'ZZ 9999 AAA - BBB', '1.0', '500.0'),
				row('2099-01-04', 'Something nobody has seen', 'ZZ 9999 AAA - BBB', '1', '500')
			].join('\n')
		);
		expect(rows).toMatchObject([
			{ kind: 'pqp-activity', line: 2, activityType: 'Non-Air', description: 'ZZ 9999 AAA - BBB' },
			{ kind: 'pqp-activity', line: 3, activityType: 'Award' },
			{ kind: 'pqp-activity', line: 4, activityType: '', pqp: 500 },
			{ kind: 'pqp-activity', line: 5 }
		]);
	});

	it('is other activity, not a flight, under another Activity Type when its PQP is 0 or blank', () => {
		const rows = rowsOf(
			[
				HEADER,
				row('2099-01-01', 'Award', 'ZZ 9999 AAA - BBB', '0.0', '0.0'),
				row('2099-01-02', 'Non-Air', 'ZZ 9999 AAA - BBB', '0.0', ''),
				row('2099-01-03', '', 'ZZ 9999 AAA - BBB', '', '0')
			].join('\n')
		);
		expect(rows.map((r) => r.kind)).toEqual(['other', 'other', 'other']);
	});

	it('is a bad row under another Activity Type only for an unreadable date or PQP', () => {
		const rows = rowsOf(
			[
				HEADER,
				row('nope', 'Non-Air', 'ZZ 9999 AAA - BBB', '0.0', '50.0'),
				row('2099-01-01', 'Award', 'ZZ 9999 AAA - BBB', '0.0', 'x')
			].join('\n')
		);
		expect(rows.map((r) => r.kind)).toEqual(['bad', 'bad']);
	});

	it('ignores extra white space and lower case, and returns capitals', () => {
		const rows = rowsOf(
			[HEADER, row('2099-01-01', 'Flight', '  zz   9999\taaa-bbb  ', '1', '500')].join('\n')
		);
		expect(rows[0]).toMatchObject({
			kind: 'flight',
			carrier: 'ZZ',
			origin: 'AAA',
			destination: 'BBB'
		});
	});

	it('reads the flight number as an integer, leading zeros dropped', () => {
		const rows = rowsOf(
			[
				HEADER,
				row('2099-01-01', 'Flight', 'ZZ 0007 AAA - BBB', '1', '5'),
				row('2099-01-01', 'Flight', 'ZZ 7 AAA - BBB', '1', '5'),
				row('2099-01-01', 'Flight', 'ZZ 1234 AAA - BBB', '1', '5')
			].join('\n')
		);
		expect(rows.map((r) => (r.kind === 'flight' ? r.flightNumber : null))).toEqual([7, 7, 1234]);
	});

	it('takes a carrier of two letters, or of a letter and a digit either way round', () => {
		const rows = rowsOf(
			[
				HEADER,
				row('2099-01-01', 'Flight', 'Z9 9999 AAA - BBB', '1', '5'),
				row('2099-01-01', 'Flight', '9Z 9999 AAA - BBB', '1', '5'),
				row('2099-01-01', 'Airline', '99 9999 AAA - BBB', '1', '5'),
				row('2099-01-01', 'Airline', 'ZZZ 9999 AAA - BBB', '1', '5')
			].join('\n')
		);
		expect(
			rows.map((r) => (r.kind === 'flight' ? r.carrier : r.kind === 'bad' ? r.reason : r.kind))
		).toEqual(['Z9', '9Z', NOT_A_FLIGHT, NOT_A_FLIGHT]);
	});

	it('is not a flight when the number, the airports or the separator are wrong', () => {
		const rows = rowsOf(
			[
				HEADER,
				row('2099-01-01', 'Airline', 'ZZ 99999 AAA - BBB'),
				row('2099-01-01', 'Airline', 'ZZ 9999 AA - BBB'),
				row('2099-01-01', 'Airline', 'ZZ 9999 AAAA - BBB'),
				row('2099-01-01', 'Airline', 'ZZ 9999 AAA to BBB'),
				row('2099-01-01', 'Airline', 'ZZ AAA - BBB')
			].join('\n')
		);
		expect(rows.map((r) => (r.kind === 'bad' ? r.reason : r.kind))).toEqual(
			Array(5).fill(NOT_A_FLIGHT)
		);
	});

	it('is a bad row when the flight number is 0', () => {
		const rows = rowsOf(
			[HEADER, row('2099-01-01', 'Flight', 'ZZ 0000 AAA - BBB', '1', '5')].join('\n')
		);
		expect(rows).toMatchObject([{ kind: 'bad', reason: 'The flight number is 0.' }]);
	});

	it('is a bad row when the PQP or the PQF is not a number, or the PQF is not 0 or 1', () => {
		const rows = rowsOf(
			[
				HEADER,
				row('2099-01-01', 'Flight', 'ZZ 9999 AAA - BBB', '1', 'x'),
				row('2099-01-01', 'Flight', 'ZZ 9999 AAA - BBB', 'x', '5'),
				row('2099-01-01', 'Flight', 'ZZ 9999 AAA - BBB', '2', '5'),
				row('2099-01-01', 'Flight', 'ZZ 9999 AAA - BBB', '-1', '5'),
				row('2099-01-01', 'Flight', 'ZZ 9999 AAA - BBB', '0.5', '5')
			].join('\n')
		);
		expect(rows.map((r) => (r.kind === 'bad' ? r.reason : r.kind))).toEqual([
			'The PQP is not a number.',
			'The PQF is not a number.',
			'The PQF is not 0 or 1.',
			'The PQF is not 0 or 1.',
			'The PQF is not 0 or 1.'
		]);
	});

	it('reads a blank PQF and PQP as 0, and a PQF of 0 as a flight', () => {
		const rows = rowsOf(
			[
				HEADER,
				row('2099-01-01', 'Flight', 'ZZ 9999 AAA - BBB', '', ''),
				row('2099-01-01', 'Flight', 'ZZ 9999 AAA - BBB', '0', '0')
			].join('\n')
		);
		expect(rows).toMatchObject([
			{ kind: 'flight', pqf: 0, pqp: 0 },
			{ kind: 'flight', pqf: 0, pqp: 0 }
		]);
	});

	it('reads PQP with a thousands separator, a sign and decimals', () => {
		const rows = rowsOf(
			[
				HEADER,
				row('2099-01-01', 'Flight', 'ZZ 9999 AAA - BBB', '1', '"1,234"'),
				row('2099-01-01', 'Flight', 'ZZ 9999 AAA - BBB', '1', '+500'),
				row('2099-01-01', 'Flight', 'ZZ 9999 AAA - BBB', '1', '-500'),
				row('2099-01-01', 'Flight', 'ZZ 9999 AAA - BBB', '1', '"1,234.0"')
			].join('\n')
		);
		expect(rows.map((r) => (r.kind === 'flight' ? r.pqp : null))).toEqual([1234, 500, -500, 1234]);
	});

	it('is a bad row when a flight has a PQP with a fraction, and keeps the line', () => {
		const rows = rowsOf(
			[
				HEADER,
				row('2099-01-01', 'Airline', 'ZZ 9999 AAA - BBB', '1.0', '123.5'),
				row('2099-01-01', 'Airline', 'ZZ 9999 AAA - BBB', '1.0', '"1,234.25"'),
				row('2099-01-01', 'Airline', 'ZZ 9999 AAA - BBB', '1.0', '123.0')
			].join('\n')
		);
		expect(rows).toMatchObject([
			{ kind: 'bad', line: 2, reason: 'The PQP is not a whole number.' },
			{ kind: 'bad', line: 3, reason: 'The PQP is not a whole number.' },
			{ kind: 'flight', line: 4, pqp: 123 }
		]);
	});

	it('is a bad row when a flight has a PQF with a fraction', () => {
		const rows = rowsOf(
			[HEADER, row('2099-01-01', 'Airline', 'ZZ 9999 AAA - BBB', '0.5', '5.0')].join('\n')
		);
		expect(rows).toMatchObject([{ kind: 'bad', reason: 'The PQF is not 0 or 1.' }]);
	});

	it('returns the carrier as written, with no mapping to another code', () => {
		const rows = rowsOf(
			[HEADER, row('2099-01-01', 'Airline', 'ZY 9999 AAA - BBB', '1.0', '5.0')].join('\n')
		);
		expect(rows).toMatchObject([{ kind: 'flight', carrier: 'ZY' }]);
	});

	it('is a bad row when the Activity Type is Airline and the Description is not a flight', () => {
		const rows = rowsOf(
			[
				HEADER,
				row('2099-01-01', 'Airline', 'A fictional purchase', '0.0', '50.0'),
				row('2099-01-01', 'airline', 'A fictional purchase', '0.0', '0.0'),
				row('2099-01-01', ' AIRLINE ', '', '0.0', '')
			].join('\n')
		);
		expect(rows.map((r) => [r.kind, r.line])).toEqual([
			['bad', 2],
			['bad', 3],
			['bad', 4]
		]);
	});

	it('does not take Airline inside another Activity Type, nor Non-Air or Award, for a flight', () => {
		const rows = rowsOf(
			[
				HEADER,
				row('2099-01-01', 'Airline Partner', 'A fictional purchase', '0.0', '0.0'),
				row('2099-01-01', 'Non-Air', 'A fictional purchase', '0.0', '0.0'),
				row('2099-01-01', 'Award', 'A fictional purchase', '0.0', '0.0')
			].join('\n')
		);
		expect(rows.map((r) => r.kind)).toEqual(['other', 'other', 'other']);
	});

	it('is a bad row when the Activity Type says flight and the Description is not one', () => {
		const rows = rowsOf(
			[HEADER, row('2099-01-01', 'Flight', 'Something else', '1', '5')].join('\n')
		);
		expect(rows).toMatchObject([{ kind: 'bad', line: 2 }]);
	});
});

describe('dates', () => {
	it('reads each format into YYYY-MM-DD', () => {
		const cases: [string, string][] = [
			['2099-01-02', '2099-01-02'],
			['2099-1-2', '2099-01-02'],
			['2099-01-02T10:30:00', '2099-01-02'],
			['2099-01-02 10:30', '2099-01-02'],
			['2099-01-02 9:05:07', '2099-01-02'],
			['2099/01/02', '2099-01-02'],
			['1/2/2099', '2099-01-02'],
			['01/02/2099', '2099-01-02'],
			['12/31/1901', '1901-12-31'],
			['Jan 2, 2099', '2099-01-02'],
			['Jan. 2, 2099', '2099-01-02'],
			['January 2, 2099', '2099-01-02'],
			['Sept 2 2099', '2099-09-02'],
			['2 Jan 2099', '2099-01-02'],
			['02 January 2099', '2099-01-02'],
			['  1/2/2099  ', '2099-01-02']
		];
		for (const [input, expected] of cases) expect(parseActivityDate(input), input).toBe(expected);
	});

	it('reads a slash date month first', () => {
		expect(parseActivityDate('3/4/2099')).toBe('2099-03-04');
		expect(parseActivityDate('13/4/2099')).toBeNull();
	});

	it('refuses a day that is not on the calendar, and any other text', () => {
		const refused = [
			'2099-02-30',
			'2099-00-10',
			'2099-13-01',
			'2099-04-31',
			'2/29/2099',
			'Feb 30, 2099',
			'Foo 2, 2099',
			'Ma 2, 2099',
			'99-01-02',
			'2099-01-02 junk',
			'2099-01-02T10',
			'2099-01-02 10:30 junk',
			'',
			'tomorrow'
		];
		for (const input of refused) expect(parseActivityDate(input), input).toBeNull();
	});

	it('knows a leap day', () => {
		expect(parseActivityDate('2096-02-29')).toBe('2096-02-29');
		expect(parseActivityDate('2/29/1904')).toBe('1904-02-29');
		expect(parseActivityDate('2099-02-29')).toBeNull();
	});

	it('makes a flight with an invalid calendar date a bad row', () => {
		const rows = rowsOf(
			[HEADER, row('2099-02-30', 'Flight', 'ZZ 9999 AAA - BBB', '1', '5')].join('\n')
		);
		expect(rows).toMatchObject([{ kind: 'bad' }]);
	});
});

describe('numbers', () => {
	it('reads the plausible spellings', () => {
		const cases: [string, number][] = [
			['0', 0],
			['', 0],
			['  ', 0],
			['5', 5],
			['+5', 5],
			['-5', -5],
			['−5', -5],
			['1,234', 1234],
			['12,345,678', 12345678],
			['1,234.56', 1234.56],
			['0.5', 0.5],
			['.5', 0.5],
			['-0', 0]
		];
		for (const [input, expected] of cases) {
			const value = parseActivityNumber(input);
			expect(value, input).toBe(expected);
			expect(Object.is(value, -0), input).toBe(false);
		}
	});

	it('refuses what is not a number, and a thousands separator in the wrong place', () => {
		for (const input of [
			'x',
			'1,23',
			'1,2345',
			',123',
			'12,34,567',
			'1.2.3',
			'5 5',
			'--5',
			'1e3',
			'$5',
			'5-'
		])
			expect(parseActivityNumber(input), input).toBeNull();
	});
});

describe('the header', () => {
	it('refuses a file with a missing column, naming it', () => {
		const text = [
			'Transaction Date,Activity Type,Description,PQF,PQP,PQM,PQS,Miles',
			'a,b,c,d,e,f,g,h'
		].join('\n');
		expect(refusal(text)).toBe('The header is missing the column PQD.');
	});

	it('names every missing column', () => {
		expect(refusal('Transaction Date,Description\nx,y')).toBe(
			'The header is missing the columns Activity Type, PQF, PQP, PQM, PQS, PQD, Miles.'
		);
	});

	it('does not put a value from the file in a refusal', () => {
		expect(refusal('Secret One,Secret Two\nx,y')).not.toContain('Secret');
	});

	it('refuses a column named twice', () => {
		expect(refusal(`${HEADER},PQP\n`)).toBe('The header names the column PQP more than once.');
	});

	it('refuses an empty file, and one of only blank lines', () => {
		expect(refusal('')).toMatch(/^The file has no header row\./);
		expect(refusal('\n\r\n\n')).toMatch(/^The file has no header row\./);
		expect(refusal('\uFEFF')).toMatch(/^The file has no header row\./);
	});

	it('refuses a header that cannot be read', () => {
		expect(refusal('"Transaction Date')).toMatch(/^The header row cannot be read/);
	});

	it('accepts the columns in another order, and extra columns, matched by name', () => {
		const text = [
			'Miles,Extra,PQD,PQS,PQM,PQP,PQF,Description,Activity Type,Transaction Date',
			'9,x,0,0,0,500,1,ZZ 9999 AAA - BBB,Flight,2099-01-01',
			'9,x,0,0,0,50,0,A fictional purchase,Purchase,2099-01-02'
		].join('\n');
		expect(rowsOf(text)).toMatchObject([
			{ kind: 'flight', line: 2, date: '2099-01-01', pqp: 500, pqf: 1, origin: 'AAA' },
			{
				kind: 'pqp-activity',
				line: 3,
				date: '2099-01-02',
				pqp: 50,
				description: 'A fictional purchase'
			}
		]);
	});

	it('matches names ignoring case and extra spaces', () => {
		const text = [
			' transaction  date ,ACTIVITY TYPE,description,pqf,pqp,pqm,pqs,pqd,miles',
			'2099-01-01,Flight,ZZ 9999 AAA - BBB,1,5,,,,'
		].join('\n');
		expect(rowsOf(text)).toMatchObject([{ kind: 'flight' }]);
	});

	it('lists the documented columns', () => {
		expect(REQUIRED_COLUMNS.join(',')).toBe(HEADER);
	});
});

describe('the real format, written with fictional values', () => {
	// Every field, the header included, is in double quotes. Activity Type is Airline, Non-Air or
	// Award, PQF and PQP have one decimal place, and dates are YYYY-MM-DD.
	const quoted = (...fields: string[]) => fields.map((field) => `"${field}"`).join(',');

	it('reads a full row of each of the three kinds', () => {
		const text = [
			quoted(...REQUIRED_COLUMNS),
			quoted(
				'2099-01-01',
				'Airline',
				'ZZ 9999 AAA - BBB',
				'1.0',
				'123.0',
				'1000.0',
				'1.0',
				'0.0',
				'1500'
			),
			quoted(
				'2099-01-02',
				'Non-Air',
				'A fictional purchase',
				'0.0',
				'45.0',
				'0.0',
				'0.0',
				'0.0',
				'0'
			),
			quoted('2099-01-03', 'Award', 'A fictional award', '0.0', '0.0', '0.0', '0.0', '0.0', '250')
		].join('\n');
		expect(rowsOf(text)).toEqual([
			{
				kind: 'flight',
				line: 2,
				activityType: 'Airline',
				date: '2099-01-01',
				carrier: 'ZZ',
				flightNumber: 9999,
				origin: 'AAA',
				destination: 'BBB',
				pqp: 123,
				pqf: 1
			},
			{
				kind: 'pqp-activity',
				line: 3,
				activityType: 'Non-Air',
				date: '2099-01-02',
				description: 'A fictional purchase',
				pqp: 45,
				pqf: 0
			},
			{ kind: 'other', line: 4, activityType: 'Award', description: 'A fictional award' }
		]);
	});
});

describe('the file', () => {
	const body = [
		HEADER,
		row('2099-01-01', 'Flight', 'ZZ 9999 AAA - BBB', '1', '500'),
		row('2099-01-02', 'Flight', 'ZZ 9998 BBB - AAA', '1', '400')
	];

	it('reads LF, CRLF and CR line endings the same', () => {
		const lf = rowsOf(body.join('\n'));
		expect(lf).toHaveLength(2);
		expect(rowsOf(body.join('\r\n'))).toEqual(lf);
		expect(rowsOf(body.join('\r'))).toEqual(lf);
	});

	it('reads a byte-order mark', () => {
		expect(rowsOf('\uFEFF' + body.join('\n'))).toEqual(rowsOf(body.join('\n')));
	});

	it('ignores a trailing blank line, one or several, in either line ending', () => {
		const plain = rowsOf(body.join('\n'));
		expect(rowsOf(body.join('\n') + '\n')).toEqual(plain);
		expect(rowsOf(body.join('\r\n') + '\r\n')).toEqual(plain);
		expect(rowsOf(body.join('\n') + '\n\n\n')).toEqual(plain);
	});

	it('skips a blank line in the middle, and a row of only commas, and still counts lines', () => {
		const text = [
			HEADER,
			'',
			',,,,,,,,',
			row('2099-01-01', 'Flight', 'ZZ 9999 AAA - BBB', '1', '500')
		].join('\n');
		expect(rowsOf(text)).toMatchObject([{ kind: 'flight', line: 4 }]);
	});

	it('returns no rows for a file with only a header', () => {
		expect(rowsOf(HEADER)).toEqual([]);
		expect(rowsOf(HEADER + '\n')).toEqual([]);
		expect(rowsOf(HEADER + '\r\n')).toEqual([]);
		expect(rowsOf('\uFEFF' + HEADER + '\r\n')).toEqual([]);
	});

	it('reads the last row without a line ending', () => {
		expect(rowsOf(body.join('\n'))).toHaveLength(2);
	});
});

describe('quoting', () => {
	it('reads quoted fields with commas and doubled quotes', () => {
		const text = [
			HEADER,
			'2099-01-01,Purchase,"A fictional ""upgrade"", with a comma",0,120,,,,'
		].join('\n');
		expect(rowsOf(text)).toMatchObject([
			{ kind: 'pqp-activity', description: 'A fictional "upgrade", with a comma', pqp: 120 }
		]);
	});

	it('reads a flight whose fields are all quoted', () => {
		const text = [HEADER, '"2099-01-01","Flight","ZZ 9999 AAA - BBB","1","500","","","",""'].join(
			'\n'
		);
		expect(rowsOf(text)).toMatchObject([{ kind: 'flight', pqp: 500 }]);
	});

	it('reads a quoted empty field, and an empty quoted field at the end of the line', () => {
		const text = [HEADER, '2099-01-01,Partner,"",0,"",,,,""'].join('\n');
		expect(rowsOf(text)).toMatchObject([{ kind: 'other', description: '' }]);
	});

	it('counts physical lines when a quoted field spans lines, in LF and CRLF', () => {
		for (const eol of ['\n', '\r\n']) {
			const text = [
				HEADER,
				'2099-01-01,Purchase,"A fictional' + eol + 'two-line description",0,120,,,,',
				row('2099-01-02', 'Flight', 'ZZ 9999 AAA - BBB', '1', '500'),
				'2099-01-03,Purchase,"One' + eol + 'two' + eol + 'three",0,10,,,,',
				'not a date,Flight,ZZ 9999 AAA - BBB,1,5,,,,'
			].join(eol);
			expect(
				rowsOf(text).map((r) => [r.kind, r.line]),
				JSON.stringify(eol)
			).toEqual([
				['pqp-activity', 2],
				['flight', 4],
				['pqp-activity', 5],
				['bad', 8]
			]);
		}
	});

	it('returns a description that spans lines on one line', () => {
		const text = [
			HEADER,
			'2099-01-01,Purchase,"A fictional\r\n  two-line description",0,120,,,,'
		].join('\n');
		expect(rowsOf(text)).toMatchObject([{ description: 'A fictional two-line description' }]);
	});

	it('makes a bad row of a quote in the middle of a field, and goes on with the next line', () => {
		const text = [
			HEADER,
			'2099-01-01,Pur"chase,x,0,5,,,,',
			row('2099-01-02', 'Flight', 'ZZ 9999 AAA - BBB', '1', '5')
		].join('\n');
		expect(rowsOf(text)).toMatchObject([
			{ kind: 'bad', line: 2, reason: 'A quote appears in the middle of a field.' },
			{ kind: 'flight', line: 3 }
		]);
	});

	it('makes a bad row of text after a closing quote, and goes on with the next line', () => {
		const text = [
			HEADER,
			'2099-01-01,"Purchase"x,x,0,5,,,,',
			row('2099-01-02', 'Flight', 'ZZ 9999 AAA - BBB', '1', '5')
		].join('\n');
		expect(rowsOf(text)).toMatchObject([
			{ kind: 'bad', line: 2, reason: 'Text follows a closing quote.' },
			{ kind: 'flight', line: 3 }
		]);
	});

	it('makes a bad row of a quote that is never closed, which takes the rest of the file', () => {
		const text = [
			HEADER,
			row('2099-01-01', 'Flight', 'ZZ 9999 AAA - BBB', '1', '5'),
			'2099-01-02,Purchase,"never closed,0,5,,,,',
			'more'
		].join('\n');
		const rows = rowsOf(text);
		expect(rows).toHaveLength(2);
		expect(rows[1]).toMatchObject({ kind: 'bad', line: 3 });
	});
});

describe('bad rows', () => {
	it('refuses a row with fewer fields than the header, or more non-empty ones', () => {
		const text = [
			HEADER,
			'2099-01-01,Flight,ZZ 9999 AAA - BBB,1,500',
			'2099-01-01,Flight,ZZ 9999 AAA - BBB,1,500,,,,,extra'
		].join('\n');
		expect(rowsOf(text)).toMatchObject([
			{ kind: 'bad', line: 2, reason: 'The row has 5 fields, and the header has 9.' },
			{ kind: 'bad', line: 3, reason: 'The row has 10 fields, and the header has 9.' }
		]);
	});

	it('accepts empty fields after the last column', () => {
		const text = [HEADER, '2099-01-01,Flight,ZZ 9999 AAA - BBB,1,500,,,,,,'].join('\n');
		expect(rowsOf(text)).toMatchObject([{ kind: 'flight' }]);
	});

	it('does not put a value from the file in any reason', () => {
		const secret = 'SECRETVALUE';
		const text = [
			HEADER,
			`${secret},Flight,ZZ 9999 AAA - BBB,1,500,,,,`,
			`2099-01-01,Flight,ZZ 9999 AAA - BBB,${secret},500,,,,`,
			`2099-01-01,Flight,ZZ 9999 AAA - BBB,1,${secret},,,,`,
			`2099-01-01,Purchase,${secret},0,${secret},,,,`,
			`2099-01-01,Flight,${secret},0,5,,,,`,
			`2099-01-01,${secret},${secret}`,
			`2099-01-01,Flight,ZZ 9999 AAA - BBB,1,"${secret}`
		].join('\n');
		const rows = rowsOf(text);
		expect(rows.every((r) => r.kind === 'bad')).toBe(true);
		expect(rows.length).toBeGreaterThanOrEqual(6);
		for (const r of rows) if (r.kind === 'bad') expect(r.reason).not.toContain(secret);
	});

	it('keeps the Activity Type on a bad row only when the row has one', () => {
		const rows = rowsOf(
			[HEADER, '2099-01-01', row('x', 'Flight', 'ZZ 9999 AAA - BBB', '1', '5')].join('\n')
		);
		expect(rows).toMatchObject([
			{ kind: 'bad', activityType: null },
			{ kind: 'bad', activityType: 'Flight' }
		]);
	});
});
