// The only code that reads or writes the `flights` table.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// Every query MUST use bound parameters, and a value MUST NOT be interpolated into SQL. Money is
// integer cents, and nothing here converts it to a float.
//
// A flight's id is a UUIDv4, kept in the `uuid` column, which is the table's primary key from
// migration 0005 on, and written by `createFlight` from `crypto.randomUUID()`. A query keys on
// `uuid`, and an update never changes it.
//
// The airline and the currency are constants of the deployment, not inputs. The two carrier
// columns and the currency column stay in the table, nullable with the defaults `UA`, `UA` and
// `USD`, because the v0.02 code that ran between migration 0005 and this code's deploy wrote them.
// Code here MUST NOT write any of the three, so that their defaults fill them on an insert and a
// later migration can drop them, and MUST NOT read the carrier columns: a flight's airline is
// `AIRLINE`. The currency is still read, so that a price saved in another currency is shown with
// its code, so the migration that drops `currency` MUST come after a deploy of code that no
// longer reads it.
//
// A flight MAY be on a ticket (migration 0010, card #178): `ticket_id` names it, and the ticket's
// airfare is split across its flights by `src/lib/ticket-split.ts`. Code here MUST NOT write
// `ticket_id` or store a share, because the split is worked out on every read; only
// `src/lib/server/tickets.ts` writes `ticket_id`. Every read here MUST give each flight its price from
// `flightPrices`, and so MUST read, with the flights it returns, every other flight of their tickets,
// as `withTicketFlights` does, because a share depends on all of them. A flight is on a ticket only
// when its `ticket_id` names a saved ticket, as `ON_TICKET` tests it; a `ticket_id` with no saved
// ticket counts as none everywhere.
//
// A flight on a ticket takes its price from the ticket (Terry, 2026-12-18, Q2 on #86; card #181), so
// `updateFlight` MUST refuse a price above zero for one, and MUST check that in the statement that
// writes, so that a ticket that takes the flight between a read and the write cannot leave a typed
// price on it. A price of zero counts as no price, so it is taken, and a flight on a ticket keeps a
// null `price_cents` whatever it is sent. `deleteFlight` MUST refuse a flight on a ticket the same way,
// because the ticket's split would lose a flight unseen.
//
// The flown miles are worked out from the airports from v1.07 (card #181), so code here MUST NOT
// write `flown_miles` any more. A new flight takes the column's default, null, and an edit leaves the
// value saved before v1.07 as it was. The column stays until a later migration drops it, and a read
// still returns it as `flownMiles`, which the API does not show.

import { AIRLINE, CURRENCY } from '#lib/deployment.ts';
import { flightPrices, type FlightPrice } from '#lib/ticket-split.ts';
import { addWithKey, bodySha256, type KeyedAddResult } from './idempotency.ts';

/** The cabins the `flights.cabin` column accepts. */
export type Cabin = 'economy' | 'premium_economy' | 'premium_plus' | 'business' | 'first';

/** The fields of a flight that a caller supplies. `flownMiles` is never written. */
export type FlightInput = {
	/** The departure date as `YYYY-MM-DD`. */
	departureDate: string;
	/** The origin airport, three capital letters. */
	origin: string;
	/** The destination airport, three capital letters and not the origin. */
	destination: string;
	/**
	 * The flight number, a whole number from 1 to 9999, or null for a row saved before the column
	 * existed.
	 */
	flightNumber: number | null;
	/** The cabin, or null when it is not known. */
	cabin: Cabin | null;
	/** The fare class, one capital letter, or null when it is not known. */
	fareClass: string | null;
	/**
	 * The price paid in hundredths of the currency unit, as a whole number, or null when it is not
	 * known.
	 */
	priceCents: number | null;
	/** The PQP posted for the flight, a whole number. */
	pqp: number;
	/** Whether the flight counted as a Premier qualifying flight. */
	pqf: boolean;
	/**
	 * The distance flown as typed before v1.07, a positive whole number, or null. It is read from the
	 * table and never written, because the miles are worked out from the airports.
	 */
	flownMiles: number | null;
};

/**
 * A stored flight: its input fields, its id, which is its UUIDv4 in lower case, the airline, which
 * is always `AIRLINE`, and the currency as stored. A row saved before the currency became a
 * constant can hold a code other than `CURRENCY`, and a row whose currency is null reads as
 * `CURRENCY`.
 *
 * `priceCents` is the typed price as stored, which is null for a flight on a ticket. `ticketId` is the
 * id of the ticket the flight is on, or null when it is on none, a `ticket_id` with no saved ticket
 * included. `price` is the flight's price as `flightPrices` in `src/lib/ticket-split.ts` works it out:
 * its share of its ticket, its typed price in `CURRENCY`, or an estimate from its PQP, or null when it
 * has none of them. `flightJson` in `flight-api.ts` turns both into the API's fields.
 */
