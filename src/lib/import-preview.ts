// The import page's preview: which rows of United's activity CSV are new flights, which are
// duplicates, which are refused, and which are non-flight activity that earns PQP.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - This module is a pure function of the parsed rows and the saved flights. It MUST NOT touch the
//   DOM, the network or the database, so that every decision the page shows is tested here.
// - A row the preview calls new MUST be one the server accepts. So each flight goes through
//   `checkFlight` from `flight-rules.ts`, the rules the API applies, with the cabin, the fare class,
//   the price and the flown miles null, because the file has none of them, and PQF as a boolean.
//   Cabin is never inferred from fare class.
// - The carrier is read by `readCarrier`: the deployment's airline, or a United Express operating
//   carrier, which counts as that airline. Any other carrier is a bad row whose reason names it.
//   The flight number is kept exactly as the file gives it.
// - Two flights are the same flight by `duplicateKey` from `flight-import.ts`, the key the server's
//   409 uses: departure date, flight number, origin and destination. A flight is a duplicate when
//   it matches a saved flight, or an earlier flight of the same file that passed every rule. A
//   duplicate of a saved flight names that flight; one of an earlier row names that row's line.
// - The saved flights MUST be every saved flight, because a flight left out would preview as new
//   and the server's 409 would then refuse the whole import.
// - A file larger than `MAX_IMPORT_FILE_BYTES` MUST be refused before it is read, so that a wrong
//   file cannot freeze the tab.
// - This file MUST stay usable from both the client and the server, so it MUST NOT import anything
//   from `src/lib/server/`.
import type { ActivityRow } from './activity-csv.ts';
import { duplicateKey, MAX_IMPORT_FLIGHTS, type ImportFlight } from './flight-import.ts';
import { checkFlight, type FlightField } from './flight-rules.ts';
import { AIRLINE } from './deployment.ts';
import { formatCount } from './flight-display.ts';
import { readCarrier, type ExpressCarrier } from './united-express.ts';

/** What the preview needs of a saved flight: its id and the fields of the duplicate key. */
export interface SavedFlightKey {
	id: string;
	departureDate: string;
	flightNumber: number | null;
	origin: string;
	destination: string;
}

/** A flight row of the file that passed every rule. */
export interface PreviewFlight {
	/** The physical line the row starts on, counted from 1 with the header on line 1. */
	line: number;
	/** The carrier as the file gives it, in capitals. */
	carrier: string;
	/** The United Express carrier the row was read from, or null for the airline itself. */
	express: ExpressCarrier | null;
	/** The flight as the API takes it. */
	flight: ImportFlight;
}

/** A flight that is already saved, or that repeats an earlier row of the file. */
export type DuplicateFlight = PreviewFlight &
	({ savedId: string; duplicateOfLine: null } | { savedId: null; duplicateOfLine: number });

/** A row that is not imported, with the reason a person reads. */
export interface BadRow {
	line: number;
	reason: string;
}

/** Activity that is not a flight and earns PQP. It is reported and not saved. */
export interface PqpActivity {
	line: number;
	date: string;
	description: string;
	pqp: number;
}

export interface ImportPreview {
	/** The flights Save sends, in the file's order. */
	newFlights: PreviewFlight[];
	duplicates: DuplicateFlight[];
	/** The parser's bad rows and the flights a rule refused, in the file's order. */
	bad: BadRow[];
	pqpActivity: PqpActivity[];
	/** The rows of other activity, which earn no PQP and are not shown. */
	otherCount: number;
	/** True when there are more new flights than one import holds, so Save would be refused. */
	tooMany: boolean;
}

/** The name of each field in a reason, as a person reads it. */
export const FIELD_LABELS: Record<FlightField, string> = {
	departureDate: 'Date',
	origin: 'Origin',
	destination: 'Destination',
	flightNumber: 'Flight number',
	cabin: 'Cabin',
	fareClass: 'Fare class',
	priceCents: 'Price',
	pqp: 'PQP',
	pqf: 'PQF',
	flownMiles: 'Flown miles'
};

/** The largest file the page reads: 5 MB, far more than years of activity. */
export const MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024;

