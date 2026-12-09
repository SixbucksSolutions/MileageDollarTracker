import { describe, expect, it } from 'vitest';
import { buildAirports, parseCsv, parseCsvRecords, renderModule } from './airports-build.js';

// Fictional rows: the codes, names and places are made up, and so are the coordinates.
const HEADER =
	'"id","ident","type","name","latitude_deg","longitude_deg","elevation_ft","continent","iso_country","iso_region","municipality","scheduled_service","icao_code","iata_code"';

/**
 * @param {{ name?: string, lat?: string, lon?: string, country?: string, city?: string, service?: string, iata?: string, type?: string }} row
 */
function line({
	name = 'Test Field',
	lat = '10.5',
	lon = '-20.25',
	country = 'US',
	city = 'Testville',
	service = 'yes',
	iata = '',
	type = 'large_airport'
}) {
	return `1,"X1","${type}","${name.replaceAll('"', '""')}",${lat},${lon},10,"NA","${country}","US-ZZ","${city}","${service}",,"${iata}"`;
}

/** @param {string[]} rows */
const csv = (...rows) => [HEADER, ...rows].join('\n') + '\n';

describe('parseCsv', () => {
	it('reads quoted fields, doubled quotes, commas and line breaks inside quotes', () => {
		expect(parseCsv('a,"b,c","d ""e"" f","g\nh"\n1,2,3,4\n')).toEqual([
			['a', 'b,c', 'd "e" f', 'g\nh'],
			['1', '2', '3', '4']
		]);
	});

	it('reads CRLF line ends, an empty field and a last line with no line end', () => {
		expect(parseCsv('a,b\r\n,x\r\nq,')).toEqual([
			['a', 'b'],
			['', 'x'],
			['q', '']
		]);
	});

	it('drops a byte order mark', () => {
		expect(parseCsv('﻿a,b\n')).toEqual([['a', 'b']]);
	});

	it('refuses a quote that is never closed, text after a quote and a quote in a field', () => {
		expect(() => parseCsv('a,"b\n')).toThrow(/never closed/);
		expect(() => parseCsv('a,"b"c\n')).toThrow(/after a closing quote/);
		expect(() => parseCsv('a,b"c"\n')).toThrow(/middle of a field/);
	});

	it('names the line of a fault', () => {
		expect(() => parseCsv('a,b\nc,d\ne,"f"g\n')).toThrow(/line 3/);
	});

	it('gives each record the physical line it starts on, after a field that spans lines', () => {
		const records = parseCsvRecords('a,b\r\n"x\ny\nz",1\nc,d\n\ne,f');
		expect(records.map((r) => r.line)).toEqual([1, 2, 5, 6, 7]);
	});
});

