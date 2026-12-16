import { describe, expect, it } from 'vitest';
import { parseActivityCsv } from './activity-csv.ts';
import {
	findRepeats,
	importActivityJson,
	MAX_IMPORT_ITEMS,
	parseImportJson
} from './flight-import.ts';
import { MESSAGES } from './flight-rules.ts';
import {
	buildImportPreview,
	FIELD_LABELS,
	fileSizeMessage,
	MAX_IMPORT_FILE_BYTES,
	partnerFlightCount,
	partnerNoPqpReason,
	previewSummary,
	type ImportPreview,
	type SavedActivityKey,
	type SavedFlightKey
} from './import-preview.ts';
import { updateJson } from './import-client.ts';
import { PQP_ACTIVITY_MESSAGES } from './pqp-activity-rules.ts';
import { UNITED_EXPRESS_CARRIERS } from './united-express.ts';

// Every file here is fictional. A flight that has to pass uses real airport codes, which the
// airport check requires, with made-up flight numbers on dates in 2099 or 1901. A flight that has to
// be refused uses the fake airport ZZZ. A partner flight uses the fake carrier ZZ or Q9, and foreign
// airports such as NRT and CDG. The format is the real file's: a double-quoted header and fields,
// `YYYY-MM-DD` dates and numbers with one decimal place.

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

function previewOf(
	text: string,
	saved: SavedFlightKey[] = [],
	savedActivity: SavedActivityKey[] = []
): ImportPreview {
	const parsed = parseActivityCsv(text);
	if (!parsed.ok) throw new Error(parsed.message);
	return buildImportPreview(parsed.rows, saved, savedActivity);
}

const SAVED_ID = '3f2b8c1e-9d4a-4e7b-8a6c-0b1d2e3f4a5b';
const SAVED_ACTIVITY_ID = '7c1d2e3f-4a5b-4c6d-9e7f-8a9b0c1d2e3f';

/** The saved flights a preview's new flights would become once Save has sent them. */
function savedFrom(preview: ImportPreview): SavedFlightKey[] {
	return preview.newFlights.map((entry, index) => ({
		id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
		...entry.flight
	}));
}

/** The saved activity a preview's new activity would become once Save has sent it. */
function savedActivityFrom(preview: ImportPreview): SavedActivityKey[] {
	return preview.newActivity.map((entry, index) => ({
		id: `00000000-0000-4000-9000-${String(index).padStart(12, '0')}`,
		...entry.activity
	}));
}