export type Flight = FlightInput & {
	id: string;
	airline: string;
	currency: string;
	ticketId: string | null;
	price: FlightPrice | null;
};

type FlightRow = {
	uuid: string;
	departure_date: string;
	origin: string;
	destination: string;
	flight_number: number | null;
	cabin: Cabin | null;
	fare_class: string | null;
	price_cents: number | null;
	currency: string | null;
	pqp: number;
	pqf: number;
	flown_miles: number | null;
	ticket_id: string | null;
	/** The airfare of the flight's ticket, or null when it is on none or the ticket is not saved. */
	ticket_airfare_cents: number | null;
};

const columns =
	'uuid, departure_date, origin, destination, flight_number, cabin, fare_class, price_cents, ' +
	'currency, pqp, pqf, flown_miles, ticket_id, ' +
	'(SELECT airfare_cents FROM tickets WHERE tickets.uuid = flights.ticket_id) AS ticket_airfare_cents';

/**
 * The WHERE of a read of the flights that `wanted` picks and of every other flight of their tickets,
 * so that each of their shares can be worked out. `wanted` MUST name the table's columns unqualified
 * and MUST NOT hold a value, only bound parameters.
 */
function withTicketFlights(wanted: string): string {
	return `${wanted} OR ticket_id IN (SELECT ticket_id FROM flights WHERE ${wanted})`;
}

/**
 * The flights of `rows`, in their order, each with its price. `rows` MUST hold every flight of each
 * ticket that any of them is on.
 */
function toFlights(rows: readonly FlightRow[]): Flight[] {
	const prices = flightPrices(
		rows.map((row) => ({
			id: row.uuid,
			departureDate: row.departure_date,
			flightNumber: row.flight_number,
			pqp: row.pqp,
			ticketId: row.ticket_id,
			ticketAirfareCents: row.ticket_airfare_cents,
			priceCents: row.price_cents,
			currency: row.currency ?? CURRENCY
		}))
	);
	return rows.map((row) => toFlight(row, prices.get(row.uuid) ?? null));
}

function toFlight(row: FlightRow, price: FlightPrice | null): Flight {
	return {
		id: row.uuid,
		departureDate: row.departure_date,
		origin: row.origin,
		destination: row.destination,
		airline: AIRLINE,
		flightNumber: row.flight_number,
		cabin: row.cabin,
		fareClass: row.fare_class,
		priceCents: row.price_cents,
		currency: row.currency ?? CURRENCY,
		pqp: row.pqp,
		pqf: row.pqf === 1,
		flownMiles: row.flown_miles,
		ticketId: row.ticket_airfare_cents === null ? null : row.ticket_id,
		price
	};
}

/**
 * The values of a flight's input in the column order of `writeColumns`, ready to bind.
 *
 * No carrier, currency or flown miles are among them, whatever the input holds, so a caller cannot
 * choose any of them.
 * D1 throws when it is asked to bind `undefined`, so every nullable field is turned into null here,
 * in case a caller leaves one out.
 */
function toParams(input: FlightInput): (string | number | null)[] {
	return [
		input.departureDate,
		input.origin,
		input.destination,
		input.flightNumber ?? null,
		input.cabin ?? null,
		input.fareClass ?? null,
		input.priceCents ?? null,
		input.pqp,
		input.pqf ? 1 : 0
	];
}

// The columns an update replaces. An insert adds `uuid` in front of them, and an update never
// touches it. Neither writes the carrier, currency, flown miles or ticket columns.
const writeColumns = [
	'departure_date',
	'origin',
	'destination',
	'flight_number',
	'cabin',
	'fare_class',
	'price_cents',
	'pqp',
	'pqf'
];

/**
 * True, in SQL, when the row of `flights` is on a saved ticket. A `ticket_id` with no saved ticket,
 * which only a restore part way through can leave, counts as no ticket, as a read counts it.
 */
export const ON_TICKET =
	'(flights.ticket_id IS NOT NULL AND EXISTS ' +
	'(SELECT 1 FROM tickets WHERE tickets.uuid = flights.ticket_id))';

