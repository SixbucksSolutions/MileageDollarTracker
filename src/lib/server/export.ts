// The export of every flight, every ticket and every PQP activity row, as JSON and as CSV (card #77;
// the tickets, card #182).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - The JSON is `{ "apiVersion", "schemaVersion", "exportedAt", "flights", "activity", "tickets" }`.
//   `flights` is every flight in the order and with the fields of `GET .../flights`, and `activity`
//   every row exactly as `GET .../pqp-activity` sends it, each in that endpoint's order, because
//   both go through the same statement and the same JSON functions. A test checks that equality.
//   Each flight also has `ticketId`, the id of its ticket or null, and its `flownMiles` is the
//   distance worked out from its airports by `flownMilesOf`, never the typed value that is stored.
// - `tickets` is every saved ticket, `{ "id", "airfareCents" }`, oldest first. A ticket's airfare is
//   the whole ticket's, in US cents, and is not split across its flights here: a flight's share is
//   worked out by `src/lib/ticket-split.ts` on every read. A ticket with no flight is listed, and a
//   flight's `ticketId` that names no saved ticket is null, as every read of a flight gives it.
// - `tickets` is the last key, and no export resource was added: the JSON and the flights' CSV carry
//   the tickets, so that Access's rule and the Worker's three export resources stay as they are.
// - `flights` and `activity` MUST stay accepted as they are by the bulk import, which ignores the
//   read-only `id`, `airline`, `currency` and `ticketId`. The whole file is not an import body,
//   because the import refuses other top-level keys, and the import does not read `tickets`.
// - Three limits of the import stop some exports from going back in as they are, and a test pins
//   the first two. A flight saved before migration 0003 has no flight number, which the import
//   refuses, as a `POST` does. Two flights with the same departure date, flight number, origin and
//   destination, which a `POST` saves, are refused by the import as repeats of each other, so the
//   whole import is a 409 that saves nothing; repeated activity rows are saved, each copy. An
//   import holds at most `MAX_IMPORT_ITEMS` items in all and `MAX_IMPORT_BODY_BYTES` of body, so a
//   larger export has to be split to go back in.
// - The JSON MUST come from one D1 batch of its four reads, which D1 runs as one transaction, so
//   that a write landing between them cannot give a file whose flights, activity and schema version
//   are of different moments.
// - `exportedAt` is the time of the export in UTC, ISO 8601 with milliseconds, and the date in each
//   file name is that time's date in UTC.
// - An export holds personal data, so it MUST NOT be prerendered, logged or cached: every answer
//   says `no-store`, as every API answer does.
import { API_VERSION } from '#lib/api.ts';
import {
	CSV_CONTENT_TYPE,
	FLIGHT_CSV_FIELDS,
	PQP_ACTIVITY_CSV_FIELDS,
	toCsv
} from '#lib/export-csv.ts';
import { attachment } from './api-response.ts';
import { flownMilesOf } from '#lib/flown-miles.ts';
import { flightJson } from './flight-api.ts';
import { flightsOf, prepareListFlights, type Flight } from './flights.ts';
import { pqpActivityOf, listPqpActivity, prepareListPqpActivity } from './pqp-activity.ts';
import { pqpActivityJson } from './pqp-activity-api.ts';

/** What every export file name starts with. */
const FILE_PREFIX = 'mileage-dollar-tracker';

/** A flight as the export gives it: the API's flight, its flown miles worked out, and its ticket. */
export function exportFlightJson(flight: Flight) {
	return {
		...flightJson(flight),
		// The worked-out distance replaces the typed value, whatever `flightJson` gives.
		flownMiles: flownMilesOf(flight),
		ticketId: flight.ticketId
	};
}

/** A ticket as the export gives it: its id and its whole airfare in US cents. */
export interface TicketJson {
	id: string;
	airfareCents: number;
}

/** Prepares the read of every saved ticket, oldest first, for a batch. */
function prepareListTickets(db: D1Database): D1PreparedStatement {
	return db
		.prepare('SELECT uuid, airfare_cents FROM tickets ORDER BY created_at ASC, rowid ASC')
		.bind();
}