describe('the groups', () => {
	// Line 2 is new, line 3 is a saved flight, line 4 is a partner flight, line 5 is a row the
	// parser cannot read, line 6 is non-flight PQP, line 7 is other activity and line 8 is
	// non-flight PQP that is already saved.
	const text = file(
		flight('2099-01-01', 'UA 9999 SFO - ORD'),
		flight('2099-01-02', 'UA 9998 ORD - DEN', '0.0', '250.0'),
		flight('2099-01-03', 'ZZ 9997 NRT - CDG'),
		flight('2099-13-40', 'UA 9996 SFO - DEN'),
		row('2099-01-04', 'Non-Air', 'A fictional seat purchase', '0.0', '60.5'),
		row('2099-01-05', 'Award', 'A fictional award', '0.0', '0.0'),
		row('2099-01-06', 'Non-Air', 'A fictional card bonus', '0.0', '-12.0')
	);
	const saved: SavedFlightKey[] = [
		{
			id: SAVED_ID,
			departureDate: '2099-01-02',
			flightNumber: 9998,
			origin: 'ORD',
			destination: 'DEN',
			pqp: 250,
			pqf: false
		}
	];
	const savedActivity: SavedActivityKey[] = [
		{
			id: SAVED_ACTIVITY_ID,
			activityDate: '2099-01-06',
			description: 'A fictional card bonus',
			pqpTenths: -120
		}
	];
	const preview = previewOf(text, saved, savedActivity);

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

	it('puts an unreadable row in Bad rows, by line, and a partner flight no longer', () => {
		expect(preview.bad).toEqual([
			{ line: 5, reason: 'The Transaction Date is not a date in a known format.' }
		]);
	});

	it('puts non-flight PQP and a partner flight in New PQP activity, as the API takes them', () => {
		expect(preview.newActivity).toEqual([
			{
				line: 4,
				partnerCarrier: 'ZZ',
				activity: {
					activityDate: '2099-01-03',
					description: 'ZZ 9997 NRT - CDG',
					pqpTenths: 5000,
					pqf: true,
					annualRecurring: false
				},
				savedCopies: 0
			},
			{
				line: 6,
				partnerCarrier: null,
				activity: {
					activityDate: '2099-01-04',
					description: 'A fictional seat purchase',
					pqpTenths: 605,
					pqf: false,
					annualRecurring: false
				},
				savedCopies: 0
			}
		]);
	});

	it('puts non-flight PQP that is saved in Duplicate PQP activity, naming the saved row', () => {
		expect(preview.duplicateActivity).toEqual([
			{
				line: 8,
				partnerCarrier: null,
				activity: {
					activityDate: '2099-01-06',
					description: 'A fictional card bonus',
					pqpTenths: -120,
					pqf: false,
					annualRecurring: false
				},
				savedCopies: 1,
				savedId: SAVED_ACTIVITY_ID
			}
		]);
	});

	it('counts other activity and shows none of it', () => {
		expect(preview.otherCount).toBe(1);
		expect(preview.tooMany).toBe(false);
	});

	it('puts every row in exactly one group', () => {
		const lines = [
			...preview.newFlights.map((entry) => entry.line),
			...preview.changedFlights.map((entry) => entry.line),
			...preview.duplicates.map((entry) => entry.line),
			...preview.newActivity.map((entry) => entry.line),
			...preview.duplicateActivity.map((entry) => entry.line),
			...preview.bad.map((entry) => entry.line)
		].sort((a, b) => a - b);
		expect(lines).toEqual([2, 3, 4, 5, 6, 8]);
		expect(lines.length + preview.otherCount).toBe(7);
	});

	it('gives the API new flights and new activity it accepts, with no repeated flight', () => {
		const body: unknown = JSON.parse(
			JSON.stringify({
				flights: preview.newFlights.map((entry) => entry.flight),
				activity: preview.newActivity.map((entry) => ({
					...importActivityJson(entry.activity),
					savedCopies: entry.savedCopies
				}))
			})
		);
		expect(parseImportJson(body)).toEqual({
			ok: true,
			flights: preview.newFlights.map((entry) => entry.flight),
			activity: preview.newActivity.map((entry) => ({
				...entry.activity,
				savedCopies: entry.savedCopies
			})),
			updates: []
		});
		expect(findRepeats(preview.newFlights.map((entry) => entry.flight))).toEqual([]);
	});
});

describe('the field names in a reason', () => {
	it('names the distance Miles flown, the flight list’s wording (card #126)', () => {
		expect(FIELD_LABELS.flownMiles).toBe('Miles flown');
	});
});

describe('an empty file', () => {
	it('has six empty groups', () => {
		expect(previewOf(file())).toEqual({
			newFlights: [],
			changedFlights: [],
			duplicates: [],
			newActivity: [],
			duplicateActivity: [],
			bad: [],
			otherCount: 0,
			tooMany: false
		});
	});
});

