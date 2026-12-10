// A parser for United's activity CSV, for the client and the Worker alike.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - This module is a pure function of the file's text. It MUST NOT import anything, and it MUST NOT
//   know about airports, the airline constant, the database, Node or the DOM. Whether an airport is
//   in the table, whether the carrier is the deployment's airline and whether a flight is a
//   duplicate belong to the import page.
// - It was written against the documented format, and has been run over the real file on the
//   host, which it reads with no bad row. The real format is a double-quoted header and
//   double-quoted fields, `YYYY-MM-DD` dates and numbers with one decimal place. What a later file
//   does differently MUST be fixed here, in the constants and the small functions named below,
//   without restructuring.
//
// The file
//
// - The header MUST have the columns in REQUIRED_COLUMNS. They are matched by name, ignoring case
//   and surrounding or repeated spaces, and not by position. Extra columns and any column order are
//   accepted, and an extra column is ignored. A missing column, or a column named twice, refuses the
//   whole file with a message that names it.
// - The text MAY start with a byte-order mark, and its lines MAY end in CRLF, LF or a lone CR. The
//   quoting is RFC 4180's: a field in double quotes MAY hold commas, doubled quotes and line breaks.
// - A line with no characters, and a row whose every field is empty, are skipped, so a trailing
//   blank line and a run of trailing commas make no row. They are not counted.
// - A row's line is the physical line it starts on, counted from 1 with the header on the first
//   line, so a quoted field that spans lines moves the next row's number by the lines it spans.
//
// A row's kind, decided in this order
//
// 1. A row whose Activity Type matches FLIGHT_ACTIVITY_TYPE and whose Description has the shape of
//    a flight, `<carrier> <number> <origin> - <destination>`, is a flight. Extra spaces are
//    ignored, the carrier is two characters (letters, or a letter and a digit), the flight number
//    is 1 to 4 digits and is returned as an integer, and each airport is three letters. Carrier
//    and airports are returned in capitals. A flight needs a readable date, PQP and PQF, or it is
//    a bad row.
// 2. A row whose Activity Type matches FLIGHT_ACTIVITY_TYPE and whose Description is not a flight
//    is a bad row, because United calls it a flight and its Description cannot be read as one.
// 3. A row under any other Activity Type, a blank one included, is never a flight and is never
//    refused for its Description, however much the Description looks like a flight: a seat
//    purchase or an award redemption MAY be described by its flight. If its PQP is not 0 it is
//    non-flight activity that earns PQP, which needs a readable date and PQP, and a PQF of 0 or 1.
// 4. A row under any other Activity Type whose PQP is 0 or blank and whose PQF is not 0 is a bad
//    row, because PQP activity needs PQP other than 0 and its PQF would otherwise be lost.
// 5. Every other row is other activity. A PQP that is not a number makes a bad row at step 3.
//
// The values
//
// - A date is read by the first of DATE_FORMATS that matches, and MUST be a real calendar date. A
//   slash date is read month first, as United's US site writes it. To accept another format, add one
//   entry to DATE_FORMATS.
// - PQP and PQF are numbers that MAY carry a sign (a plain or a Unicode minus), thousands commas in
//   groups of three and decimals. United writes them with one decimal place, such as `1.0`, `0.0`
//   and `123.0`. A blank one is 0. The PQF of a flight and of non-flight activity that earns PQP
//   MUST be 0 or 1, and is returned with the row. A flight's PQP MUST be a whole number, because
//   the flights table stores whole numbers. Another row's PQP MAY have a fraction.
// - A bad row's reason is a sentence for a person and MUST NOT contain a value from the file, so
//   that counts of reasons are safe to print.

/** The columns the header MUST have. The first spelling in each is the one the messages use. */
export const REQUIRED_COLUMNS = [
	'Transaction Date',
	'Activity Type',
	'Description',
	'PQF',
	'PQP',
	'PQM',
	'PQS',
	'PQD',
	'Miles'
] as const;

/**
 * An Activity Type that United uses for a flight: `Airline` as the whole value, which every flight
 * row of the real file has, or the word `flight` or `flights` anywhere in it. Case is ignored. A
 * row is a flight only when its Activity Type matches this. A row that has one and whose
 * Description is not shaped like a flight is refused rather than called other activity. The file's
 * other values are `Non-Air` and `Award`.
 */
export const FLIGHT_ACTIVITY_TYPE = /^airline$|\bflights?\b/i;