/** The tickets of the result of {@link prepareListTickets}'s statement, in its order. */
function ticketsOf(result: D1Result<unknown>): TicketJson[] {
	return (result.results as { uuid: string; airfare_cents: number }[]).map((row) => ({
		id: row.uuid,
		airfareCents: row.airfare_cents
	}));
}

/** The JSON export. */
export interface ExportJson {
	apiVersion: string;
	schemaVersion: number;
	exportedAt: string;
	flights: ReturnType<typeof exportFlightJson>[];
	activity: ReturnType<typeof pqpActivityJson>[];
	tickets: TicketJson[];
}

/**
 * Reads the whole export in one D1 batch: the newest schema version, every flight, every PQP
 * activity row and every ticket. Throws when the database fails or records no schema version, so that a caller
 * answers 500 instead of sending a file without one.
 */
export async function readExport(db: D1Database, now: Date): Promise<ExportJson> {
	// The query of `readSchemaVersion` in `schema-version.ts`, run here inside the batch.
	const schema = db
		.prepare('SELECT version FROM schema_version ORDER BY version DESC LIMIT 1')
		.bind();
	const [schemaResult, flightsResult, activityResult, ticketsResult] = await db.batch<unknown>([
		schema,
		prepareListFlights(db),
		prepareListPqpActivity(db),
		prepareListTickets(db)
	]);
	const [row] = schemaResult.results as { version: number }[];
	if (row === undefined) throw new Error('The schema_version table has no rows.');
	return {
		apiVersion: API_VERSION,
		schemaVersion: row.version,
		exportedAt: now.toISOString(),
		flights: flightsOf(flightsResult).map(exportFlightJson),
		activity: pqpActivityOf(activityResult).map(pqpActivityJson),
		tickets: ticketsOf(ticketsResult)
	};
}

/** The name of an export file, such as `mileage-dollar-tracker-flights-2099-01-01.csv`. */
export function exportFileName(part: 'flights' | 'pqp-activity' | null, ext: string, now: Date) {
	const date = now.toISOString().slice(0, 10);
	return [FILE_PREFIX, ...(part === null ? [] : [part]), date].join('-') + `.${ext}`;
}

/** The answer of `GET .../export`: the JSON export as a file to save. */
export async function exportJsonResponse(db: D1Database, now: Date): Promise<Response> {
	const body = await readExport(db, now);
	return attachment(JSON.stringify(body), 'application/json', exportFileName(null, 'json', now));
}

/**
 * The answer of `GET .../export/flights.csv`: every flight as CSV, in the list's order, with the
 * flight's ticket in the last two columns, `ticket_id` and `ticket_airfare_cents`. The airfare is
 * the whole ticket's, so it repeats on every row of that ticket, and both are empty for a flight on
 * no ticket. The flights and the tickets come from one D1 batch, as the JSON's do.
 */
export async function flightsCsvResponse(db: D1Database, now: Date): Promise<Response> {
	const [flightsResult, ticketsResult] = await db.batch<unknown>([
		prepareListFlights(db),
		prepareListTickets(db)
	]);
	const airfares = new Map(
		ticketsOf(ticketsResult).map((ticket) => [ticket.id, ticket.airfareCents])
	);
	const flights = flightsOf(flightsResult).map((flight) => ({
		...exportFlightJson(flight),
		ticket_id: flight.ticketId,
		ticket_airfare_cents: flight.ticketId === null ? null : (airfares.get(flight.ticketId) ?? null)
	}));
	return attachment(
		toCsv(FLIGHT_CSV_FIELDS, flights),
		CSV_CONTENT_TYPE,
		exportFileName('flights', 'csv', now)
	);
}

/**
 * The answer of `GET .../export/pqp-activity.csv`: every PQP activity row as CSV, in the list's
 * order.
 */
export async function pqpActivityCsvResponse(db: D1Database, now: Date): Promise<Response> {
	const activity = (await listPqpActivity(db)).map(pqpActivityJson);
	return attachment(
		toCsv(PQP_ACTIVITY_CSV_FIELDS, activity),
		CSV_CONTENT_TYPE,
		exportFileName('pqp-activity', 'csv', now)
	);
}
