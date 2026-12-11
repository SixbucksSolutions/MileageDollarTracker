// The export of every flight and every PQP activity row, as JSON and as CSV (card #77).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - The JSON is `{ "apiVersion", "schemaVersion", "exportedAt", "flights", "activity" }`.
//   `flights` is every flight exactly as `GET .../flights` sends it, and `activity` every row
//   exactly as `GET .../pqp-activity` sends it, each in that endpoint's order, because both go
//   through the same statement and the same JSON functions. A test checks that equality.
// - `flights` and `activity` MUST stay accepted as they are by the bulk import, which ignores the
//   read-only `id`, `airline` and `currency`. The whole file is not an import body, because the
//   import refuses other top-level keys.
// - Three limits of the import stop some exports from going back in as they are, and a test pins
//   the first two. A flight saved before migration 0003 has no flight number, which the import
//   refuses, as a `POST` does. Two flights with the same departure date, flight number, origin and
//   destination, which a `POST` saves, are refused by the import as repeats of each other, so the
//   whole import is a 409 that saves nothing; repeated activity rows are saved, each copy. An
//   import holds at most `MAX_IMPORT_ITEMS` items in all and `MAX_IMPORT_BODY_BYTES` of body, so a
//   larger export has to be split to go back in.
// - The JSON MUST come from one D1 batch of its three reads, which D1 runs as one transaction, so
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
import { flightJson } from './flight-api.ts';
import { flightsOf, listFlights, prepareListFlights } from './flights.ts';
import { pqpActivityOf, listPqpActivity, prepareListPqpActivity } from './pqp-activity.ts';
import { pqpActivityJson } from './pqp-activity-api.ts';

/** What every export file name starts with. */
const FILE_PREFIX = 'mileage-dollar-tracker';

/** The JSON export. */
export interface ExportJson {
	apiVersion: string;
	schemaVersion: number;
	exportedAt: string;
	flights: ReturnType<typeof flightJson>[];
	activity: ReturnType<typeof pqpActivityJson>[];
}

/**
 * Reads the whole export in one D1 batch: the newest schema version, every flight and every PQP
 * activity row. Throws when the database fails or records no schema version, so that a caller
 * answers 500 instead of sending a file without one.
 */
export async function readExport(db: D1Database, now: Date): Promise<ExportJson> {
	// The query of `readSchemaVersion` in `schema-version.ts`, run here inside the batch.
	const schema = db
		.prepare('SELECT version FROM schema_version ORDER BY version DESC LIMIT 1')
		.bind();
	const [schemaResult, flightsResult, activityResult] = await db.batch<unknown>([
		schema,
		prepareListFlights(db),
		prepareListPqpActivity(db)
	]);
	const [row] = schemaResult.results as { version: number }[];
	if (row === undefined) throw new Error('The schema_version table has no rows.');
	return {
		apiVersion: API_VERSION,
		schemaVersion: row.version,
		exportedAt: now.toISOString(),
		flights: flightsOf(flightsResult).map(flightJson),
		activity: pqpActivityOf(activityResult).map(pqpActivityJson)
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

/** The answer of `GET .../export/flights.csv`: every flight as CSV, in the list's order. */
export async function flightsCsvResponse(db: D1Database, now: Date): Promise<Response> {
	const flights = (await listFlights(db)).map(flightJson);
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
