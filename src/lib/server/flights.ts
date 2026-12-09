// The only code that reads or writes the `flights` table.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// Every query MUST use bound parameters, and a value MUST NOT be interpolated into SQL. Money is
// integer cents, and nothing here converts it to a float.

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
	/** The carrier that flew the flight, two capital letters or digits. */
	operatingCarrier: string;
	/** The carrier that sold the flight, two capital letters or digits. */
	marketingCarrier: string;
	cabin: Cabin;
	/** The fare class, one capital letter. */
	fareClass: string;
	/** The price paid in the smallest unit of `currency`, as a whole number of cents. */
	priceCents: number;
	/** The ISO 4217 currency code, three capital letters. */
	currency: string;
	/** The PQP posted for the flight, a whole number. */
	pqp: number;
	/** Whether the flight counted as a Premier qualifying flight. */
	pqf: boolean;
	/** The distance flown, a positive whole number, or null when it is not known. */
	flownMiles: number | null;
};

/** A stored flight: its input fields and the id the database assigned. */
export type Flight = FlightInput & { id: number };

type FlightRow = {
	id: number;
	departure_date: string;
	origin: string;
	destination: string;
	operating_carrier: string;
	marketing_carrier: string;
	cabin: Cabin;
	fare_class: string;
	price_cents: number;
	currency: string;
	pqp: number;
	pqf: number;
	flown_miles: number | null;
};

const columns =
	'id, departure_date, origin, destination, operating_carrier, marketing_carrier, cabin, ' +
	'fare_class, price_cents, currency, pqp, pqf, flown_miles';

function toFlight(row: FlightRow): Flight {
	return {
		id: row.id,
		departureDate: row.departure_date,
		origin: row.origin,
		destination: row.destination,
		operatingCarrier: row.operating_carrier,
		marketingCarrier: row.marketing_carrier,
		cabin: row.cabin,
		fareClass: row.fare_class,
		priceCents: row.price_cents,
		currency: row.currency,
		pqp: row.pqp,
		pqf: row.pqf === 1,
		flownMiles: row.flown_miles
	};
}

/**
 * The values of a flight's input in the column order of `writeColumns`, ready to bind.
 *
 * D1 throws when it is asked to bind `undefined`, so `flownMiles` is turned into null here, in case
 * a caller leaves it out.
 */
function toParams(input: FlightInput): (string | number | null)[] {
	return [
		input.departureDate,
		input.origin,
		input.destination,
		input.operatingCarrier,
		input.marketingCarrier,
		input.cabin,
		input.fareClass,
		input.priceCents,
		input.currency,
		input.pqp,
		input.pqf ? 1 : 0,
		input.flownMiles ?? null
	];
}

const writeColumns = [
	'departure_date',
	'origin',
	'destination',
	'operating_carrier',
	'marketing_carrier',
	'cabin',
	'fare_class',
	'price_cents',
	'currency',
	'pqp',
	'pqf',
	'flown_miles'
];

/**
 * Lists every flight, newest departure date first and, within a date, newest id first.
 *
 * Throws when the database fails, so a caller sees the failure instead of an empty list.
 */
export async function listFlights(db: D1Database): Promise<Flight[]> {
	const { results } = await db
		.prepare(`SELECT ${columns} FROM flights ORDER BY departure_date DESC, id DESC`)
		.bind()
		.all<FlightRow>();
	return results.map(toFlight);
}

/**
 * Reads one flight.
 *
 * Returns null when no flight has that id, and throws when the database fails.
 */
export async function getFlight(db: D1Database, id: number): Promise<Flight | null> {
	const row = await db
		.prepare(`SELECT ${columns} FROM flights WHERE id = ?`)
		.bind(id)
		.first<FlightRow>();
	return row ? toFlight(row) : null;
}

/**
 * Stores a new flight and returns its id.
 *
 * Throws when the database refuses the row, for example when a CHECK constraint fails. A caller
 * MUST validate the input first and SHOULD treat a throw as an unexpected failure, so the
 * constraints stay a last line of defence and not the form's error messages.
 */
export async function createFlight(db: D1Database, input: FlightInput): Promise<number> {
	const placeholders = writeColumns.map(() => '?').join(', ');
	const result = await db
		.prepare(`INSERT INTO flights (${writeColumns.join(', ')}) VALUES (${placeholders})`)
		.bind(...toParams(input))
		.run();
	return result.meta.last_row_id;
}

/**
 * Replaces every input field of a flight and sets `updated_at` to the current time.
 *
 * Returns false when no flight has that id. Throws when the database refuses the row or fails,
 * on the same terms as {@link createFlight}.
 */
export async function updateFlight(
	db: D1Database,
	id: number,
	input: FlightInput
): Promise<boolean> {
	const assignments = writeColumns.map((column) => `${column} = ?`).join(', ');
	const result = await db
		.prepare(`UPDATE flights SET ${assignments}, updated_at = datetime('now') WHERE id = ?`)
		.bind(...toParams(input), id)
		.run();
	return result.meta.changes > 0;
}

/**
 * Deletes a flight.
 *
 * Returns false when no flight has that id, and throws when the database fails.
 */
export async function deleteFlight(db: D1Database, id: number): Promise<boolean> {
	const result = await db.prepare('DELETE FROM flights WHERE id = ?').bind(id).run();
	return result.meta.changes > 0;
}
