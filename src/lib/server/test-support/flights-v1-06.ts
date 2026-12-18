// Test support: the `flights` code of v1.06, the last that knows no `tickets` table and no `ticket_id`
// column. It is the code still deployed while the deploy workflow applies migration 0010, and the code
// that a test of an earlier migration runs as the code deployed then, because today's reads need the
// table and the column of migration 0010.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - The statements are word for word those that `src/lib/server/flights.ts` and
//   `src/lib/server/years.ts` at commit c6f07e8 build. They are the statements that
//   `migration-0009.spec.ts` captured at commit 53d452d, because `git diff 53d452d c6f07e8 --
//   src/lib/server/flights.ts` changes only the `Cabin` type and `years.ts`'s `flightQuery` is the same
//   text. `git show c6f07e8:src/lib/server/flights.ts` shows the source to check them against. They
//   MUST NOT be changed to follow today's code.
// - This file MUST NOT be imported by code that ships in the Worker.
import type { FlightInput } from '../flights.ts';

/** Each statement of the v1.06 code, word for word. */
export const V106_SQL = {
	list: 'SELECT uuid, departure_date, origin, destination, flight_number, cabin, fare_class, price_cents, currency, pqp, pqf, flown_miles FROM flights ORDER BY departure_date DESC, created_at DESC, rowid DESC',
	get: 'SELECT uuid, departure_date, origin, destination, flight_number, cabin, fare_class, price_cents, currency, pqp, pqf, flown_miles FROM flights WHERE uuid = ?',
	insert:
		'INSERT INTO flights (uuid, departure_date, origin, destination, flight_number, cabin, fare_class, price_cents, pqp, pqf, flown_miles) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
	update:
		"UPDATE flights SET departure_date = ?, origin = ?, destination = ?, flight_number = ?, cabin = ?, fare_class = ?, price_cents = ?, pqp = ?, pqf = ?, flown_miles = ?, updated_at = datetime('now') WHERE uuid = ?",
	delete: 'DELETE FROM flights WHERE uuid = ?',
	savedDuplicates:
		"SELECT CAST(j.key AS INTEGER) AS idx, f.uuid AS uuid FROM json_each(?1) AS j JOIN flights AS f ON f.departure_date = json_extract(j.value, '$.departure_date') AND f.flight_number = json_extract(j.value, '$.flight_number') AND f.origin = json_extract(j.value, '$.origin') AND f.destination = json_extract(j.value, '$.destination') ORDER BY idx, f.created_at, f.uuid",
	importInsert:
		"INSERT INTO flights (uuid, departure_date, origin, destination, flight_number, cabin, fare_class, price_cents, pqp, pqf, flown_miles) SELECT CASE WHEN EXISTS (SELECT 1 FROM flights AS f WHERE f.departure_date = json_extract(j.value, '$.departure_date') AND f.flight_number = json_extract(j.value, '$.flight_number') AND f.origin = json_extract(j.value, '$.origin') AND f.destination = json_extract(j.value, '$.destination')) THEN NULL ELSE json_extract(j.value, '$.uuid') END, json_extract(j.value, '$.departure_date'), json_extract(j.value, '$.origin'), json_extract(j.value, '$.destination'), json_extract(j.value, '$.flight_number'), json_extract(j.value, '$.cabin'), json_extract(j.value, '$.fare_class'), json_extract(j.value, '$.price_cents'), json_extract(j.value, '$.pqp'), json_extract(j.value, '$.pqf'), json_extract(j.value, '$.flown_miles') FROM json_each(?1) AS j ORDER BY j.key",
	updateConflicts:
		"SELECT CAST(j.key AS INTEGER) AS idx FROM json_each(?1) AS j WHERE NOT EXISTS (SELECT 1 FROM flights AS f WHERE f.uuid = json_extract(j.value, '$.id') AND f.pqp = json_extract(j.value, '$.previous_pqp') AND f.pqf = json_extract(j.value, '$.previous_pqf')) ORDER BY idx",
	updateGuard:
		"INSERT INTO flights (uuid) SELECT NULL FROM json_each(?1) AS j WHERE NOT EXISTS (SELECT 1 FROM flights AS f WHERE f.uuid = json_extract(j.value, '$.id') AND f.pqp = json_extract(j.value, '$.previous_pqp') AND f.pqf = json_extract(j.value, '$.previous_pqf'))",
	updatePqp:
		"UPDATE flights SET pqp = (SELECT json_extract(j.value, '$.pqp') FROM json_each(?1) AS j WHERE json_extract(j.value, '$.id') = flights.uuid), pqf = (SELECT json_extract(j.value, '$.pqf') FROM json_each(?1) AS j WHERE json_extract(j.value, '$.id') = flights.uuid), updated_at = datetime('now') WHERE uuid IN (SELECT json_extract(value, '$.id') FROM json_each(?1))",
	readByIds:
		'SELECT uuid, departure_date, origin, destination, flight_number, cabin, fare_class, price_cents, currency, pqp, pqf, flown_miles FROM flights WHERE uuid IN (SELECT value FROM json_each(?1))',
	years: 'SELECT departure_date, origin, destination, cabin, pqp, pqf FROM flights'
} as const;

