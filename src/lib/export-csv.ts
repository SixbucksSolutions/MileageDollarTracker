// The CSV of the export: one file of flights and one of PQP activity rows, each the JSON export's
// list written as a table (card #77).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - A file is a header row of the JSON's field names, then one row per item, in the order given.
//   The fields are fixed here, in the JSON's key order, and not read from the first item, so a file
//   of no items still has its header row. A test checks each list against the JSON the API sends.
//   The flights' file has two more columns after the JSON's keys, `ticket_id` and
//   `ticket_airfare_cents` (card #182), named in snake case as the card names them. They come last, so
//   that a reader that takes the columns by position keeps every column it had. `ticket_id` is the
//   JSON's `ticketId`, and `ticket_airfare_cents` the whole airfare of that ticket, repeated on each
//   of its flights' rows. Both are empty for a flight on no ticket.
// - The quoting is RFC 4180's: a field that holds a comma, a double quote, a CR or an LF is put in
//   double quotes, with each double quote inside doubled. A field with a leading or trailing space or
//   tab is quoted as well, so that a reader that trims unquoted fields keeps them. Every row, the
//   last included, ends with CRLF.
// - A value is written as the JSON gives it: a string as it is, a number as `JSON.stringify` writes
//   it, a boolean as `true` or `false`, and null as an empty field.
// - A value MUST NOT be changed to guard a spreadsheet against a formula, such as by a leading `'`
//   before `=`, `+`, `-` or `@`, because the file is a copy of the data and a round trip MUST give
//   back what was saved. A negative PQP starts with `-` and is written as it is.
// - This file MUST stay usable from both the client and the server, so it MUST NOT import anything
//   from `src/lib/server/`.

/** The fields of a flight's CSV: the key order of a flight's JSON, then the two ticket columns. */
export const FLIGHT_CSV_FIELDS = [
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
	'ticket_id',
	'ticket_airfare_cents'
] as const;

/** The fields of a PQP activity row's CSV, in the key order of a row's JSON. */
export const PQP_ACTIVITY_CSV_FIELDS = [
	'id',
	'activityDate',
	'description',
	'pqp',
	'pqf',
	'annualRecurring'
] as const;

/** The media type of an exported CSV file. */
export const CSV_CONTENT_TYPE = 'text/csv; charset=utf-8';

/** The end of every row. */
const CRLF = '\r\n';

/** True when a field MUST be put in double quotes. */
const NEEDS_QUOTES = /[",\r\n]|^[ \t]|[ \t]$/;

/** One value as the text of a field, before quoting. */
function text(value: unknown, field: string): string {
	if (value === null) return '';
	if (typeof value === 'string') return value;
	if (typeof value === 'boolean') return value ? 'true' : 'false';
	if (typeof value === 'number' && Number.isFinite(value)) return JSON.stringify(value);
	throw new TypeError(`The field ${field} holds a value that a CSV field cannot carry, or none.`);
}

/** One field, quoted when it needs to be. */
function quote(field: string): string {
	return NEEDS_QUOTES.test(field) ? `"${field.replaceAll('"', '""')}"` : field;
}

/**
 * Writes items as CSV: a header row of `fields`, then one row per item with each field's value, in
 * the order given. Throws when a value is missing or is not a string, a finite number, a boolean or
 * null, so that an item that lost a field is not written with an empty one.
 */
export function toCsv(
	fields: readonly string[],
	items: readonly Readonly<Record<string, unknown>>[]
): string {
	const rows = [fields.map(quote).join(',')];
	for (const item of items) {
		rows.push(fields.map((field) => quote(text(item[field], field))).join(','));
	}
	return rows.map((row) => row + CRLF).join('');
}
