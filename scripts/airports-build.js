// Builds the airport table from OurAirports' airports.csv and the extras file.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// This module holds the logic and has no side effects, so that the tests can run it on a small
// fictional file. scripts/build-airports.js is the command that reads and writes the real files.
//
// Every fault in the input MUST make the build throw, and the build MUST NOT skip a row it cannot
// read: a table that is quietly short of an airport would refuse a real flight.

/** The countries whose airports are in the table: the US and the US territories United serves as domestic. */
export const COUNTRIES = ['US', 'PR', 'GU', 'VI', 'AS', 'MP'];

/** Where the table's coordinates are cut, in decimal places: 4 places is about 11 metres. */
export const COORDINATE_PLACES = 4;

/** The columns of airports.csv that the build reads. */
const COLUMNS = [
	'name',
	'latitude_deg',
	'longitude_deg',
	'iso_country',
	'municipality',
	'scheduled_service',
	'iata_code'
];

const CODE = /^[A-Z]{3}$/;

/**
 * Parses CSV as RFC 4180 describes it: quoted fields, doubled quotes, and line breaks inside quotes.
 * A fault throws, with the line it is on. Each record carries the physical line it starts on, which
 * differs from its position once a quoted field spans lines.
 *
 * @param {string} text
 * @returns {{ fields: string[], line: number }[]} The records, a final empty line not counted.
 */
export function parseCsvRecords(text) {
	const source = text.startsWith('﻿') ? text.slice(1) : text;
	/** @type {{ fields: string[], line: number }[]} */
	const records = [];
	let recordLine = 1;
	/** @type {string[]} */
	let record = [];
	let field = '';
	let quoted = false;
	/** True once a quoted field has closed, until the field ends. */
	let closed = false;
	let line = 1;
	let i = 0;

	/** @param {string} message @returns {never} */
	const fail = (message) => {
		throw new Error(`airports.csv line ${line}: ${message}`);
	};

	while (i < source.length) {
		const c = source[i];
		if (quoted) {
			if (c === '"') {
				if (source[i + 1] === '"') {
					field += '"';
					i += 2;
					continue;
				}
				quoted = false;
				closed = true;
			} else {
				if (c === '\n') line++;
				field += c;
			}
			i++;
			continue;
		}
		if (c === ',') {
			record.push(field);
			field = '';
			closed = false;
		} else if (c === '\n' || c === '\r') {
			if (c === '\r' && source[i + 1] === '\n') i++;
			record.push(field);
			records.push({ fields: record, line: recordLine });
			record = [];
			field = '';
			closed = false;
			line++;
			recordLine = line;
		} else if (c === '"') {
			if (field !== '' || closed) fail('A quote in the middle of a field.');
			quoted = true;
		} else {
			if (closed) fail('Text after a closing quote.');
			field += c;
		}
		i++;
	}
	if (quoted) fail('A quoted field is never closed.');
	if (field !== '' || record.length > 0 || closed) {
		record.push(field);
		records.push({ fields: record, line: recordLine });
	}
	return records;
}

/**
 * The same parse as parseCsvRecords, as the fields only.
 *
 * @param {string} text
 * @returns {string[][]}
 */
export function parseCsv(text) {
	return parseCsvRecords(text).map((record) => record.fields);
}

/**
 * @typedef {object} Airport
 * @property {string} code
 * @property {string} name
 * @property {string} municipality
 * @property {string} country
 * @property {number} latitude
 * @property {number} longitude
 */

/**
 * Cuts a coordinate to COORDINATE_PLACES, as a number that prints with no trailing zeros.
 *
 * @param {string} text
 * @param {string} what
 * @param {number} limit The largest absolute value the coordinate may have.
 * @returns {number}
 */
function coordinate(text, what, limit) {
	if (!/^-?\d+(\.\d+)?$/.test(text)) throw new Error(`${what} "${text}" is not a number.`);
	const value = Number(text);
	if (Math.abs(value) > limit) throw new Error(`${what} ${text} is out of range.`);
	// Number(x.toFixed(n)) is exact here, and turns -0 into 0 so that no "-0" is printed.
	return Number(value.toFixed(COORDINATE_PLACES)) + 0;
}

/**
 * @param {string[]} cells
 * @param {Map<string, number>} index
 * @param {number} line
 * @returns {Airport}
 */
function readAirport(cells, index, line) {
	/** @param {string} column */
	const cell = (column) => (cells[/** @type {number} */ (index.get(column))] ?? '').trim();
	const code = cell('iata_code');
	try {
		const name = cell('name');
		if (name === '') throw new Error('The name is empty.');
		return {
			code,
			name,
			municipality: cell('municipality'),
			country: cell('iso_country'),
			latitude: coordinate(cell('latitude_deg'), 'The latitude', 90),
			longitude: coordinate(cell('longitude_deg'), 'The longitude', 180)
		};
	} catch (error) {
		throw new Error(
			`airports.csv line ${line}, airport ${code}: ${error instanceof Error ? error.message : String(error)}`,
			{ cause: error }
		);
	}
}

