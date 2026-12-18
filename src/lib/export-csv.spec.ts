import { describe, expect, it } from 'vitest';
import {
	CSV_CONTENT_TYPE,
	FLIGHT_CSV_FIELDS,
	PQP_ACTIVITY_CSV_FIELDS,
	toCsv
} from './export-csv.ts';

// Every item is fictional: made-up descriptions and ids, and airports from the table on dates far in
// the future.

/** A reader of RFC 4180 CSV, strict enough to check what `toCsv` writes: every row ends in CRLF. */
function parseCsv(text: string): string[][] {
	const rows: string[][] = [];
	let row: string[] = [];
	let field = '';
	let at = 0;
	let quoted = false;
	while (at < text.length) {
		const char = text[at];
		if (quoted) {
			if (char === '"' && text[at + 1] === '"') {
				field += '"';
				at += 2;
			} else if (char === '"') {
				quoted = false;
				at += 1;
			} else {
				field += char;
				at += 1;
			}
		} else if (char === '"') {
			if (field !== '') throw new Error(`A quote inside an unquoted field at ${at}.`);
			quoted = true;
			at += 1;
		} else if (char === ',') {
			row.push(field);
			field = '';
			at += 1;
		} else if (char === '\r' && text[at + 1] === '\n') {
			row.push(field);
			rows.push(row);
			row = [];
			field = '';
			at += 2;
		} else if (char === '\r' || char === '\n') {
			throw new Error(`A bare line break outside quotes at ${at}.`);
		} else {
			field += char;
			at += 1;
		}
	}
	if (quoted) throw new Error('An unterminated quoted field.');
	if (field !== '' || row.length > 0) throw new Error('The last row does not end in CRLF.');
	return rows;
}

const activity = (description: string, pqp: number | null = 12.5, annualRecurring = false) => ({
	id: '7c0d1e2f-3a4b-4c5d-9e6f-1a2b3c4d5e6f',
	activityDate: '2099-01-01',
	description,
	pqp,
	pqf: 0,
	annualRecurring
});

describe('toCsv', () => {
	it('writes only the header row, ending in CRLF, for no items', () => {
		expect(toCsv(PQP_ACTIVITY_CSV_FIELDS, [])).toBe(
			'id,activityDate,description,pqp,pqf,annualRecurring\r\n'
		);
		expect(toCsv(FLIGHT_CSV_FIELDS, [])).toBe(FLIGHT_CSV_FIELDS.join(',') + '\r\n');
	});

	it('writes one row per item, in the order given and the fields’ order, each ending in CRLF', () => {
		const items = [
			{ b: 'second field', a: 'first' },
			{ a: 'x', b: 'y' }
		];
		expect(toCsv(['a', 'b'], items)).toBe('a,b\r\nfirst,second field\r\nx,y\r\n');
	});

	it('ignores a key that is not a field', () => {
		expect(toCsv(['a'], [{ a: 'kept', extra: 'dropped' }])).toBe('a\r\nkept\r\n');
	});

	it.each([
		[
			'a comma',
			'Fictional seat purchase, extra legroom',
			'"Fictional seat purchase, extra legroom"'
		],
		['a double quote', 'Fictional "premium" seat', '"Fictional ""premium"" seat"'],
		['an LF', 'Fictional\nseat', '"Fictional\nseat"'],
		['a CR', 'Fictional\rseat', '"Fictional\rseat"'],
		['a CRLF', 'Fictional\r\nseat', '"Fictional\r\nseat"'],
		['a leading space', ' Fictional seat', '" Fictional seat"'],
		['a trailing space', 'Fictional seat ', '"Fictional seat "'],
		['a leading tab', '\tFictional seat', '"\tFictional seat"'],
		['only a quote', '"', '""""']
	])('quotes a field with %s', (_, description, written) => {
		const csv = toCsv(['description'], [{ description }]);
		expect(csv).toBe(`description\r\n${written}\r\n`);
		expect(parseCsv(csv)).toEqual([['description'], [description]]);
	});

	it.each(['=1+1', '+1', '-1', '@SUM(A1)', "'quoted"])(
		'keeps a field that starts with %s as it is, with no formula guard',
		(description) => {
			expect(toCsv(['description'], [{ description }])).toBe(`description\r\n${description}\r\n`);
		}
	);

	it('does not quote a space inside a field, or an empty string', () => {
		expect(toCsv(['a', 'b'], [{ a: 'Fictional seat purchase', b: '' }])).toBe(
			'a,b\r\nFictional seat purchase,\r\n'
		);
	});

	it('writes null as an empty field', () => {
		expect(toCsv(['a', 'b', 'c'], [{ a: null, b: 'x', c: null }])).toBe('a,b,c\r\n,x,\r\n');
	});

	it('writes booleans as true and false', () => {
		expect(toCsv(['pqf'], [{ pqf: true }, { pqf: false }])).toBe('pqf\r\ntrue\r\nfalse\r\n');
	});

	it('writes numbers as the JSON gives them: negative, one decimal and zero', () => {
		const items = [{ pqp: -60.5 }, { pqp: 12.5 }, { pqp: -3 }, { pqp: 0 }, { pqp: 123456789 }];
		expect(toCsv(['pqp'], items)).toBe('pqp\r\n-60.5\r\n12.5\r\n-3\r\n0\r\n123456789\r\n');
		for (const { pqp } of items) {
			expect(toCsv(['pqp'], [{ pqp }]).split('\r\n')[1]).toBe(JSON.stringify(pqp));
		}
	});

	it('writes a PQP activity row with a comma, a quote and a line break so that it reads back', () => {
		const rows = [
			activity('Fictional seat, "extra"\nlegroom', -60.5),
			activity('Fictional partner credit', 250, true)
		];
		const csv = toCsv(PQP_ACTIVITY_CSV_FIELDS, rows);
		expect(parseCsv(csv)).toEqual([
			[...PQP_ACTIVITY_CSV_FIELDS],
			...rows.map((row) => [
				row.id,
				row.activityDate,
				row.description,
				String(row.pqp),
				'0',
				String(row.annualRecurring)
			])
		]);
	});

	it.each([
		['a missing field', {}],
		['undefined', { a: undefined }],
		['an object', { a: { b: 1 } }],
		['an array', { a: [1] }],
		['NaN', { a: Number.NaN }],
		['Infinity', { a: Number.POSITIVE_INFINITY }],
		['a bigint', { a: 1n }]
	])('throws on %s', (_, item) => {
		expect(() => toCsv(['a'], [item])).toThrow(TypeError);
	});
});

describe('the CSV fields and media type', () => {
	it('lists a flight’s fields in the key order of its JSON, then the two ticket columns', () => {
		expect(FLIGHT_CSV_FIELDS).toEqual([
			'id',
			'departureDate',
			'origin',
			'destination',
			'airline',
			'flightNumber',
			'cabin',
			'fareClass',
			'priceCents',
			'currency',
			'pqp',
			'pqf',
			'flownMiles',
			'estimatedPriceCents',
			'ticket_id',
			'ticket_airfare_cents'
		]);
	});

	it('lists a PQP activity row’s fields in the key order of its JSON', () => {
		expect(PQP_ACTIVITY_CSV_FIELDS).toEqual([
			'id',
			'activityDate',
			'description',
			'pqp',
			'pqf',
			'annualRecurring'
		]);
	});

	it('is UTF-8 text/csv', () => {
		expect(CSV_CONTENT_TYPE).toBe('text/csv; charset=utf-8');
	});
});