describe('buildAirports', () => {
	it('keeps an airport with a code and scheduled service, in any country', () => {
		const rows = ['US', 'PR', 'JP', 'FR', 'AU', 'BR'].map((country, i) =>
			line({ country, iata: 'ZA' + 'ABCDEF'[i] })
		);
		const table = buildAirports(csv(...rows), []);
		expect(table.map((a) => a.country)).toEqual(['US', 'PR', 'JP', 'FR', 'AU', 'BR']);
	});

	it('leaves out an airport with no code or no scheduled service', () => {
		const table = buildAirports(
			csv(line({ iata: '' }), line({ iata: 'ZAA', service: 'no' }), line({ iata: 'ZAC' })),
			[]
		);
		expect(table.map((a) => a.code)).toEqual(['ZAC']);
	});

	it('gives each airport its details', () => {
		const table = buildAirports(
			csv(
				line({
					iata: 'ZAA',
					name: 'Fictional "Quote" Field',
					city: 'Faketown',
					lat: '12.3456789',
					lon: '-98.7654321'
				})
			),
			[]
		);
		expect(table).toEqual([
			{
				code: 'ZAA',
				name: 'Fictional "Quote" Field',
				municipality: 'Faketown',
				country: 'US',
				latitude: 12.3457,
				longitude: -98.7654,
				size: 0
			}
		]);
	});

	it('sorts by code whatever the order of the input', () => {
		const table = buildAirports(
			csv(line({ iata: 'ZAC' }), line({ iata: 'ZAA' }), line({ iata: 'ZAB' })),
			[]
		);
		expect(table.map((a) => a.code)).toEqual(['ZAA', 'ZAB', 'ZAC']);
	});

	it('fills an extra in from the same file, though it has no scheduled service', () => {
		const table = buildAirports(
			csv(
				line({ iata: 'ZAA' }),
				line({ iata: 'ZAB', service: 'no', country: 'CA', name: 'Elsewhere Field' })
			),
			['ZAB']
		);
		expect(table.map((a) => [a.code, a.name, a.country])).toEqual([
			['ZAA', 'Test Field', 'US'],
			['ZAB', 'Elsewhere Field', 'CA']
		]);
	});

	it('refuses a duplicate code', () => {
		expect(() => buildAirports(csv(line({ iata: 'ZAA' }), line({ iata: 'ZAA' })), [])).toThrow(
			/ZAA appears twice/
		);
	});

	it('does not refuse a code that is repeated only outside the filter', () => {
		const rows = [line({ iata: 'ZAA' }), line({ iata: 'ZAA', service: 'no' })];
		expect(buildAirports(csv(...rows), []).map((a) => a.code)).toEqual(['ZAA']);
	});

	it('refuses a row it cannot read, naming its line', () => {
		const bad = [
			line({ iata: 'ZAA', lat: 'north' }),
			line({ iata: 'ZAA', lon: '' }),
			line({ iata: 'ZAA', lat: '91' }),
			line({ iata: 'ZAA', lon: '-181' }),
			line({ iata: 'ZAA', name: ' ' }),
			line({ iata: 'ZA' }),
			line({ iata: 'zaa' })
		];
		for (const row of bad) {
			expect(() => buildAirports(csv(line({ iata: 'ZAB' }), row), [])).toThrow(/line 3/);
		}
	});

	it('names the physical line of a bad row after a field that spans lines', () => {
		const first = line({ iata: 'ZAA', name: 'Two\nLines' });
		expect(() => buildAirports(csv(first, line({ iata: 'ZAB', lat: 'north' })), [])).toThrow(
			/line 4,/
		);
		expect(() =>
			buildAirports(
				csv(first, line({ iata: 'ZAB', name: 'Three\nLine\nName' }), line({ iata: 'ZAB' })),
				[]
			)
		).toThrow(/line 7: the code ZAB appears twice/);
	});

	it('refuses a row with the wrong number of fields', () => {
		expect(() => buildAirports(csv('1,2,3'), [])).toThrow(/3 fields/);
	});

	it('refuses a file with no header or a missing column', () => {
		expect(() => buildAirports('', [])).toThrow(/empty/);
		expect(() => buildAirports('"id","name"\n1,2\n', [])).toThrow(/no latitude_deg column/);
	});

	it('refuses an extra that is missing, already in the table, listed twice or not a code', () => {
		const file = csv(line({ iata: 'ZAA' }), line({ iata: 'ZAB', service: 'no' }));
		expect(() => buildAirports(file, ['ZZZ'])).toThrow(/ZZZ is not in airports.csv/);
		expect(() => buildAirports(file, ['ZAA'])).toThrow(/already in the table/);
		expect(() => buildAirports(file, ['ZAB', 'ZAB'])).toThrow(/twice/);
		expect(() => buildAirports(file, ['zab'])).toThrow(/three capital letters/);
		expect(() => buildAirports(file, [3])).toThrow(/three capital letters/);
		expect(() => buildAirports(file, {})).toThrow(/JSON array/);
	});

	it('refuses an extra that is in the file twice', () => {
		const file = csv(line({ iata: 'ZAB', service: 'no' }), line({ iata: 'ZAB', service: 'no' }));
		expect(() => buildAirports(file, ['ZAB'])).toThrow(/2 times/);
	});

	it('gives the same table for the same input', () => {
		const file = csv(line({ iata: 'ZAB' }), line({ iata: 'ZAA' }));
		expect(renderModule(buildAirports(file, []))).toBe(renderModule(buildAirports(file, [])));
	});
});

describe('the size of an airport', () => {
	it('is 0 for a large airport, 1 for a medium one and 2 for any other', () => {
		const table = buildAirports(
			csv(
				line({ iata: 'ZAA', type: 'large_airport' }),
				line({ iata: 'ZAB', type: 'medium_airport' }),
				line({ iata: 'ZAC', type: 'small_airport' })
			),
			[]
		);
		expect(table.map((a) => a.size)).toEqual([0, 1, 2]);
	});
});

describe('the type of an airport', () => {
	it('puts a heliport and a seaplane base in size 2', () => {
		const table = buildAirports(
			csv(line({ iata: 'ZAA', type: 'heliport' }), line({ iata: 'ZAB', type: 'seaplane_base' })),
			[]
		);
		expect(table.map((a) => a.size)).toEqual([2, 2]);
	});

	it('refuses a type it does not know, naming the line', () => {
		expect(() =>
			buildAirports(csv(line({ iata: 'ZAA' }), line({ iata: 'ZAB', type: 'moonbase' })), [])
		).toThrow(/line 3, airport ZAB: The type "moonbase" is not one the build knows/);
	});
});

describe('renderModule', () => {
	it('writes one row to a line, with no trailing zeros and a final line end', () => {
		const text = renderModule(
			buildAirports(
				csv(line({ iata: 'ZAA', lat: '10.500000', lon: '-0.00001', city: 'Faketown' })),
				[]
			)
		);
		expect(text).toContain('\t["ZAA", "Test Field", "Faketown", "US", 10.5, 0, 0]\n');
		expect(text.endsWith('];\n')).toBe(true);
	});
});
