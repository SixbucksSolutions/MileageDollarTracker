// The import page's preview: which rows of United's activity CSV are new flights, flights whose
// PQP or PQF changed, duplicate flights, new PQP activity, duplicate PQP activity, and bad rows.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - This module is a pure function of the parsed rows, the saved flights and the saved PQP activity.
//   It MUST NOT touch the DOM, the network or the database, so that every decision the page shows
//   is tested here.
// - A row the preview calls new MUST be one the server accepts. So each flight goes through
//   `checkFlight` from `flight-rules.ts`, the rules the API applies, with the cabin, the fare class,
//   the price and the flown miles null, because the file has none of them, and PQF as a boolean.
//   Cabin is never inferred from fare class. Each activity row goes through `checkPqpActivity` from
//   `pqp-activity-rules.ts`, the rules the API applies to it.
// - The carrier is read by `readCarrier`: the deployment's airline, or a United Express operating
//   carrier, which counts as that airline. The flight number is kept exactly as the file gives it.
// - A flight of any other carrier is a partner flight (Terry, 2026-12-10). It MUST become a PQP
//   activity row with the file's date, PQP and PQF, and a description built from the row's carrier,
//   flight number and route, `<carrier> <number> <origin> - <destination>`, by
//   `partnerDescription`. The description is built rather than copied, so that a later file that
//   spaces or dashes the route differently gives the same duplicate key. A partner flight counts
//   toward PQP and PQF and MUST NOT count toward the flights operated by the airline, and the page
//   MUST say so. One that earns neither PQP nor PQF is other activity, as a non-flight row that earns
//   no PQP is. One that earns a PQF and no PQP is a bad row, because an activity row's PQP MUST NOT
//   be 0.
// - A non-flight row that earns PQP becomes a PQP activity row with the file's date, description,
//   PQP and PQF. One that earns a PQF and no PQP is a bad row, which the parser reports.
// - Two flights are the same flight by `duplicateKey` from `flight-import.ts`, the key the server's
//   409 uses: departure date, flight number, origin and destination.
// - The first flight of the file with a key that matches a saved flight is a duplicate when a saved
//   flight with the key has the same PQP and PQF, and it names that flight. Otherwise it is a flight
//   whose PQP or PQF changed (card #66), which names the first saved flight with the key, in the
//   order given, and carries that flight's PQP and PQF beside the file's, and Save sends it as an
//   update of that flight, with the saved values as `previousPqp` and `previousPqf`.
// - A flight that repeats an earlier flight of the file that passed every rule is a duplicate,
//   because one flight cannot be flown twice, and it MUST NOT be a changed flight. It names the
//   saved flight when the first flight of its key is a duplicate of one, as before card #66, and
//   otherwise the first flight's line.
// - Activity rows follow the rule for copies, which the server applies too (card #64, in
//   `src/lib/server/pqp-activity.ts`). Rows with the same `activityDuplicateKey`, date, description
//   and PQP, are copies of one key, and rows of the file MUST NOT be treated as duplicates of each
//   other. If the file holds n copies of a key that passed every rule, and m rows of the key are
//   saved, the first min(n, m) copies, in the file's order, are duplicates, the j-th naming the
//   key's j-th saved row, and the other max(n - m, 0) are new. Each new copy carries m as
//   `savedCopies`, which Save sends, so that the server refuses the import if more rows of the key
//   have been saved since. A partner flight is an activity row, so it follows this rule too.
// - The saved flights and the saved activity MUST be every saved one, because one left out would
//   preview as new and the server's 409 would then refuse the whole import. The saved activity
//   MUST be given oldest first, as `listPqpActivityOldestFirst` gives it, because the j-th copy
//   names the j-th saved row of its key in the order given, and the server numbers them oldest
//   first.
// - A file larger than `MAX_IMPORT_FILE_BYTES` MUST be refused before it is read, so that a wrong
//   file cannot freeze the tab.
// - This file MUST stay usable from both the client and the server, so it MUST NOT import anything
//   from `src/lib/server/`.
import type { ActivityFlight, ActivityRow } from './activity-csv.ts';
import {
	activityDuplicateKey,
	duplicateKey,
	MAX_IMPORT_ITEMS,
	type ImportFlight
} from './flight-import.ts';
import { checkFlight, type FlightField } from './flight-rules.ts';
import { formatCount } from './flight-display.ts';
import {
	checkPqpActivity,
	type PqpActivityField,
	type PqpActivityFields
} from './pqp-activity-rules.ts';
import { readCarrier, type ExpressCarrier } from './united-express.ts';

/**
 * What the preview needs of a saved flight: its id, the fields of the duplicate key, and its PQP
 * and PQF, which decide whether a match is a duplicate or a changed flight.
 */
export interface SavedFlightKey {
	id: string;
	departureDate: string;
	flightNumber: number | null;
	origin: string;
	destination: string;
	pqp: number;
	pqf: boolean;
}