describe('partner flights', () => {
	it.each(['ZZ', 'Q9', 'AA'])(
		'reads a flight of %s as a PQP activity row with its PQP and PQF',
		(code) => {
			const preview = previewOf(
				file(flight('2099-02-01', `${code} 5678 NRT - CDG`, '1.0', '75.0'))
			);
			expect(preview.newFlights).toEqual([]);
			expect(preview.bad).toEqual([]);
			expect(preview.newActivity).toEqual([
				{
					line: 2,
					partnerCarrier: code,
					activity: {
						activityDate: '2099-02-01',
						description: `${code} 5678 NRT - CDG`,
						pqpTenths: 750,
						pqf: true,
						annualRecurring: false
					},
					savedCopies: 0
				}
			]);
		}
	);

	it('builds the description from the carrier, number and route, whatever the file’s spacing', () => {
		const preview = previewOf(
			file(
				flight('2099-02-01', 'zz  0042   nrt–cdg', '0.0', '10.0'),
				flight('2099-02-01', 'ZZ 42 NRT - CDG', '0.0', '10.0')
			)
		);
		// The two rows are copies of one key, so each is saved, by the rule for copies.
		expect(preview.newActivity).toMatchObject([
			{ line: 2, activity: { description: 'ZZ 42 NRT - CDG', pqf: false } },
			{ line: 3, activity: { description: 'ZZ 42 NRT - CDG', pqf: false } }
		]);
		expect(preview.duplicateActivity).toEqual([]);
	});

	it('does not check a partner flight’s airports against the table', () => {
		const preview = previewOf(file(flight('2099-02-01', 'ZZ 5678 ZZZ - QQQ')));
		expect(preview.bad).toEqual([]);
		expect(preview.newActivity).toMatchObject([
			{ line: 2, activity: { description: 'ZZ 5678 ZZZ - QQQ' } }
		]);
	});

	it('keeps a negative PQP, such as a reversal', () => {
		const preview = previewOf(file(flight('2099-02-01', 'ZZ 5678 NRT - CDG', '0.0', '-75.0')));
		expect(preview.newActivity).toMatchObject([
			{ activity: { pqpTenths: -750, pqf: false, annualRecurring: false } }
		]);
	});

	it('counts a partner flight that earns neither PQP nor PQF as other activity', () => {
		const preview = previewOf(file(flight('2099-02-01', 'ZZ 5678 NRT - CDG', '0.0', '0.0')));
		expect(preview.newActivity).toEqual([]);
		expect(preview.bad).toEqual([]);
		expect(preview.otherCount).toBe(1);
	});

	it('refuses a partner flight that earns a PQF and no PQP, naming the carrier', () => {
		const preview = previewOf(file(flight('2099-02-01', 'ZZ 5678 NRT - CDG', '1.0', '0.0')));
		expect(preview.newActivity).toEqual([]);
		expect(preview.bad).toEqual([{ line: 2, reason: partnerNoPqpReason('ZZ') }]);
		expect(partnerNoPqpReason('ZZ')).toMatch(/^The partner flight of ZZ /);
	});

	it('never puts a partner flight among the flights, which count toward United-operated flights', () => {
		const preview = previewOf(
			file(flight('2099-02-01', 'UA 5678 SFO - ORD'), flight('2099-02-02', 'ZZ 5678 NRT - CDG'))
		);
		expect(preview.newFlights.map((entry) => entry.line)).toEqual([2]);
		expect(preview.newActivity.map((entry) => entry.line)).toEqual([3]);
	});
});