/**
 * Checks the extras file's content: a JSON array of three-capital-letter codes, each once.
 *
 * @param {unknown} extras
 * @returns {string[]}
 */
export function checkExtras(extras) {
	if (!Array.isArray(extras)) throw new Error('The extras file MUST be a JSON array of codes.');
	/** @type {Set<string>} */
	const seen = new Set();
	for (const code of /** @type {unknown[]} */ (extras)) {
		if (typeof code !== 'string' || !CODE.test(code)) {
			throw new Error(
				`The extras file has ${JSON.stringify(code)}, which is not three capital letters.`
			);
		}
		if (seen.has(code)) throw new Error(`The extras file has ${code} twice.`);
		seen.add(code);
	}
	return [...seen];
}

/**
 * Builds the table: every airport with a three-letter IATA code, scheduled service and a country in
 * COUNTRIES, plus each extra's code, filled in from the same file. Sorted by code.
 *
 * @param {string} csv The text of airports.csv.
 * @param {unknown} extras The parsed extras file.
 * @returns {Airport[]}
 */
export function buildAirports(csv, extras) {
	const extraCodes = checkExtras(extras);
	const records = parseCsvRecords(csv);
	const headerRecord = records.shift();
	if (!headerRecord) throw new Error('airports.csv is empty.');
	const header = headerRecord.fields;
	/** @type {Map<string, number>} */
	const index = new Map(header.map((name, position) => [name, position]));
	for (const column of COLUMNS) {
		if (!index.has(column)) throw new Error(`airports.csv has no ${column} column.`);
	}
	const column = (/** @type {string[]} */ cells, /** @type {string} */ name) =>
		(cells[/** @type {number} */ (index.get(name))] ?? '').trim();

	/** @type {Map<string, Airport>} */
	const table = new Map();
	/** @type {Map<string, Airport[]>} */
	const wanted = new Map(extraCodes.map((code) => [code, []]));

	records.forEach(({ fields: cells, line }) => {
		if (cells.length !== header.length) {
			throw new Error(
				`airports.csv line ${line}: ${cells.length} fields, but the header has ${header.length}.`
			);
		}
		const iata = column(cells, 'iata_code');
		if (iata === '') return;
		const extra = wanted.get(iata);
		const inFilter =
			column(cells, 'scheduled_service') === 'yes' &&
			COUNTRIES.includes(column(cells, 'iso_country'));
		if (!inFilter && !extra) return;
		if (!CODE.test(iata)) {
			throw new Error(
				`airports.csv line ${line}: the IATA code "${iata}" is not three capital letters.`
			);
		}
		const airport = readAirport(cells, index, line);
		if (extra) extra.push(airport);
		if (!inFilter) return;
		if (table.has(iata))
			throw new Error(`airports.csv line ${line}: the code ${iata} appears twice.`);
		table.set(iata, airport);
	});

	for (const [code, found] of wanted) {
		if (found.length === 0) throw new Error(`The extra ${code} is not in airports.csv.`);
		if (found.length > 1)
			throw new Error(`The extra ${code} is in airports.csv ${found.length} times.`);
		if (table.has(code)) {
			throw new Error(`The extra ${code} is already in the table; remove it from the extras file.`);
		}
		table.set(code, found[0]);
	}

	return [...table.values()].sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0));
}

/**
 * The text of src/lib/airports-data.ts for a table. The same table always gives the same text.
 *
 * @param {Airport[]} airports Sorted by code.
 * @returns {string}
 */
export function renderModule(airports) {
	const rows = airports.map(
		(a) =>
			`\t[${[a.code, a.name, a.municipality, a.country].map((s) => JSON.stringify(s)).join(', ')}, ${a.latitude}, ${a.longitude}]`
	);
	return [
		"// Generated by scripts/build-airports.js from OurAirports' airports.csv (public domain) and",
		'// scripts/airport-extras.json. Do not edit by hand; the README says how to update it.',
		'',
		'/** Code, name, municipality, ISO country, latitude, longitude. */',
		'export type AirportRow = readonly [',
		'\tcode: string,',
		'\tname: string,',
		'\tmunicipality: string,',
		'\tcountry: string,',
		'\tlatitude: number,',
		'\tlongitude: number',
		'];',
		'',
		'export const AIRPORT_ROWS: readonly AirportRow[] = [',
		rows.join(',\n'),
		'];',
		''
	].join('\n');
}