/**
 * Lists every flight, newest departure date first and, within a date, the most recently saved
 * first. This order is part of the API's contract from version `2026-12-14` (card #96).
 *
 * Flights on one date are ordered by `created_at` descending, then by rowid descending.
 * `created_at` has a resolution of one second, so flights saved in the same second, such as the
 * flights of one import, are ordered by rowid, newest first, so that a flight later in an import
 * comes before an earlier one, the same on every call, as `listPqpActivity` orders its rows. The
 * rowid follows the order of the writes only until the rows are written again. A restore from a
 * backup writes them in uuid order, so after one the flights of one second are listed in the
 * reverse order of their uuids, and a migration that rebuilds the table, as 0005 did, sets the
 * rowids in the order it copies the rows.
 *
 * Throws when the database fails, so a caller sees the failure instead of an empty list.
 */
export async function listFlights(db: D1Database): Promise<Flight[]> {
	return flightsOf(await prepareListFlights(db).all());
}

/**
 * Prepares the read of {@link listFlights}, without running it, so that a caller can put it in one
 * D1 batch with other reads, such as the export does, and read every table at one moment. Its
 * result is turned into flights by {@link flightsOf}.
 */
export function prepareListFlights(db: D1Database): D1PreparedStatement {
	return db
		.prepare(
			`SELECT ${columns} FROM flights ORDER BY departure_date DESC, created_at DESC, rowid DESC`
		)
		.bind();
}

/** The flights of the result of {@link prepareListFlights}'s statement, in its order. */
export function flightsOf(result: D1Result<unknown>): Flight[] {
	return toFlights(result.results as FlightRow[]);
}

/**
 * Reads one flight.
 *
 * Returns null when no flight has that id, and throws when the database fails.
 */
export async function getFlight(db: D1Database, id: string): Promise<Flight | null> {
	const { results } = await db
		.prepare(`SELECT ${columns} FROM flights WHERE ${withTicketFlights('uuid = ?1')}`)
		.bind(id)
		.all<FlightRow>();
	return toFlights(results).find((flight) => flight.id === id) ?? null;
}

/**
 * Stores a new flight under a fresh `crypto.randomUUID()` and returns that id.
 *
 * Throws when the database refuses the row, for example when a CHECK constraint fails. A caller
 * MUST validate the input first and SHOULD treat a throw as an unexpected failure, so the
 * constraints stay a last line of defence and not the form's error messages.
 */
export async function createFlight(db: D1Database, input: FlightInput): Promise<string> {
	const id = crypto.randomUUID();
	await prepareInsertFlight(db, id, input).run();
	return id;
}

/** Prepares the INSERT of a new flight under `id`, without running it. */
function prepareInsertFlight(db: D1Database, id: string, input: FlightInput): D1PreparedStatement {
	const insertColumns = ['uuid', ...writeColumns];
	const placeholders = insertColumns.map(() => '?').join(', ');
	return db
		.prepare(`INSERT INTO flights (${insertColumns.join(', ')}) VALUES (${placeholders})`)
		.bind(id, ...toParams(input));
}

/**
 * The SHA-256 of a flight's body as an `Idempotency-Key` compares it: its ten input fields by name,
 * a missing optional one as null, in the canonical form that `idempotency.ts` describes.
 */
export function flightBodySha256(input: FlightInput): Promise<string> {
	return bodySha256({
		departureDate: input.departureDate,
		origin: input.origin,
		destination: input.destination,
		flightNumber: input.flightNumber ?? null,
		cabin: input.cabin ?? null,
		fareClass: input.fareClass ?? null,
		priceCents: input.priceCents ?? null,
		pqp: input.pqp,
		pqf: input.pqf,
		flownMiles: input.flownMiles ?? null
	});
}

/**
 * Stores a new flight for an add that carries an `Idempotency-Key`, by the rules of
 * `idempotency.ts`: the key and the flight are saved in one batch, and a key that an earlier add
 * saved answers the add without saving anything. Throws on the same terms as {@link createFlight}.
 */
export async function createFlightWithKey(
	db: D1Database,
	input: FlightInput,
	key: string,
	now: Date = new Date()
): Promise<KeyedAddResult> {
	return addWithKey(db, {
		key,
		resource: 'flights',
		bodySha256: await flightBodySha256(input),
		now,
		insert: (id) => prepareInsertFlight(db, id, input)
	});
}

/** What a write of one saved flight came to. */
export type FlightWriteResult =
	/** The flight was written. */
	| 'done'
	/** No flight has that id. */
	| 'not-found'
	/** The flight is on a ticket, which refuses the write. Nothing was written. */
	| 'on-ticket';

