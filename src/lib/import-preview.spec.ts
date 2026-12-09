import { describe, expect, it } from 'vitest';
import { parseActivityCsv } from './activity-csv.ts';
import { findRepeats, MAX_IMPORT_FLIGHTS, parseImportJson } from './flight-import.ts';
import { MESSAGES } from './flight-rules.ts';
import {
	buildImportPreview,
	carrierReason,
	fileSizeMessage,
	MAX_IMPORT_FILE_BYTES,
	previewSummary,
	type ImportPreview,
	type SavedFlightKey
} from './import-preview.ts';
import { UNITED_EXPRESS_CARRIERS } from './united-express.ts';

// Every file here is fictional. A flight that has to pass uses real US airport codes, which the
// airport check requires, with made-up flight numbers on dates in 2099 or 1901. A flight that has to
// be refused uses the fake carrier ZZ or the fake airport ZZZ. The format is the real file's: a
// double-quoted header and fields, `YYYY-MM-DD` dates and numbers with one decimal place.

const HEADER =
	'"Transaction Date","Activity Type","Description","PQF","PQP","PQM","PQS","PQD","Miles"';

/** One row of the file, with PQM, PQS, PQD and Miles at zero. */
function row(date: string, type: string, description: string, pqf: string, pqp: string): string {
	return [date, type, description, pqf, pqp, '0.0', '0.0', '0.0', '0.0']
		.map((field) => `"${field}"`)
		.join(',');
}

/** A flight row. */
function flight(date: string, description: string, pqf = '1.0', pqp = '500.0'): string {
	return row(date, 'Airline', description, pqf, pqp);
}

/** A file of the given rows, the header on line 1 and each row on the next line. */
function file(...rows: string[]): string {
	return [HEADER, ...rows].join('\r\n') + '\r\n';
}

function previewOf(text: string, saved: SavedFlightKey[] = []): ImportPreview {
	const parsed = parseActivityCsv(text);
	if (!parsed.ok) throw new Error(parsed.message);
	return buildImportPreview(parsed.rows, saved);
}

const SAVED_ID = '3f2b8c1e-9d4a-4e7b-8a6c-0b1d2e3f4a5b';

/** The saved flights a preview's new flights would become once Save has sent them. */
function savedFrom(preview: ImportPreview): SavedFlightKey[] {
	return preview.newFlights.map((entry, index) => ({
		id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
		...entry.flight
	}));
}

describe('the four groups', () => {
	// Line 2 is new, line 3 is a saved flight, line 4 is another airline, line 5 is a row the
	// parser cannot read, line 6 is non-flight PQP and line 7 is other activity.
	const text = file(
		flight('2099-01-01', 'UA 9999 SFO - ORD'),
		flight('2099-01-02', 'UA 9998 ORD - DEN', '0.0', '250.0'),
		flight('2099-01-03', 'ZZ 9997 DEN - SFO'),
		flight('2099-13-40', 'UA 9996 SFO - DEN'),
		row('2099-01-04', 'Non-Air', 'A fictional seat purchase', '0.0', '60.0'),
		row('2099-01-05', 'Award', 'A fictional award', '0.0', '0.0')
	);
	const saved: SavedFlightKey[] = [
		{
			id: SAVED_ID,
			departureDate: '2099-01-02',
			flightNumber: 9998,
			origin: 'ORD',
			destination: 'DEN'
		}
	];
	const preview = previewOf(text, saved);

	it('puts a flight that passes and is not saved in New flights, as the API takes it', () => {
		expect(preview.newFlights).toEqual([
			{
				line: 2,
				carrier: 'UA',
				express: null,
				flight: {
					departureDate: '2099-01-01',
					origin: 'SFO',
					destination: 'ORD',
					flightNumber: 9999,
					cabin: null,
					fareClass: null,
					priceCents: null,
					pqp: 500,
					pqf: true,
					flownMiles: null
				}
			}
		]);
	});

	it('puts a flight that is saved in Duplicates, naming the saved flight', () => {
		expect(preview.duplicates).toHaveLength(1);
		expect(preview.duplicates).toMatchObject([
			{
				line: 3,
				carrier: 'UA',
				express: null,
				flight: { departureDate: '2099-01-02', pqp: 250, pqf: false },
				savedId: SAVED_ID,
				duplicateOfLine: null
			}
		]);
	});

	it('puts another airline and an unreadable row in Bad rows, by line, in the file’s order', () => {
		expect(preview.bad).toEqual([
			{ line: 4, reason: carrierReason('ZZ') },
			{ line: 5, reason: 'The Transaction Date is not a date in a known format.' }
		]);
	});

	it('reports non-flight activity that earns PQP with its date, description and PQP', () => {
		expect(preview.pqpActivity).toEqual([
			{ line: 6, date: '2099-01-04', description: 'A fictional seat purchase', pqp: 60 }
		]);
	});

	it('counts other activity and shows none of it', () => {
		expect(preview.otherCount).toBe(1);
		expect(preview.tooMany).toBe(false);
	});

	it('puts every row in exactly one group', () => {
		const lines = [
			...preview.newFlights.map((entry) => entry.line),
			...preview.duplicates.map((entry) => entry.line),
			...preview.bad.map((entry) => entry.line),
			...preview.pqpActivity.map((entry) => entry.line)
		].sort((a, b) => a - b);
		expect(lines).toEqual([2, 3, 4, 5, 6]);
		expect(lines.length + preview.otherCount).toBe(6);
	});

	it('gives the API new flights it accepts, with no repeats', () => {
		const body: unknown = JSON.parse(
			JSON.stringify({ flights: preview.newFlights.map((entry) => entry.flight) })
		);
		expect(parseImportJson(body)).toEqual({
			ok: true,
			flights: preview.newFlights.map((entry) => entry.flight)
		});
		expect(findRepeats(preview.newFlights.map((entry) => entry.flight))).toEqual([]);
	});
});