/** A flight's row as the v1.06 code reads it. */
export interface V106Row {
	uuid: string;
	departure_date: string;
	origin: string;
	destination: string;
	flight_number: number | null;
	cabin: string | null;
	fare_class: string | null;
	price_cents: number | null;
	currency: string | null;
	pqp: number;
	pqf: number;
	flown_miles: number | null;
}

/** The values the v1.06 code binds for a flight, in the column order of its insert and update. */
export function v106Params(input: FlightInput): (string | number | null)[] {
	return [
		input.departureDate,
		input.origin,
		input.destination,
		input.flightNumber ?? null,
		input.cabin ?? null,
		input.fareClass ?? null,
		input.priceCents ?? null,
		input.pqp,
		input.pqf ? 1 : 0,
		input.flownMiles ?? null
	];
}

/** Saves a flight as the v1.06 code does, and returns its id. */
export async function v106Create(db: D1Database, input: FlightInput): Promise<string> {
	const id = crypto.randomUUID();
	await db
		.prepare(V106_SQL.insert)
		.bind(id, ...v106Params(input))
		.run();
	return id;
}

/** Reads a flight as the v1.06 code does, or null when there is none. */
export function v106Get(db: D1Database, id: string): Promise<V106Row | null> {
	return db.prepare(V106_SQL.get).bind(id).first<V106Row>();
}

/** Lists every flight as the v1.06 code does, in its order. */
export async function v106List(db: D1Database): Promise<V106Row[]> {
	return (await db.prepare(V106_SQL.list).all<V106Row>()).results;
}

/** Replaces a flight as the v1.06 code does, and says whether there was one. */
export async function v106Update(db: D1Database, id: string, input: FlightInput): Promise<boolean> {
	const result = await db
		.prepare(V106_SQL.update)
		.bind(...v106Params(input), id)
		.run();
	return result.meta.changes > 0;
}

/** Deletes a flight as the v1.06 code does, and says whether there was one. */
export async function v106Delete(db: D1Database, id: string): Promise<boolean> {
	return (await db.prepare(V106_SQL.delete).bind(id).run()).meta.changes > 0;
}

/**
 * Imports flights as the v1.06 code does, its insert and its read in one batch, and returns the rows
 * it read. Throws when the batch fails, as when a flight is already saved.
 */
export async function v106Import(
	db: D1Database,
	inputs: readonly FlightInput[]
): Promise<V106Row[]> {
	const ids = inputs.map(() => crypto.randomUUID());
	const columns = [
		'departure_date',
		'origin',
		'destination',
		'flight_number',
		'cabin',
		'fare_class',
		'price_cents',
		'pqp',
		'pqf',
		'flown_miles'
	];
	const rows = inputs.map((input, index) => {
		const values = v106Params(input);
		const row: Record<string, string | number | null> = { uuid: ids[index] };
		columns.forEach((column, at) => (row[column] = values[at]));
		return row;
	});
	const [, read] = await db.batch<V106Row>([
		db.prepare(V106_SQL.importInsert).bind(JSON.stringify(rows)),
		db.prepare(V106_SQL.readByIds).bind(JSON.stringify(ids))
	]);
	return read.results;
}