/** What the preview needs of a saved PQP activity row: its id and the fields of the duplicate key. */
export interface SavedActivityKey {
	id: string;
	activityDate: string;
	description: string;
	pqpTenths: number;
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

/**
 * A flight of the file that matches a saved flight whose PQP or PQF differs: the saved flight's id
 * and its PQP and PQF, which Save sends as `previousPqp` and `previousPqf` beside the file's values.
 */
export type ChangedFlight = PreviewFlight & {
	savedId: string;
	savedPqp: number;
	savedPqf: boolean;
};

/** A flight that is already saved, or that repeats an earlier row of the file. */
export type DuplicateFlight = PreviewFlight &
	({ savedId: string; duplicateOfLine: null } | { savedId: null; duplicateOfLine: number });

/** A row of the file, a partner flight or non-flight activity, that is a PQP activity row. */
export interface PreviewActivity {
	/** The physical line the row starts on, counted from 1 with the header on line 1. */
	line: number;
	/** The carrier of a partner flight as the file gives it, in capitals, or null for any other row. */
	partnerCarrier: string | null;
	/** The row's fields as `checkPqpActivity` returns them, with the PQP in tenths. */
	activity: PqpActivityFields;
	/** The number of saved rows with the row's date, description and PQP, which Save sends. */
	savedCopies: number;
}

/** An activity row that is a copy of a saved row, by the rule for copies: the saved row's id. */
export type DuplicateActivity = PreviewActivity & { savedId: string };

/** A row that is not imported, with the reason a person reads. */
export interface BadRow {
	line: number;
	reason: string;
}

export interface ImportPreview {
	/** The flights Save sends, in the file's order. */
	newFlights: PreviewFlight[];
	/** The saved flights whose PQP or PQF Save corrects, in the file's order. */
	changedFlights: ChangedFlight[];
	duplicates: DuplicateFlight[];
	/** The PQP activity rows Save sends, in the file's order. */
	newActivity: PreviewActivity[];
	duplicateActivity: DuplicateActivity[];
	/** The parser's bad rows and the rows a rule refused, in the file's order. */
	bad: BadRow[];
	/** The rows of other activity, which earn no PQP and are not shown. */
	otherCount: number;
	/**
	 * True when there are more new flights, changed flights and new activity rows than one import
	 * holds, so Save would be refused.
	 */
	tooMany: boolean;
}

/** The name of each flight field in a reason, as a person reads it. */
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
	flownMiles: 'Miles flown'
};

