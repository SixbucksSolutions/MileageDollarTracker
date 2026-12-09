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

import { AIRLINE, CURRENCY } from '#lib/deployment.ts';

/** The cabins the `flights.cabin` column accepts. */
export type Cabin = 'economy' | 'premium_economy' | 'business' | 'first';

/** The fields of a flight that a caller supplies. */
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
	/** The distance flown, a positive whole number, or null when it is not known. */
	flownMiles: number | null;
};

/**
 * A stored flight: its input fields, its id, which is its UUIDv4 in lower case, the airline, which
 * is always `AIRLINE`, and the currency as stored. A row saved before the currency became a
 * constant can hold a code other than `CURRENCY`, and a row whose currency is null reads as
 * `CURRENCY`.
 */
export type Flight = FlightInput & { id: string; airline: string; currency: string };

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
};

const columns =
	'uuid, departure_date, origin, destination, flight_number, cabin, fare_class, price_cents, ' +
	'currency, pqp, pqf, flown_miles';

function toFlight(row: FlightRow): Flight {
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
		flownMiles: row.flown_miles
	};
}

/**
 * The values of a flight's input in the column order of `writeColumns`, ready to bind.
 *
 * No carrier or currency is among them, whatever the input holds, so a caller cannot choose either.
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
		input.pqf ? 1 : 0,
		input.flownMiles ?? null
	];
}

// The columns an update replaces. An insert adds `uuid` in front of them, and an update never
// touches it. Neither writes the carrier or currency columns.
const writeColumns = [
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

/**
 * Lists every flight, newest departure date first and, within a date, newest added first.
 *
 * Flights on one date are ordered by `created_at` descending, and last by uuid. `created_at` has a
 * resolution of one second, so flights added in the same second are ordered by uuid, which is
 * arbitrary but is the same on every call.
 *
 * Throws when the database fails, so a caller sees the failure instead of an empty list.
 */
export async function listFlights(db: D1Database): Promise<Flight[]> {
	const { results } = await db
		.prepare(`SELECT ${columns} FROM flights ORDER BY departure_date DESC, created_at DESC, uuid`)
		.bind()
		.all<FlightRow>();
	return results.map(toFlight);
}

/**
 * Reads one flight.
 *
 * Returns null when no flight has that id, and throws when the database fails.
 */
export async function getFlight(db: D1Database, id: string): Promise<Flight | null> {
	const row = await db
		.prepare(`SELECT ${columns} FROM flights WHERE uuid = ?`)
		.bind(id)
		.first<FlightRow>();
	return row ? toFlight(row) : null;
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
	const insertColumns = ['uuid', ...writeColumns];
	const placeholders = insertColumns.map(() => '?').join(', ');
	await db
		.prepare(`INSERT INTO flights (${insertColumns.join(', ')}) VALUES (${placeholders})`)
		.bind(id, ...toParams(input))
		.run();
	return id;
}

/**
 * Replaces every input field of a flight and sets `updated_at` to the current time.
 *
 * Returns false when no flight has that id. Throws when the database refuses the row or fails,
 * on the same terms as {@link createFlight}.
 */
export async function updateFlight(
	db: D1Database,
	id: string,
	input: FlightInput
): Promise<boolean> {
	const assignments = writeColumns.map((column) => `${column} = ?`).join(', ');
	const result = await db
		.prepare(`UPDATE flights SET ${assignments}, updated_at = datetime('now') WHERE uuid = ?`)
		.bind(...toParams(input), id)
		.run();
	return result.meta.changes > 0;
}

/**
 * Deletes a flight.
 *
 * Returns false when no flight has that id, and throws when the database fails.
 */
export async function deleteFlight(db: D1Database, id: string): Promise<boolean> {
	const result = await db.prepare('DELETE FROM flights WHERE uuid = ?').bind(id).run();
	return result.meta.changes > 0;
}