describe('non-flight activity', () => {
	it('carries the file’s PQF into the activity row', () => {
		const preview = previewOf(
			file(
				row('2099-02-01', 'Partner', 'A fictional partner segment', '1.0', '80.0'),
				row('2099-02-02', 'Non-Air', 'A fictional purchase', '0.0', '10.0')
			)
		);
		expect(preview.newActivity).toMatchObject([
			{
				line: 2,
				partnerCarrier: null,
				activity: { pqpTenths: 800, pqf: true, annualRecurring: false }
			},
			{
				line: 3,
				partnerCarrier: null,
				activity: { pqpTenths: 100, pqf: false, annualRecurring: false }
			}
		]);
	});

	it('reports a row that earns a PQF and no PQP as a bad row, not other activity', () => {
		const preview = previewOf(
			file(row('2099-02-01', 'Partner', 'A fictional partner segment', '1.0', '0.0'))
		);
		expect(preview.newActivity).toEqual([]);
		expect(preview.otherCount).toBe(0);
		expect(preview.bad).toEqual([
			{
				line: 2,
				reason:
					'The activity earned a PQF and no PQP, and PQP activity needs PQP other than 0, so it is not imported.'
			}
		]);
	});

	it('refuses a row the activity rules refuse, naming the field', () => {
		const preview = previewOf(
			file(
				row('2099-02-01', 'Non-Air', 'A fictional purchase', '0.0', '12.25'),
				row('2099-02-02', 'Non-Air', 'x'.repeat(201), '0.0', '1.0')
			)
		);
		expect(preview.newActivity).toEqual([]);
		expect(preview.bad).toEqual([
			{ line: 2, reason: `PQP: ${PQP_ACTIVITY_MESSAGES.pqp}` },
			{ line: 3, reason: `Description: ${PQP_ACTIVITY_MESSAGES.descriptionTooLong}` }
		]);
	});

	it('saves every copy of a row the file repeats on date, description and PQP', () => {
		const preview = previewOf(
			file(
				row('2099-02-01', 'Non-Air', 'A fictional purchase', '0.0', '10.0'),
				row('2099-02-01', 'Non-Air', 'A fictional purchase', '0.0', '10.5'),
				row('2099-02-02', 'Non-Air', 'A fictional purchase', '0.0', '10.0'),
				row('2099-02-01', 'Non-Air', 'A fictional purchase.', '0.0', '10.0'),
				row('2099-02-01', 'Award', 'A fictional purchase', '0.0', '10.0')
			)
		);
		expect(preview.newActivity.map((entry) => entry.line)).toEqual([2, 3, 4, 5, 6]);
		expect(preview.duplicateActivity).toEqual([]);
	});

	it('saves the second copy of a row when one copy is saved, n = 2 and m = 1', () => {
		const savedActivity: SavedActivityKey[] = [
			{
				id: SAVED_ACTIVITY_ID,
				activityDate: '2099-02-01',
				description: 'A fictional purchase',
				pqpTenths: 100
			}
		];
		const preview = previewOf(
			file(
				row('2099-02-01', 'Non-Air', 'A fictional purchase', '0.0', '10.0'),
				row('2099-02-01', 'Non-Air', 'A fictional purchase', '0.0', '10.0')
			),
			[],
			savedActivity
		);
		expect(preview.duplicateActivity).toMatchObject([
			{ line: 2, savedId: SAVED_ACTIVITY_ID, savedCopies: 1 }
		]);
		expect(preview.newActivity).toMatchObject([{ line: 3, savedCopies: 1 }]);
	});

	it('compares the description exactly, case included', () => {
		const savedActivity: SavedActivityKey[] = [
			{
				id: SAVED_ACTIVITY_ID,
				activityDate: '2099-02-01',
				description: 'a fictional purchase',
				pqpTenths: 100
			}
		];
		const preview = previewOf(
			file(row('2099-02-01', 'Non-Air', 'A fictional purchase', '0.0', '10.0')),
			[],
			savedActivity
		);
		expect(preview.newActivity.map((entry) => entry.line)).toEqual([2]);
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

	it.each(['ZZ', 'Q9', 'AA'])('does not read carrier %s as a flight of the airline', (code) => {
		const preview = previewOf(file(flight('2099-02-01', `${code} 5678 DEN - SFO`)));
		expect(preview.newFlights).toEqual([]);
		expect(preview.newActivity).toMatchObject([{ line: 2, partnerCarrier: code }]);
	});

	it('finds an Express flight a duplicate of a saved flight with the same number', () => {
		const saved: SavedFlightKey[] = [
			{
				id: SAVED_ID,
				departureDate: '2099-02-01',
				flightNumber: 5678,
				origin: 'DEN',
				destination: 'SFO',
				pqp: 500,
				pqf: true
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
				destination: 'ORD',
				pqp: 500,
				pqf: true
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
				destination: 'ORD',
				pqp: 500,
				pqf: true
			}
		];
		const preview = previewOf(file(flight('2099-04-01', 'UA 1111 SFO - ORD')), saved);
		expect(preview.newFlights.map((entry) => entry.line)).toEqual([2]);
	});

	it('finds every row a duplicate when the same file is imported again', () => {
		const text = file(
			flight('2099-05-01', 'UA 3333 SFO - ORD'),
			flight('2099-05-02', 'C5 4444 ORD - DEN'),
			flight('2099-05-02', 'C5 4444 ORD - DEN'),
			flight('2099-05-03', 'ZZ 5555 NRT - CDG'),
			row('2099-05-04', 'Non-Air', 'A fictional seat purchase', '0.0', '40.0'),
			flight('2099-05-05', 'UA 6666 ZZZ - ORD')
		);
		const first = previewOf(text);
		expect(first.newFlights.map((entry) => entry.line)).toEqual([2, 3]);
		expect(first.newActivity.map((entry) => entry.line)).toEqual([5, 6]);

		const second = previewOf(text, savedFrom(first), savedActivityFrom(first));
		expect(second.newFlights).toEqual([]);
		expect(second.newActivity).toEqual([]);
		expect(second.duplicates.map((entry) => entry.line)).toEqual([2, 3, 4]);
		expect(second.duplicates.every((entry) => entry.savedId !== null)).toBe(true);
		expect(second.duplicateActivity.map((entry) => entry.line)).toEqual([5, 6]);
		expect(second.duplicateActivity.every((entry) => entry.savedId !== null)).toBe(true);
		// The bad rows are reported as before.
		expect(second.bad).toEqual(first.bad);
	});

	it('saves the activity of a file whose flights are all saved already', () => {
		const text = file(
			flight('2099-05-01', 'UA 3333 SFO - ORD'),
			row('2099-05-04', 'Non-Air', 'A fictional seat purchase', '0.0', '40.0')
		);
		const flightsOnly = previewOf(text);
		const preview = previewOf(text, savedFrom(flightsOnly));
		expect(preview.newFlights).toEqual([]);
		expect(preview.newActivity.map((entry) => entry.line)).toEqual([3]);
	});
});

describe('the rule for copies', () => {
	// Every row is a copy of one fictional key unless it says otherwise.
	const copy = (pqf = '0.0') =>
		row('2099-01-03', 'Non-Air', 'Fictional seat purchase', pqf, '60.5');
	/** `count` saved rows of the key, oldest first. */
	const savedCopies = (count: number): SavedActivityKey[] =>
		Array.from({ length: count }, (_, i) => ({
			id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
			activityDate: '2099-01-03',
			description: 'Fictional seat purchase',
			pqpTenths: 605
		}));
	const ids = (count: number) => savedCopies(count).map((saved) => saved.id);

	it.each<[string, number, number, number[], number[]]>([
		['n > m: m = 0 and n = 2', 2, 0, [2, 3], []],
		['n > m: m = 1 and n = 2', 2, 1, [3], [2]],
		['n > m: m = 1 and n = 3', 3, 1, [3, 4], [2]],
		['n = m = 2', 2, 2, [], [2, 3]],
		['n < m: n = 1 and m = 3', 1, 3, [], [2]]
	])('saves max(n - m, 0) copies when %s', (_, n, m, newLines, duplicateLines) => {
		const preview = previewOf(file(...Array.from({ length: n }, () => copy())), [], savedCopies(m));
		expect(preview.newActivity.map((entry) => entry.line)).toEqual(newLines);
		expect(preview.newActivity.every((entry) => entry.savedCopies === m)).toBe(true);
		expect(preview.duplicateActivity.map((entry) => entry.line)).toEqual(duplicateLines);
		// The j-th duplicate copy names the j-th saved row, so no saved row is named twice.
		expect(preview.duplicateActivity.map((entry) => entry.savedId)).toEqual(
			ids(m).slice(0, duplicateLines.length)
		);
		expect(preview.duplicateActivity.every((entry) => entry.savedCopies === m)).toBe(true);
	});

	it('takes rows that differ only in PQF for copies of one key, as the server does', () => {
		const preview = previewOf(file(copy('0.0'), copy('1.0')), [], savedCopies(1));
		expect(preview.duplicateActivity.map((entry) => entry.line)).toEqual([2]);
		expect(preview.newActivity).toMatchObject([{ line: 3, activity: { pqf: true } }]);
	});

	it('saves nothing when a file with copies is imported a second time', () => {
		const text = file(
			copy(),
			copy(),
			copy(),
			row('2099-01-04', 'Non-Air', 'Fictional bonus', '0.0', '5.0')
		);
		const first = previewOf(text);
		expect(first.newActivity.map((entry) => entry.line)).toEqual([2, 3, 4, 5]);
		const second = previewOf(text, [], savedActivityFrom(first));
		expect(second.newActivity).toEqual([]);
		expect(second.duplicateActivity.map((entry) => entry.line)).toEqual([2, 3, 4, 5]);
		expect(new Set(second.duplicateActivity.map((entry) => entry.savedId)).size).toBe(4);
	});

	it('still takes a flight the file repeats for a duplicate, beside activity copies that are new', () => {
		const preview = previewOf(
			file(
				flight('2099-01-01', 'UA 9999 SFO - ORD'),
				copy(),
				flight('2099-01-01', 'UA 9999 SFO - ORD'),
				copy()
			)
		);
		expect(preview.newFlights.map((entry) => entry.line)).toEqual([2]);
		expect(preview.duplicates).toMatchObject([{ line: 4, savedId: null, duplicateOfLine: 2 }]);
		expect(preview.newActivity.map((entry) => entry.line)).toEqual([3, 5]);
		expect(preview.duplicateActivity).toEqual([]);
	});

	it('does not count a row the rules refuse as a copy', () => {
		const preview = previewOf(
			file(row('2099-01-03', 'Non-Air', 'Fictional seat purchase', '0.0', '60.55'), copy()),
			[],
			savedCopies(1)
		);
		expect(preview.bad.map((entry) => entry.line)).toEqual([2]);
		expect(preview.duplicateActivity.map((entry) => entry.line)).toEqual([3]);
		expect(preview.newActivity).toEqual([]);
	});
});

describe('the size of an import', () => {
	it('is too many when the new flights and activity are more than one import holds', () => {
		const rows = Array.from({ length: MAX_IMPORT_ITEMS + 1 }, (_, index) =>
			index % 2 === 0
				? flight('2099-06-01', `UA ${index + 1} SFO - ORD`)
				: row('2099-06-01', 'Non-Air', `Fictional purchase ${index}`, '0.0', '1.0')
		);
		const preview = previewOf(file(...rows));
		expect(preview.newFlights.length + preview.newActivity.length).toBe(MAX_IMPORT_ITEMS + 1);
		expect(preview.tooMany).toBe(true);
	});

	it('is not too many at exactly the limit', () => {
		const rows = Array.from({ length: MAX_IMPORT_ITEMS }, (_, index) =>
			index % 2 === 0
				? flight('2099-06-01', `UA ${index + 1} SFO - ORD`)
				: row('2099-06-01', 'Non-Air', `Fictional purchase ${index}`, '0.0', '1.0')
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
	it('gives the five counts in one sentence', () => {
		const preview = previewOf(
			file(
				flight('2099-07-01', 'UA 1111 SFO - ORD'),
				flight('2099-07-02', 'UA 2222 ORD - SFO'),
				flight('2099-07-02', 'UA 2222 ORD - SFO'),
				flight('2099-07-03', 'ZZ 3333 NRT - CDG'),
				row('2099-07-04', 'Non-Air', 'A fictional seat purchase', '0.0', '60.0'),
				row('2099-07-04', 'Non-Air', 'A fictional seat purchase', '0.0', '60.0'),
				flight('2099-07-05', 'UA 4444 ZZZ - ORD')
			),
			[],
			[
				{
					id: SAVED_ACTIVITY_ID,
					activityDate: '2099-07-04',
					description: 'A fictional seat purchase',
					pqpTenths: 600
				}
			]
		);
		expect(previewSummary(preview)).toBe(
			'Preview ready: 2 new flights, 0 flights whose PQP or PQF changed, 1 duplicate flight, 2 new PQP activity rows, 1 duplicate PQP activity row and 1 bad row.'
		);
	});

	it('counts an empty file as zero of each', () => {
		expect(previewSummary(previewOf(file()))).toBe(
			'Preview ready: 0 new flights, 0 flights whose PQP or PQF changed, 0 duplicate flights, 0 new PQP activity rows, 0 duplicate PQP activity rows and 0 bad rows.'
		);
	});
});

describe('flights whose PQP or PQF changed (card #66)', () => {
	/** A saved flight of `UA 1111 SFO - ORD` on 2099-08-01, with the given PQP and PQF. */
	const savedFlight = (pqp: number, pqf: boolean, id = SAVED_ID): SavedFlightKey => ({
		id,
		departureDate: '2099-08-01',
		flightNumber: 1111,
		origin: 'SFO',
		destination: 'ORD',
		pqp,
		pqf
	});
	/** The file's flight that matches `savedFlight`, with PQF 1 and PQP 500. */
	const posted = flight('2099-08-01', 'UA 1111 SFO - ORD', '1.0', '500.0');

	it.each<[string, number, boolean]>([
		['a changed PQP', 450, true],
		['a changed PQF', 500, false],
		['a changed PQP and PQF', 450, false]
	])('puts a flight with %s in the changed group, beside the saved values', (_, pqp, pqf) => {
		const preview = previewOf(file(posted), [savedFlight(pqp, pqf)]);
		expect(preview.newFlights).toEqual([]);
		expect(preview.duplicates).toEqual([]);
		expect(preview.changedFlights).toMatchObject([
			{
				line: 2,
				carrier: 'UA',
				express: null,
				flight: { flightNumber: 1111, pqp: 500, pqf: true },
				savedId: SAVED_ID,
				savedPqp: pqp,
				savedPqf: pqf
			}
		]);
	});

	it('keeps a flight with the same PQP and PQF a duplicate', () => {
		const preview = previewOf(file(posted), [savedFlight(500, true)]);
		expect(preview.changedFlights).toEqual([]);
		expect(preview.duplicates).toMatchObject([
			{ line: 2, savedId: SAVED_ID, duplicateOfLine: null }
		]);
	});

	it('keeps a repeat of a changed flight a duplicate of that row', () => {
		const preview = previewOf(
			file(posted, posted, flight('2099-08-01', 'UA 1111 SFO - ORD', '0.0', '1.0')),
			[savedFlight(450, true)]
		);
		expect(preview.changedFlights.map((entry) => entry.line)).toEqual([2]);
		expect(preview.duplicates).toMatchObject([
			{ line: 3, savedId: null, duplicateOfLine: 2 },
			{ line: 4, savedId: null, duplicateOfLine: 2 }
		]);
	});

	it('keeps a repeat of a duplicate naming the saved flight, even when its own PQP differs', () => {
		const preview = previewOf(
			file(posted, flight('2099-08-01', 'UA 1111 SFO - ORD', '1.0', '1.0')),
			[savedFlight(500, true)]
		);
		expect(preview.changedFlights).toEqual([]);
		expect(preview.duplicates).toMatchObject([
			{ line: 2, savedId: SAVED_ID, duplicateOfLine: null },
			{ line: 3, savedId: SAVED_ID, duplicateOfLine: null }
		]);
	});

	it('takes a match for a duplicate when any saved flight of the key has the same values', () => {
		const otherId = '0b1d2e3f-4a5b-4c6d-8e7f-3f2b8c1e9d4a';
		const preview = previewOf(file(posted), [
			savedFlight(450, true),
			savedFlight(500, true, otherId)
		]);
		expect(preview.changedFlights).toEqual([]);
		expect(preview.duplicates).toMatchObject([{ line: 2, savedId: otherId }]);
	});

	it('corrects the first saved flight of the key, in the order given, when none has the values', () => {
		const otherId = '0b1d2e3f-4a5b-4c6d-8e7f-3f2b8c1e9d4a';
		const preview = previewOf(file(posted), [
			savedFlight(450, true, otherId),
			savedFlight(400, false)
		]);
		expect(preview.changedFlights).toMatchObject([
			{ line: 2, savedId: otherId, savedPqp: 450, savedPqf: true }
		]);
	});

	it('finds nothing new or changed once the corrections are saved', () => {
		const text = file(
			posted,
			flight('2099-08-02', 'UA 2222 ORD - SFO', '0.0', '250.0'),
			flight('2099-08-03', 'UA 3333 SFO - DEN')
		);
		const saved: SavedFlightKey[] = [
			savedFlight(450, false),
			{
				id: '0b1d2e3f-4a5b-4c6d-8e7f-3f2b8c1e9d4a',
				departureDate: '2099-08-02',
				flightNumber: 2222,
				origin: 'ORD',
				destination: 'SFO',
				pqp: 250,
				pqf: false
			}
		];
		const first = previewOf(text, saved);
		expect(first.changedFlights.map((entry) => entry.line)).toEqual([2]);
		expect(first.duplicates.map((entry) => entry.line)).toEqual([3]);
		expect(first.newFlights.map((entry) => entry.line)).toEqual([4]);

		// Save corrects the changed flight and adds the new one.
		const corrected = saved.map((entry) => {
			const change = first.changedFlights.find((changed) => changed.savedId === entry.id);
			return change ? { ...entry, pqp: change.flight.pqp, pqf: change.flight.pqf } : entry;
		});
		const second = previewOf(text, [...corrected, ...savedFrom(first)]);
		expect(second.newFlights).toEqual([]);
		expect(second.changedFlights).toEqual([]);
		expect(second.duplicates.map((entry) => entry.line)).toEqual([2, 3, 4]);
	});

	it('gives the API updates it accepts, with the saved values as previousPqp and previousPqf', () => {
		const preview = previewOf(file(posted), [savedFlight(450, false)]);
		const body: unknown = JSON.parse(
			JSON.stringify({ flights: [], updates: preview.changedFlights.map(updateJson) })
		);
		expect(parseImportJson(body)).toEqual({
			ok: true,
			flights: [],
			activity: [],
			updates: [{ id: SAVED_ID, pqp: 500, pqf: true, previousPqp: 450, previousPqf: false }]
		});
	});

	it('counts the changed flights toward the size of an import', () => {
		const rows = Array.from({ length: MAX_IMPORT_ITEMS + 1 }, (_, index) =>
			flight('2099-06-01', `UA ${index + 1} SFO - ORD`)
		);
		const saved: SavedFlightKey[] = [
			{
				id: SAVED_ID,
				departureDate: '2099-06-01',
				flightNumber: 1,
				origin: 'SFO',
				destination: 'ORD',
				pqp: 1,
				pqf: true
			}
		];
		const preview = previewOf(file(...rows), saved);
		expect(preview.changedFlights).toHaveLength(1);
		expect(preview.newFlights).toHaveLength(MAX_IMPORT_ITEMS);
		expect(preview.tooMany).toBe(true);
		expect(previewOf(file(...rows.slice(0, -1)), saved).tooMany).toBe(false);
	});

	it('gives the changed count in the summary', () => {
		expect(previewSummary(previewOf(file(posted), [savedFlight(450, true)]))).toBe(
			'Preview ready: 0 new flights, 1 flight whose PQP or PQF changed, 0 duplicate flights, 0 new PQP activity rows, 0 duplicate PQP activity rows and 0 bad rows.'
		);
	});
});

describe('the partner flight note', () => {
	const text = file(
		flight('2099-02-01', 'ZZ 5678 NRT - CDG', '1.0', '75.0'),
		row('2099-02-02', 'Non-Air', 'Fictional seat purchase', '0.0', '60.0')
	);

	it('counts a partner flight under new activity, and none under duplicate activity, when it is new', () => {
		const preview = previewOf(text);
		expect(partnerFlightCount(preview.newActivity)).toBe(1);
		expect(partnerFlightCount(preview.duplicateActivity)).toBe(0);
	});

	it('counts a saved partner flight under duplicate activity only, so new activity shows no note', () => {
		const preview = previewOf(
			text,
			[],
			[
				{
					id: SAVED_ACTIVITY_ID,
					activityDate: '2099-02-01',
					description: 'ZZ 5678 NRT - CDG',
					pqpTenths: 750
				}
			]
		);
		expect(partnerFlightCount(preview.newActivity)).toBe(0);
		expect(partnerFlightCount(preview.duplicateActivity)).toBe(1);
		expect(preview.newActivity).toHaveLength(1);
	});

	it('counts one partner flight in each group when a file holds a new one and a saved one', () => {
		const preview = previewOf(
			file(
				flight('2099-02-01', 'ZZ 5678 NRT - CDG', '1.0', '75.0'),
				flight('2099-02-03', 'Q9 0042 SYD - GRU', '1.0', '40.0')
			),
			[],
			[
				{
					id: SAVED_ACTIVITY_ID,
					activityDate: '2099-02-01',
					description: 'ZZ 5678 NRT - CDG',
					pqpTenths: 750
				}
			]
		);
		expect(partnerFlightCount(preview.newActivity)).toBe(1);
		expect(partnerFlightCount(preview.duplicateActivity)).toBe(1);
	});

	it('does not count non-flight activity', () => {
		expect(
			partnerFlightCount(
				previewOf(file(row('2099-02-02', 'Non-Air', 'Fictional seat purchase', '0.0', '60.0')))
					.newActivity
			)
		).toBe(0);
	});
});