/** A flight row's Description: carrier, flight number, then origin and destination. */
const FLIGHT_DESCRIPTION =
	/^([A-Za-z][A-Za-z0-9]|[0-9][A-Za-z])\s+(\d{1,4})\s+([A-Za-z]{3})\s*[-–—]\s*([A-Za-z]{3})$/;

/** A number: optional sign, digits with optional thousands commas, optional decimals. */
const NUMBER = /^[+-]?(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)$/;

const MONTHS = [
	'january',
	'february',
	'march',
	'april',
	'may',
	'june',
	'july',
	'august',
	'september',
	'october',
	'november',
	'december'
];

/** A month's number, 1 to 12, from a name or an abbreviation such as `Jan`, `Sept` or `March`. */
function monthNumber(word: string): number {
	const lower = word.toLowerCase();
	if (lower.length < 3) return 0;
	const index = MONTHS.findIndex((name) => name.startsWith(lower));
	if (index >= 0) return index + 1;
	return lower === 'sept' ? 9 : 0;
}

type DateFormat = {
	/** For a person reading the code or a test. */
	readonly name: string;
	readonly pattern: RegExp;
	/** The year, month and day from a match, or `null` when it is not one. */
	readonly read: (match: RegExpExecArray) => readonly [number, number, number] | null;
};

/**
 * The date formats, tried in order. Adding a format is adding one entry here.
 *
 * `read` gets the pattern's groups; a month name that is not one returns `null`.
 */
export const DATE_FORMATS: readonly DateFormat[] = [
	{
		name: 'YYYY-MM-DD, with an optional time after it',
		pattern: /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ]\d{1,2}:\d{2}(?::\d{2})?)?$/,
		read: (m) => [Number(m[1]), Number(m[2]), Number(m[3])]
	},
	{
		name: 'YYYY/MM/DD',
		pattern: /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/,
		read: (m) => [Number(m[1]), Number(m[2]), Number(m[3])]
	},
	{
		name: 'M/D/YYYY and MM/DD/YYYY',
		pattern: /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/,
		read: (m) => [Number(m[3]), Number(m[1]), Number(m[2])]
	},
	{
		name: 'Mon D, YYYY and Month D, YYYY',
		pattern: /^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$/,
		read: (m) => {
			const month = monthNumber(m[1]);
			return month === 0 ? null : [Number(m[3]), month, Number(m[2])];
		}
	},
	{
		name: 'D Mon YYYY and D Month YYYY',
		pattern: /^(\d{1,2})\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})$/,
		read: (m) => {
			const month = monthNumber(m[2]);
			return month === 0 ? null : [Number(m[3]), month, Number(m[1])];
		}
	}
];

/** The date as `YYYY-MM-DD`, or `null` when no format matches or the day is not on the calendar. */
export function parseActivityDate(text: string): string | null {
	const trimmed = text.trim();
	for (const format of DATE_FORMATS) {
		const match = format.pattern.exec(trimmed);
		if (!match) continue;
		const parts = format.read(match);
		if (!parts) return null;
		const [year, month, day] = parts;
		const date = new Date(Date.UTC(2000, month - 1, day));
		date.setUTCFullYear(year);
		if (
			date.getUTCFullYear() !== year ||
			date.getUTCMonth() !== month - 1 ||
			date.getUTCDate() !== day
		) {
			return null;
		}
		return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
	}
	return null;
}

/** A PQP or PQF cell as a number, 0 for a blank one, or `null` when it is not a number. */
export function parseActivityNumber(text: string): number | null {
	const trimmed = text.trim().replaceAll('\u2212', '-');
	if (trimmed === '') return 0;
	if (!NUMBER.test(trimmed)) return null;
	const value = Number(trimmed.replaceAll(',', ''));
	// Turns -0 into 0, so that no row carries a negative zero.
	return Number.isFinite(value) ? value + 0 : null;
}

/** A flight, from a row whose Description is shaped like one. */
export type ActivityFlight = {
	readonly kind: 'flight';
	/** The physical line the row starts on. */
	readonly line: number;
	readonly activityType: string;
	/** The departure date, `YYYY-MM-DD`. */
	readonly date: string;
	/** The marketing carrier, in capitals. */
	readonly carrier: string;
	/** The flight number as an integer, 1 to 9999. */
	readonly flightNumber: number;
	/** Three capital letters. */
	readonly origin: string;
	/** Three capital letters. */
	readonly destination: string;
	readonly pqp: number;
	/** 0 or 1. */
	readonly pqf: number;
};