/** True when a flight has the id, whatever its ticket. */
async function flightExists(db: D1Database, id: string): Promise<boolean> {
	return (await db.prepare('SELECT 1 FROM flights WHERE uuid = ?').bind(id).first()) !== null;
}

/**
 * Replaces every input field of a flight and sets `updated_at` to the current time.
 *
 * A price above zero for a flight on a ticket is refused with `on-ticket` and writes nothing, and the
 * statement that writes checks it, so that no ticket can take the flight in between. A flight on a
 * ticket keeps a null `price_cents` whatever price it is sent, so a price of zero, which counts as no
 * price, is taken for one and not saved.
 *
 * Returns `not-found` when no flight has that id. Throws when the database refuses the row or fails,
 * on the same terms as {@link createFlight}.
 */
export async function updateFlight(
	db: D1Database,
	id: string,
	input: FlightInput
): Promise<FlightWriteResult> {
	const assignments = writeColumns
		.map((column) =>
			column === 'price_cents'
				? `price_cents = CASE WHEN ${ON_TICKET} THEN NULL ELSE ? END`
				: `${column} = ?`
		)
		.join(', ');
	const priced =
		input.priceCents !== null && input.priceCents !== undefined && input.priceCents > 0;
	const result = await db
		.prepare(
			`UPDATE flights SET ${assignments}, updated_at = datetime('now') ` +
				`WHERE uuid = ? AND NOT (? AND ${ON_TICKET})`
		)
		.bind(...toParams(input), id, priced ? 1 : 0)
		.run();
	if (result.meta.changes > 0) return 'done';
	return (await flightExists(db, id)) ? 'on-ticket' : 'not-found';
}

/**
 * Deletes a flight. A flight on a ticket is refused with `on-ticket` until it is taken off its
 * ticket, and the statement that deletes checks it, so that no ticket can take the flight in between.
 *
 * Returns `not-found` when no flight has that id, and throws when the database fails.
 */
export async function deleteFlight(db: D1Database, id: string): Promise<FlightWriteResult> {
	const result = await db
		.prepare(`DELETE FROM flights WHERE uuid = ? AND NOT ${ON_TICKET}`)
		.bind(id)
		.run();
	if (result.meta.changes > 0) return 'done';
	return (await flightExists(db, id)) ? 'on-ticket' : 'not-found';
}

/**
 * A flight of an import that is already saved: its index in the import, and the id of the saved
 * flight it repeats. A saved flight that has no flight number repeats nothing.
 */
export type SavedDuplicate = { index: number; savedId: string };

// The columns that make two flights the same flight. The airline is the deployment's constant, so
// it is not among them.
const duplicateColumns = ['departure_date', 'flight_number', 'origin', 'destination'];

/**
 * The flights as one JSON array, which a statement reads with `json_each` as a single bound
 * parameter, so that the number of flights does not count against D1's limit of bound parameters
 * per statement. Each element's keys are the column names, and `pqf` is 1 or 0.
 */
function rowsJson(inputs: readonly FlightInput[], ids: readonly string[] = []): string {
	return JSON.stringify(
		inputs.map((input, index) => {
			const values = toParams(input);
			const row: Record<string, string | number | null> = { uuid: ids[index] ?? null };
			writeColumns.forEach((column, at) => (row[column] = values[at]));
			return row;
		})
	);
}

/** True when the flight in the JSON element `j` has the same key as the saved flight `f`. */
const sameFlight = duplicateColumns
	.map((column) => `f.${column} = json_extract(j.value, '$.${column}')`)
	.join(' AND ');

/**
 * Finds the flights of an import that are already saved: those whose departure date, flight
 * number, origin and destination equal a saved flight's. It returns one entry for each such
 * flight, in the import's order, naming the earliest saved flight it repeats. It reads the table
 * once, whatever the number of flights. Throws when the database fails.
 */
export async function findSavedDuplicates(
	db: D1Database,
	inputs: readonly FlightInput[]
): Promise<SavedDuplicate[]> {
	if (inputs.length === 0) return [];
	const { results } = await db
		.prepare(
			`SELECT CAST(j.key AS INTEGER) AS idx, f.uuid AS uuid FROM json_each(?1) AS j ` +
				`JOIN flights AS f ON ${sameFlight} ORDER BY idx, f.created_at, f.uuid`
		)
		.bind(rowsJson(inputs))
		.all<{ idx: number; uuid: string }>();
	const found: SavedDuplicate[] = [];
	for (const { idx, uuid } of results) {
		if (found.at(-1)?.index !== idx) found.push({ index: idx, savedId: uuid });
	}
	return found;
}