describe('an empty file', () => {
	it('has four empty groups', () => {
		expect(previewOf(file())).toEqual({
			newFlights: [],
			duplicates: [],
			bad: [],
			pqpActivity: [],
			otherCount: 0,
			tooMany: false
		});
	});
});

describe('the airline', () => {
	it.each(UNITED_EXPRESS_CARRIERS.map((carrier) => [carrier.code, carrier] as const))(
		'reads %s as United Express, and keeps the carrier and the flight number as written',
		(code, carrier) => {
			const preview = previewOf(file(flight('2099-02-01', `${code} 5678 DEN - SFO`)));
			expect(preview.bad).toEqual([]);
			expect(preview.newFlights).toHaveLength(1);
			expect(preview.newFlights).toMatchObject([
				{
					line: 2,
					carrier: code,
					express: carrier,
					flight: { flightNumber: 5678, origin: 'DEN', destination: 'SFO' }
				}
			]);
		}
	);

	it('reads a lower-case Express code as the parser returns it, in capitals', () => {
		const preview = previewOf(file(flight('2099-02-01', 'oo 5678 DEN - SFO')));
		expect(preview.newFlights).toMatchObject([{ carrier: 'OO', express: { code: 'OO' } }]);
	});

	it('marks a UA flight as no Express carrier', () => {
		const preview = previewOf(file(flight('2099-02-01', 'UA 5678 DEN - SFO')));
		expect(preview.newFlights).toMatchObject([{ carrier: 'UA', express: null }]);
	});

	it.each(['ZZ', 'Q9', 'AA'])('refuses carrier %s, naming it', (code) => {
		const preview = previewOf(file(flight('2099-02-01', `${code} 5678 DEN - SFO`)));
		expect(preview.newFlights).toEqual([]);
		expect(preview.bad).toEqual([{ line: 2, reason: carrierReason(code) }]);
		expect(preview.bad[0].reason).toContain(code);
	});

	it('refuses another airline before it checks the airports', () => {
		const preview = previewOf(file(flight('2099-02-01', 'ZZ 5678 ZZZ - ZZY')));
		expect(preview.bad).toEqual([{ line: 2, reason: carrierReason('ZZ') }]);
	});

	it('finds an Express flight a duplicate of a saved flight with the same number', () => {
		const saved: SavedFlightKey[] = [
			{
				id: SAVED_ID,
				departureDate: '2099-02-01',
				flightNumber: 5678,
				origin: 'DEN',
				destination: 'SFO'
			}
		];
		const preview = previewOf(file(flight('2099-02-01', 'YX 5678 DEN - SFO')), saved);
		expect(preview.newFlights).toEqual([]);
		expect(preview.duplicates).toMatchObject([{ line: 2, carrier: 'YX', savedId: SAVED_ID }]);
	});
});