/** Activity that is not a flight and earns PQP, such as an Economy Plus purchase. */
export type ActivityPqp = {
	readonly kind: 'pqp-activity';
	readonly line: number;
	readonly activityType: string;
	/** The activity's date, `YYYY-MM-DD`. */
	readonly date: string;
	/** The Description, trimmed, with each run of white space as one space. */
	readonly description: string;
	/** Not 0. */
	readonly pqp: number;
	/** 0 or 1, from the PQF column. */
	readonly pqf: number;
};

/** Activity that is not a flight and earns no PQP, such as a row that earns only award miles. */
export type ActivityOther = {
	readonly kind: 'other';
	readonly line: number;
	readonly activityType: string;
	readonly description: string;
};

/** A row that cannot be read. The reason holds no value from the file. */
export type ActivityBad = {
	readonly kind: 'bad';
	readonly line: number;
	/** The Activity Type, when the row has one that could be read. */
	readonly activityType: string | null;
	readonly reason: string;
};

export type ActivityRow = ActivityFlight | ActivityPqp | ActivityOther | ActivityBad;

export type ActivityParse =
	/** The file's rows, in order. A file with only a header has none. */
	| { readonly ok: true; readonly rows: readonly ActivityRow[] }
	/** The file is refused as a whole. The message holds no value from the file. */
	| { readonly ok: false; readonly message: string };

type RawRecord = {
	readonly fields: string[];
	/** The physical line the record starts on. */
	readonly line: number;
	/** Set when the record's quoting cannot be read. */
	readonly fault: string | null;
};

/**
 * Splits CSV into records as RFC 4180 describes it, reading a quoting fault into the record, not
 * throwing, so that one bad row does not hide the rest. After a fault in the middle of a line, the
 * rest of that line is dropped. An unclosed quote takes the rest of the text.
 */
function splitRecords(text: string): RawRecord[] {
	const source = text.startsWith('\uFEFF') ? text.slice(1) : text;
	const records: RawRecord[] = [];
	let fields: string[] = [];
	let field = '';
	let line = 1;
	let recordLine = 1;
	let fault: string | null = null;
	let quoted = false;
	let closed = false;
	let started = false;

	const endRecord = () => {
		fields.push(field);
		records.push({ fields, line: recordLine, fault });
		fields = [];
		field = '';
		fault = null;
		closed = false;
		started = false;
	};

	for (let i = 0; i < source.length; i++) {
		const c = source[i];
		if (quoted) {
			if (c === '"') {
				if (source[i + 1] === '"') {
					field += '"';
					i++;
				} else {
					quoted = false;
					closed = true;
				}
			} else {
				if (c === '\n' || (c === '\r' && source[i + 1] !== '\n')) line++;
				field += c;
			}
			continue;
		}
		if (fault !== null) {
			// Skip to the end of the line, then end the record.
			if (c !== '\n' && c !== '\r') continue;
		}
		if (c === ',') {
			fields.push(field);
			field = '';
			closed = false;
			started = true;
		} else if (c === '\n' || c === '\r') {
			if (c === '\r' && source[i + 1] === '\n') i++;
			endRecord();
			line++;
			recordLine = line;
		} else if (c === '"') {
			if (field !== '' || closed) fault = 'A quote appears in the middle of a field.';
			else quoted = true;
			started = true;
		} else if (closed) {
			fault = 'Text follows a closing quote.';
		} else {
			field += c;
			started = true;
		}
	}
	if (quoted) {
		fault = 'A quoted field is never closed, so the rest of the file is part of it.';
		endRecord();
	} else if (started || field !== '' || fields.length > 0 || closed) {
		endRecord();
	}
	return records;
}

/** True for a record with no characters, or only empty fields. */
function isBlank(record: RawRecord): boolean {
	return record.fault === null && record.fields.every((field) => field.trim() === '');
}

/** The header's columns by name, or the message that refuses the file. */
function readHeader(record: RawRecord): Map<string, number> | string {
	if (record.fault !== null) return `The header row cannot be read: ${record.fault}`;
	const normal = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();
	const found = new Map<string, number>();
	const twice = new Set<string>();
	record.fields.forEach((name, index) => {
		const key = normal(name);
		if (found.has(key)) twice.add(key);
		else found.set(key, index);
	});
	const missing = REQUIRED_COLUMNS.filter((name) => !found.has(normal(name)));
	if (missing.length > 0) {
		return `The header is missing ${missing.length === 1 ? 'the column' : 'the columns'} ${missing.join(', ')}.`;
	}
	const repeated = REQUIRED_COLUMNS.filter((name) => twice.has(normal(name)));
	if (repeated.length > 0) {
		return `The header names ${repeated.length === 1 ? 'the column' : 'the columns'} ${repeated.join(', ')} more than once.`;
	}
	return new Map(REQUIRED_COLUMNS.map((name) => [name, found.get(normal(name))!]));
}