// The corrections of an import (card #66). RFC 2119 keywords; the capitals are load-bearing.
//
// - An update names a saved flight by its id and carries the PQP and PQF to save, and the saved
//   PQP and PQF that the caller read when it chose to send it, `previousPqp` and `previousPqf`.
// - An update MUST change only the flight's PQP, its PQF and its `updated_at`.
// - The import MUST be refused when any update's flight is gone, or no longer has its
//   `previousPqp` and `previousPqf`, so that a flight edited or corrected after the caller read it
//   is never overwritten. The check MUST run inside the D1 batch that writes the import, as
//   `prepareFlightUpdates`'s guard does, so that no write can land between the check and the
//   update, and a refusal rolls back the whole batch, flights and activity included.

/** A correction of a saved flight's PQP and PQF, as `parseImportJson` reads it. */
export type FlightUpdate = {
	id: string;
	pqp: number;
	pqf: boolean;
	previousPqp: number;
	previousPqf: boolean;
};

/** An update of an import whose flight is gone or changed: its index in the import, and its id. */
export type UpdateConflict = { index: number; id: string };

/**
 * The updates as one JSON array, which a statement reads with `json_each` as a single bound
 * parameter. Each element's PQF values are 1 or 0, as the table stores them.
 */
function updatesJson(updates: readonly FlightUpdate[]): string {
	return JSON.stringify(
		updates.map((update) => ({
			id: update.id,
			pqp: update.pqp,
			pqf: update.pqf ? 1 : 0,
			previous_pqp: update.previousPqp,
			previous_pqf: update.previousPqf ? 1 : 0
		}))
	);
}

/** True when a saved flight still has the id, the PQP and the PQF the update in `j` read. */
const unchangedSince =
	`EXISTS (SELECT 1 FROM flights AS f WHERE f.uuid = json_extract(j.value, '$.id') ` +
	`AND f.pqp = json_extract(j.value, '$.previous_pqp') ` +
	`AND f.pqf = json_extract(j.value, '$.previous_pqf'))`;

/**
 * Finds the updates of an import whose flight is gone or no longer has the update's `previousPqp`
 * and `previousPqf`, in the import's order, and none exactly when `prepareFlightUpdates`'s guard
 * would pass. It reads the table once, whatever the number of updates. Throws when the database
 * fails.
 */
export async function findUpdateConflicts(
	db: D1Database,
	updates: readonly FlightUpdate[]
): Promise<UpdateConflict[]> {
	if (updates.length === 0) return [];
	const { results } = await db
		.prepare(
			`SELECT CAST(j.key AS INTEGER) AS idx FROM json_each(?1) AS j ` +
				`WHERE NOT ${unchangedSince} ORDER BY idx`
		)
		.bind(updatesJson(updates))
		.all<{ idx: number }>();
	return results.map(({ idx }) => ({ index: idx, id: updates[idx].id }));
}

/**
 * Prepares the updates of an import, without running them, so that a caller can put them in one
 * D1 batch with the rest of the import, and D1 saves all of it or none. It prepares two statements,
 * each with one bound parameter, whatever the number of updates, and none for no updates. The ids
 * MUST be distinct, as `parseImportJson` makes them.
 *
 * The first statement is the guard: it inserts a flight with a null uuid, which the table's NOT
 * NULL refuses, for each update whose flight is gone or no longer has its `previousPqp` and
 * `previousPqf`, and inserts nothing otherwise, so a stale update fails the whole batch. The second
 * sets each flight's PQP, PQF and `updated_at`, and nothing else. The guard comes first, so it
 * reads the flights as they were before this batch changed any of them.
 */
export function prepareFlightUpdates(
	db: D1Database,
	updates: readonly FlightUpdate[]
): D1PreparedStatement[] {
	if (updates.length === 0) return [];
	const json = updatesJson(updates);
	const field = (name: string) =>
		`(SELECT json_extract(j.value, '$.${name}') FROM json_each(?1) AS j ` +
		`WHERE json_extract(j.value, '$.id') = flights.uuid)`;
	return [
		db
			.prepare(
				`INSERT INTO flights (uuid) SELECT NULL FROM json_each(?1) AS j WHERE NOT ${unchangedSince}`
			)
			.bind(json),
		db
			.prepare(
				`UPDATE flights SET pqp = ${field('pqp')}, pqf = ${field('pqf')}, ` +
					`updated_at = datetime('now') ` +
					`WHERE uuid IN (SELECT json_extract(value, '$.id') FROM json_each(?1))`
			)
			.bind(json)
	];
}