describe('the rules the API applies', () => {
	it('refuses an origin that is not in the airport table, naming it', () => {
		const preview = previewOf(file(flight('2099-03-01', 'UA 1234 ZZZ - ORD')));
		expect(preview.newFlights).toEqual([]);
		expect(preview.bad).toEqual([{ line: 2, reason: `Origin ZZZ: ${MESSAGES.unknownAirport}` }]);
	});

	it('refuses a destination that is not in the airport table, naming it', () => {
		const preview = previewOf(file(flight('2099-03-01', 'UA 1234 ORD - ZZZ')));
		expect(preview.bad).toEqual([
			{ line: 2, reason: `Destination ZZZ: ${MESSAGES.unknownAirport}` }
		]);
	});

	it('gives every refusal of a row in one reason', () => {
		const preview = previewOf(file(flight('2099-03-01', 'UA 1234 ZZZ - ZZY')));
		expect(preview.bad).toEqual([
			{
				line: 2,
				reason: `Origin ZZZ: ${MESSAGES.unknownAirport} Destination ZZY: ${MESSAGES.unknownAirport}`
			}
		]);
	});

	it('refuses a route whose destination is its origin', () => {
		const preview = previewOf(file(flight('2099-03-01', 'UA 1234 ORD - ORD')));
		expect(preview.bad).toEqual([{ line: 2, reason: `Destination ORD: ${MESSAGES.sameAirport}` }]);
	});

	it('refuses flight number 0, which the parser already refuses', () => {
		const preview = previewOf(file(flight('2099-03-01', 'UA 0 ORD - DEN')));
		expect(preview.newFlights).toEqual([]);
		expect(preview.bad).toMatchObject([{ line: 2 }]);
	});

	it('refuses negative PQP, which the parser reads', () => {
		const preview = previewOf(file(flight('2099-03-01', 'UA 1234 ORD - DEN', '1.0', '-5.0')));
		expect(preview.bad).toEqual([{ line: 2, reason: `PQP: ${MESSAGES.pqp}` }]);
	});

	it('accepts zero PQP and no PQF, as false', () => {
		const preview = previewOf(file(flight('1901-03-01', 'UA 1234 ORD - DEN', '0.0', '0.0')));
		expect(preview.newFlights).toMatchObject([{ flight: { pqp: 0, pqf: false } }]);
	});

	it('leaves the cabin, fare class, price and flown miles null', () => {
		const preview = previewOf(file(flight('2099-03-01', 'UA 1234 ORD - DEN')));
		expect(preview.newFlights[0].flight).toMatchObject({
			cabin: null,
			fareClass: null,
			priceCents: null,
			flownMiles: null
		});
	});

	it('keeps the parser’s own bad rows, with its reasons', () => {
		const preview = previewOf(
			file(flight('2099-03-01', 'UA 1234 ORD - DEN', '1.0', '12.5'), '"2099-03-02","Airline"')
		);
		expect(preview.bad).toEqual([
			{ line: 2, reason: 'The PQP is not a whole number.' },
			{ line: 3, reason: 'The row has 2 fields, and the header has 9.' }
		]);
	});
});