function tidy(text: string): string {
	return text.trim().replace(/\s+/g, ' ');
}

/**
 * Parses United's activity CSV. The file is refused as a whole only for a header that cannot be
 * read; every other fault is a bad row. The rows come back in the file's order.
 */
export function parseActivityCsv(text: string): ActivityParse {
	const records = splitRecords(text).filter((record) => !isBlank(record));
	const headerRecord = records[0];
	if (!headerRecord) {
		return {
			ok: false,
			message: `The file has no header row. The columns are ${REQUIRED_COLUMNS.join(', ')}.`
		};
	}
	const columns = readHeader(headerRecord);
	if (typeof columns === 'string') return { ok: false, message: columns };
	const width = headerRecord.fields.length;
	const at = (name: (typeof REQUIRED_COLUMNS)[number]) => columns.get(name)!;

	const rows: ActivityRow[] = [];
	for (const record of records.slice(1)) {
		const { line, fields } = record;
		const cell = (name: (typeof REQUIRED_COLUMNS)[number]) => fields[at(name)] ?? '';
		const activityType = fields.length > at('Activity Type') ? tidy(cell('Activity Type')) : null;
		const bad = (reason: string) => rows.push({ kind: 'bad', line, activityType, reason });

		if (record.fault !== null) {
			bad(record.fault);
			continue;
		}
		// Empty fields after the last column are harmless, as when a tool pads every row with commas.
		while (fields.length > width && fields.at(-1)!.trim() === '') fields.pop();
		if (fields.length !== width) {
			bad(`The row has ${fields.length} fields, and the header has ${width}.`);
			continue;
		}

		const description = tidy(cell('Description'));
		const flight = FLIGHT_DESCRIPTION.exec(description);
		const pqpText = cell('PQP');
		const pqp = parseActivityNumber(pqpText);

		const flightType = activityType !== null && FLIGHT_ACTIVITY_TYPE.test(activityType);

		if (flight && flightType) {
			const date = parseActivityDate(cell('Transaction Date'));
			if (date === null) {
				bad('The Transaction Date is not a date in a known format.');
				continue;
			}
			if (pqp === null) {
				bad('The PQP is not a number.');
				continue;
			}
			if (!Number.isInteger(pqp)) {
				bad('The PQP is not a whole number.');
				continue;
			}
			const pqf = parseActivityNumber(cell('PQF'));
			if (pqf === null) {
				bad('The PQF is not a number.');
				continue;
			}
			if (pqf !== 0 && pqf !== 1) {
				bad('The PQF is not 0 or 1.');
				continue;
			}
			const flightNumber = Number(flight[2]);
			if (flightNumber === 0) {
				bad('The flight number is 0.');
				continue;
			}
			rows.push({
				kind: 'flight',
				line,
				activityType: activityType ?? '',
				date,
				carrier: flight[1].toUpperCase(),
				flightNumber,
				origin: flight[3].toUpperCase(),
				destination: flight[4].toUpperCase(),
				pqp,
				pqf
			});
			continue;
		}

		if (flightType) {
			bad('The activity is a flight, but its Description is not a carrier, a number and a route.');
			continue;
		}

		const pqf = parseActivityNumber(cell('PQF'));

		if (pqpText.trim() !== '' && pqp !== 0) {
			if (pqp === null) {
				bad('The PQP is not a number.');
				continue;
			}
			const date = parseActivityDate(cell('Transaction Date'));
			if (date === null) {
				bad('The Transaction Date is not a date in a known format.');
				continue;
			}
			if (pqf === null) {
				bad('The PQF is not a number.');
				continue;
			}
			if (pqf !== 0 && pqf !== 1) {
				bad('The PQF is not 0 or 1.');
				continue;
			}
			rows.push({
				kind: 'pqp-activity',
				line,
				activityType: activityType ?? '',
				date,
				description,
				pqp,
				pqf
			});
			continue;
		}

		if (pqf !== 0) {
			bad(
				pqf === null
					? 'The PQF is not a number.'
					: 'The activity earned a PQF and no PQP, and PQP activity needs PQP other than 0, so it is not imported.'
			);
			continue;
		}

		rows.push({ kind: 'other', line, activityType: activityType ?? '', description });
	}
	return { ok: true, rows };
}