/** The message for a file too large to read, or null for a file that may be read. */
export function fileSizeMessage(bytes: number): string | null {
	return bytes > MAX_IMPORT_FILE_BYTES
		? 'The file is larger than 5 MB, so it is not an activity CSV and was not read. Choose the activity CSV from your MileagePlus account.'
		: null;
}

function plural(count: number, one: string, many: string): string {
	return `${formatCount(count)} ${count === 1 ? one : many}`;
}

/** One sentence that gives the four groups' counts, for the page's status line. */
export function previewSummary(preview: ImportPreview): string {
	return (
		`Preview ready: ${plural(preview.newFlights.length, 'new flight', 'new flights')}, ` +
		`${plural(preview.duplicates.length, 'duplicate', 'duplicates')}, ` +
		`${plural(preview.bad.length, 'bad row', 'bad rows')} and ` +
		`${plural(preview.pqpActivity.length, 'row', 'rows')} of non-flight activity that earns PQP.`
	);
}

/** The reason for a flight of a carrier that is neither the airline nor a United Express one. */
export function carrierReason(carrier: string): string {
	return `The airline ${carrier} is neither ${AIRLINE} nor a United Express operating carrier, so the flight is not imported.`;
}

/**
 * Builds the preview from the parser's rows, in the file's order, and every saved flight. Every
 * row lands in exactly one group, except other activity, which is only counted.
 */
export function buildImportPreview(
	rows: readonly ActivityRow[],
	saved: readonly SavedFlightKey[]
): ImportPreview {
	const savedByKey = new Map<string, string>();
	for (const flight of saved) {
		const key = duplicateKey(flight);
		if (!savedByKey.has(key)) savedByKey.set(key, flight.id);
	}
	/** The line of the first flight of the file with each key, among those that passed the rules. */
	const lineByKey = new Map<string, number>();

	const preview: ImportPreview = {
		newFlights: [],
		duplicates: [],
		bad: [],
		pqpActivity: [],
		otherCount: 0,
		tooMany: false
	};

	for (const row of rows) {
		switch (row.kind) {
			case 'bad':
				preview.bad.push({ line: row.line, reason: row.reason });
				break;
			case 'other':
				preview.otherCount += 1;
				break;
			case 'pqp-activity':
				preview.pqpActivity.push({
					line: row.line,
					date: row.date,
					description: row.description,
					pqp: row.pqp
				});
				break;
			case 'flight': {
				const carrier = readCarrier(row.carrier);
				if (!carrier.ok) {
					preview.bad.push({ line: row.line, reason: carrierReason(row.carrier) });
					break;
				}
				const checked = checkFlight({
					departureDate: row.date,
					origin: row.origin,
					destination: row.destination,
					flightNumber: row.flightNumber,
					cabin: null,
					fareClass: null,
					priceCents: null,
					pqp: row.pqp,
					pqf: row.pqf === 1,
					flownMiles: null
				});
				if (!checked.ok) {
					const reasons = Object.entries(checked.errors).map(([field, message]) => {
						const name = field as FlightField;
						const value =
							name === 'origin'
								? ` ${row.origin}`
								: name === 'destination'
									? ` ${row.destination}`
									: '';
						return `${FIELD_LABELS[name]}${value}: ${message}`;
					});
					preview.bad.push({ line: row.line, reason: reasons.join(' ') });
					break;
				}
				const entry: PreviewFlight = {
					line: row.line,
					carrier: row.carrier,
					express: carrier.express,
					flight: checked.value
				};
				const key = duplicateKey(checked.value);
				const savedId = savedByKey.get(key);
				const earlierLine = lineByKey.get(key);
				if (savedId !== undefined) {
					preview.duplicates.push({ ...entry, savedId, duplicateOfLine: null });
				} else if (earlierLine !== undefined) {
					preview.duplicates.push({ ...entry, savedId: null, duplicateOfLine: earlierLine });
				} else {
					preview.newFlights.push(entry);
				}
				if (earlierLine === undefined) lineByKey.set(key, row.line);
				break;
			}
		}
	}

	preview.tooMany = preview.newFlights.length > MAX_IMPORT_FLIGHTS;
	return preview;
}