/** The name of each activity field in a reason, as a person reads it. */
export const ACTIVITY_FIELD_LABELS: Record<PqpActivityField, string> = {
	activityDate: 'Date',
	description: 'Description',
	pqp: 'PQP',
	pqf: 'PQF',
	annualRecurring: 'Annual recurring'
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

/** One sentence that gives the six groups' counts, for the page's status line. */
export function previewSummary(preview: ImportPreview): string {
	return (
		`Preview ready: ${plural(preview.newFlights.length, 'new flight', 'new flights')}, ` +
		`${plural(preview.changedFlights.length, 'flight whose PQP or PQF changed', 'flights whose PQP or PQF changed')}, ` +
		`${plural(preview.duplicates.length, 'duplicate flight', 'duplicate flights')}, ` +
		`${plural(preview.newActivity.length, 'new PQP activity row', 'new PQP activity rows')}, ` +
		`${plural(preview.duplicateActivity.length, 'duplicate PQP activity row', 'duplicate PQP activity rows')} and ` +
		`${plural(preview.bad.length, 'bad row', 'bad rows')}.`
	);
}

/** The description of a partner flight's activity row: carrier, flight number and route. */
export function partnerDescription(flight: ActivityFlight): string {
	return `${flight.carrier} ${flight.flightNumber} ${flight.origin} - ${flight.destination}`;
}

/** The number of rows of one activity group that are partner flights, for the note beside them. */
export function partnerFlightCount(entries: readonly PreviewActivity[]): number {
	return entries.filter((entry) => entry.partnerCarrier !== null).length;
}

/** The reason for a partner flight that earned a PQF and no PQP, which cannot be saved. */
export function partnerNoPqpReason(carrier: string): string {
	return `The partner flight of ${carrier} earned a PQF and no PQP, and PQP activity needs PQP other than 0, so it is not imported.`;
}

/** The reasons a rule gave, each after its field's name, in one sentence list. */
function reasonOf<F extends string>(
	errors: Partial<Record<F, string>>,
	labels: Record<F, string>,
	value: (field: F) => string = () => ''
): string {
	return Object.entries(errors)
		.map(([field, message]) => `${labels[field as F]}${value(field as F)}: ${message as string}`)
		.join(' ');
}

/** True when a flight of the file has the PQP and PQF of a saved flight. */
function samePqpAndPqf(flight: ImportFlight, saved: SavedFlightKey): boolean {
	return flight.pqp === saved.pqp && flight.pqf === saved.pqf;
}

/**
 * Builds the preview from the parser's rows, in the file's order, every saved flight and every
 * saved activity row. Every row lands in exactly one group, except other activity, which is only
 * counted.
 */
export function buildImportPreview(
	rows: readonly ActivityRow[],
	saved: readonly SavedFlightKey[],
	savedActivity: readonly SavedActivityKey[]
): ImportPreview {
	/** The saved flights of each key, in the order given. */
	const savedByKey = new Map<string, SavedFlightKey[]>();
	for (const flight of saved) {
		const key = duplicateKey(flight);
		const flights = savedByKey.get(key);
		if (flights === undefined) savedByKey.set(key, [flight]);
		else flights.push(flight);
	}
	/** The ids of the saved activity rows of each key, in the order given, which is oldest first. */
	const savedActivityByKey = new Map<string, string[]>();
	for (const row of savedActivity) {
		const key = activityDuplicateKey(row);
		const ids = savedActivityByKey.get(key);
		if (ids === undefined) savedActivityByKey.set(key, [row.id]);
		else ids.push(row.id);
	}
	/**
	 * The first flight of the file with each key, among those that passed the rules: its line, and
	 * the saved flight it is a duplicate of, or null when it is new or changed.
	 */
	const firstByKey = new Map<string, { line: number; savedId: string | null }>();
	/** The number of activity rows of the file with each key so far, among those that passed. */
	const activityCopiesByKey = new Map<string, number>();

	const preview: ImportPreview = {
		newFlights: [],
		changedFlights: [],
		duplicates: [],
		newActivity: [],
		duplicateActivity: [],
		bad: [],
		otherCount: 0,
		tooMany: false
	};

	/** Puts a row that passed the activity rules in New or Duplicate activity, by the rule for copies. */
	const addActivity = (entry: Omit<PreviewActivity, 'savedCopies'>) => {
		const key = activityDuplicateKey(entry.activity);
		const saved = savedActivityByKey.get(key) ?? [];
		const copy = (activityCopiesByKey.get(key) ?? 0) + 1;
		activityCopiesByKey.set(key, copy);
		const row: PreviewActivity = { ...entry, savedCopies: saved.length };
		if (copy <= saved.length) {
			preview.duplicateActivity.push({ ...row, savedId: saved[copy - 1] });
		} else {
			preview.newActivity.push(row);
		}
	};

	/** Checks a row as an activity row, and puts it in a group. */
	const readActivity = (
		line: number,
		partnerCarrier: string | null,
		candidate: Parameters<typeof checkPqpActivity>[0]
	) => {
		const checked = checkPqpActivity(candidate);
		if (!checked.ok) {
			preview.bad.push({ line, reason: reasonOf(checked.errors, ACTIVITY_FIELD_LABELS) });
			return;
		}
		addActivity({ line, partnerCarrier, activity: checked.value });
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
				readActivity(row.line, null, {
					activityDate: row.date,
					description: row.description,
					pqp: row.pqp,
					pqf: row.pqf
				});
				break;
			case 'flight': {
				const carrier = readCarrier(row.carrier);
				if (!carrier.ok) {
					if (row.pqp === 0 && row.pqf === 0) preview.otherCount += 1;
					else if (row.pqp === 0)
						preview.bad.push({ line: row.line, reason: partnerNoPqpReason(row.carrier) });
					else
						readActivity(row.line, row.carrier, {
							activityDate: row.date,
							description: partnerDescription(row),
							pqp: row.pqp,
							pqf: row.pqf
						});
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
					const reason = reasonOf(checked.errors, FIELD_LABELS, (name) =>
						name === 'origin'
							? ` ${row.origin}`
							: name === 'destination'
								? ` ${row.destination}`
								: ''
					);
					preview.bad.push({ line: row.line, reason });
					break;
				}
				const entry: PreviewFlight = {
					line: row.line,
					carrier: row.carrier,
					express: carrier.express,
					flight: checked.value
				};
				const key = duplicateKey(checked.value);
				const earlier = firstByKey.get(key);
				if (earlier !== undefined) {
					preview.duplicates.push(
						earlier.savedId === null
							? { ...entry, savedId: null, duplicateOfLine: earlier.line }
							: { ...entry, savedId: earlier.savedId, duplicateOfLine: null }
					);
					break;
				}
				const matches = savedByKey.get(key) ?? [];
				const same = matches.find((match) => samePqpAndPqf(checked.value, match));
				if (same !== undefined) {
					preview.duplicates.push({ ...entry, savedId: same.id, duplicateOfLine: null });
				} else if (matches.length > 0) {
					preview.changedFlights.push({
						...entry,
						savedId: matches[0].id,
						savedPqp: matches[0].pqp,
						savedPqf: matches[0].pqf
					});
				} else {
					preview.newFlights.push(entry);
				}
				firstByKey.set(key, { line: row.line, savedId: same?.id ?? null });
				break;
			}
		}
	}

	preview.tooMany =
		preview.newFlights.length + preview.changedFlights.length + preview.newActivity.length >
		MAX_IMPORT_ITEMS;
	return preview;
}