/** Picks the flights whose ids are in the JSON array bound as `?1`. */
const byIds = 'uuid IN (SELECT value FROM json_each(?1))';

/**
 * Reads the flights with the given ids, in the order of `ids`. Throws when one of them is missing,
 * which after an import that succeeded means the database failed or the flight was deleted since.
 */
export async function readFlightsByIds(db: D1Database, ids: readonly string[]): Promise<Flight[]> {
	if (ids.length === 0) return [];
	const { results } = await db
		.prepare(`SELECT ${columns} FROM flights WHERE ${withTicketFlights(byIds)}`)
		.bind(JSON.stringify(ids))
		.all<FlightRow>();
	const byId = new Map(toFlights(results).map((flight) => [flight.id, flight]));
	return ids.map((id) => {
		const flight = byId.get(id);
		if (flight === undefined) throw new Error('A flight that was just corrected cannot be read.');
		return flight;
	});
}

/** What an import came to: every flight saved, or none because some were already saved. */
export type ImportResult =
	{ ok: true; flights: Flight[] } | { ok: false; duplicates: SavedDuplicate[] };

/**
 * Saves every flight of an import, each under a fresh `crypto.randomUUID()`, or none of them, and
 * returns the saved flights in the order given.
 *
 * The caller MUST have checked every flight and refused one that repeats another of the same
 * import, and SHOULD have refused the import if `findSavedDuplicates` found any. That check and
 * this write are separate requests, so a flight saved in between would not be seen by it. The
 * insert therefore checks again, as it writes: a row that repeats a saved flight gets a null uuid,
 * which the table's NOT NULL refuses, and D1 then rolls back the whole batch. The insert and the
 * read that follows it are one D1 batch, which D1 runs as one transaction, so no other write can
 * land between the check and the insert, and a failure saves nothing. When the insert fails, this
 * function looks for the duplicates again and returns them, and if it finds none, it throws the
 * database's error.
 *
 * It sends two statements, each with one bound parameter, whatever the number of flights.
 *
 * `extra` are statements of the same import that MUST be saved with the flights or not at all,
 * such as its updates from `prepareFlightUpdates` and its PQP activity rows from
 * `preparePqpActivityImport`. They run in the same batch, after the insert and before the read, in
 * the order given, so that a failure of any of them saves nothing. With no flights, the batch holds
 * only them. A failure that is not a duplicate flight is thrown, and the caller looks for its own
 * cause, such as a duplicate activity row or a stale update.
 */
export async function importFlights(
	db: D1Database,
	inputs: readonly FlightInput[],
	extra: readonly D1PreparedStatement[] = []
): Promise<ImportResult> {
	if (inputs.length === 0) {
		if (extra.length > 0) await db.batch([...extra]);
		return { ok: true, flights: [] };
	}
	const ids = inputs.map(() => crypto.randomUUID());
	const insertColumns = ['uuid', ...writeColumns];
	const guardedUuid =
		`CASE WHEN EXISTS (SELECT 1 FROM flights AS f WHERE ${sameFlight}) ` +
		`THEN NULL ELSE json_extract(j.value, '$.uuid') END`;
	const selected = [
		guardedUuid,
		...writeColumns.map((column) => `json_extract(j.value, '$.${column}')`)
	];
	const insert = db
		.prepare(
			`INSERT INTO flights (${insertColumns.join(', ')}) ` +
				`SELECT ${selected.join(', ')} FROM json_each(?1) AS j ORDER BY j.key`
		)
		.bind(rowsJson(inputs, ids));
	const read = db
		.prepare(`SELECT ${columns} FROM flights WHERE ${withTicketFlights(byIds)}`)
		.bind(JSON.stringify(ids));

	let rows: FlightRow[];
	try {
		const results = await db.batch<FlightRow>([insert, ...extra, read]);
		rows = results[results.length - 1].results;
	} catch (error) {
		const duplicates = await findSavedDuplicates(db, inputs);
		if (duplicates.length > 0) return { ok: false, duplicates };
		throw error;
	}

	const byId = new Map(toFlights(rows).map((flight) => [flight.id, flight]));
	const flights = ids.map((id) => byId.get(id));
	if (flights.some((flight) => flight === undefined)) {
		throw new Error('A flight that was just imported cannot be read.');
	}
	return { ok: true, flights: flights as Flight[] };
}