describe('duplicates', () => {
	it('finds a flight that repeats an earlier row of the file, naming that row’s line', () => {
		const preview = previewOf(
			file(
				flight('2099-04-01', 'UA 1111 SFO - ORD'),
				flight('2099-04-02', 'UA 2222 ORD - SFO'),
				flight('2099-04-01', 'UA 1111 SFO - ORD', '0.0', '1.0'),
				flight('2099-04-01', 'UA 1111 SFO - ORD')
			)
		);
		expect(preview.newFlights.map((entry) => entry.line)).toEqual([2, 3]);
		expect(preview.duplicates).toMatchObject([
			{ line: 4, savedId: null, duplicateOfLine: 2 },
			{ line: 5, savedId: null, duplicateOfLine: 2 }
		]);
	});

	it('compares date, flight number, origin and destination, and nothing else', () => {
		const preview = previewOf(
			file(
				flight('2099-04-01', 'UA 1111 SFO - ORD'),
				flight('2099-04-02', 'UA 1111 SFO - ORD'),
				flight('2099-04-01', 'UA 1112 SFO - ORD'),
				flight('2099-04-01', 'UA 1111 SFO - DEN'),
				flight('2099-04-01', 'UA 1111 DEN - ORD'),
				flight('2099-04-01', 'OO 1111 SFO - ORD', '0.0', '7.0')
			)
		);
		expect(preview.newFlights.map((entry) => entry.line)).toEqual([2, 3, 4, 5, 6]);
		expect(preview.duplicates).toMatchObject([{ line: 7, duplicateOfLine: 2 }]);
	});

	it('does not count a refused row as the earlier flight', () => {
		const preview = previewOf(
			file(
				flight('2099-04-01', 'UA 1111 SFO - ORD', '1.0', '-1.0'),
				flight('2099-04-01', 'UA 1111 SFO - ORD')
			)
		);
		expect(preview.bad.map((entry) => entry.line)).toEqual([2]);
		expect(preview.newFlights.map((entry) => entry.line)).toEqual([3]);
		expect(preview.duplicates).toEqual([]);
	});

	it('names the saved flight when a row repeats both a saved flight and an earlier row', () => {
		const saved: SavedFlightKey[] = [
			{
				id: SAVED_ID,
				departureDate: '2099-04-01',
				flightNumber: 1111,
				origin: 'SFO',
				destination: 'ORD'
			}
		];
		const preview = previewOf(
			file(flight('2099-04-01', 'UA 1111 SFO - ORD'), flight('2099-04-01', 'UA 1111 SFO - ORD')),
			saved
		);
		expect(preview.newFlights).toEqual([]);
		expect(preview.duplicates).toMatchObject([
			{ line: 2, savedId: SAVED_ID, duplicateOfLine: null },
			{ line: 3, savedId: SAVED_ID, duplicateOfLine: null }
		]);
	});

	it('does not match a saved flight that has no flight number', () => {
		const saved: SavedFlightKey[] = [
			{
				id: SAVED_ID,
				departureDate: '2099-04-01',
				flightNumber: null,
				origin: 'SFO',
				destination: 'ORD'
			}
		];
		const preview = previewOf(file(flight('2099-04-01', 'UA 1111 SFO - ORD')), saved);
		expect(preview.newFlights.map((entry) => entry.line)).toEqual([2]);
	});

	it('finds every flight a duplicate when the same file is imported again', () => {
		const text = file(
			flight('2099-05-01', 'UA 3333 SFO - ORD'),
			flight('2099-05-02', 'C5 4444 ORD - DEN'),
			flight('2099-05-02', 'C5 4444 ORD - DEN'),
			flight('2099-05-03', 'ZZ 5555 DEN - SFO'),
			row('2099-05-04', 'Non-Air', 'A fictional seat purchase', '0.0', '40.0')
		);
		const first = previewOf(text);
		expect(first.newFlights.map((entry) => entry.line)).toEqual([2, 3]);

		const second = previewOf(text, savedFrom(first));
		expect(second.newFlights).toEqual([]);
		expect(second.duplicates.map((entry) => entry.line)).toEqual([2, 3, 4]);
		expect(second.duplicates.every((entry) => entry.savedId !== null)).toBe(true);
		// The rows that were not flights to save are reported as before.
		expect(second.bad).toEqual(first.bad);
		expect(second.pqpActivity).toEqual(first.pqpActivity);
	});
});

describe('the size of an import', () => {
	it('is too many when the new flights are more than one import holds', () => {
		const rows = Array.from({ length: MAX_IMPORT_FLIGHTS + 1 }, (_, index) =>
			flight('2099-06-01', `UA ${index + 1} SFO - ORD`)
		);
		const preview = previewOf(file(...rows));
		expect(preview.newFlights).toHaveLength(MAX_IMPORT_FLIGHTS + 1);
		expect(preview.tooMany).toBe(true);
	});

	it('is not too many at exactly the limit', () => {
		const rows = Array.from({ length: MAX_IMPORT_FLIGHTS }, (_, index) =>
			flight('2099-06-01', `UA ${index + 1} SFO - ORD`)
		);
		expect(previewOf(file(...rows)).tooMany).toBe(false);
	});
});

describe('the size of a file', () => {
	it('is 5 MB at most', () => {
		expect(MAX_IMPORT_FILE_BYTES).toBe(5 * 1024 * 1024);
	});

	it('lets a file of up to 5 MB be read', () => {
		expect(fileSizeMessage(0)).toBeNull();
		expect(fileSizeMessage(MAX_IMPORT_FILE_BYTES)).toBeNull();
	});

	it('refuses a larger file with a message, before it is read', () => {
		const message = fileSizeMessage(MAX_IMPORT_FILE_BYTES + 1);
		expect(message).toContain('larger than 5 MB');
		expect(message).toMatch(/^[A-Z]/);
	});
});

describe('previewSummary', () => {
	it('gives the four counts in one sentence', () => {
		const preview = previewOf(
			file(
				flight('2099-07-01', 'UA 1111 SFO - ORD'),
				flight('2099-07-02', 'UA 2222 ORD - SFO'),
				flight('2099-07-02', 'UA 2222 ORD - SFO'),
				flight('2099-07-03', 'ZZ 3333 SFO - ORD'),
				row('2099-07-04', 'Non-Air', 'A fictional seat purchase', '0.0', '60.0')
			)
		);
		expect(previewSummary(preview)).toBe(
			'Preview ready: 2 new flights, 1 duplicate, 1 bad row and 1 row of non-flight activity that earns PQP.'
		);
	});

	it('counts an empty file as zero of each', () => {
		expect(previewSummary(previewOf(file()))).toBe(
			'Preview ready: 0 new flights, 0 duplicates, 0 bad rows and 0 rows of non-flight activity that earns PQP.'
		);
	});
});
