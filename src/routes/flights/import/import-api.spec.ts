// The import page's logic against the API's own bulk import, over a test database: a file is
// parsed, previewed against the flights the page's load gives, and saved with one `POST`. It shows
// that a flight the preview calls new is one the API accepts, and that a second import of the same
// file saves nothing.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { setWorkerEnv } from '#lib/server/test-support/platform.ts';
import { API_VERSION, importsPath } from '#lib/api.ts';
import { parseActivityCsv } from '#lib/activity-csv.ts';
import type { FlightFetch } from '#lib/flight-client.ts';
import { IMPORT_CLIENT_MESSAGES, saveImport } from '#lib/import-client.ts';
import { buildImportPreview, type ImportPreview } from '#lib/import-preview.ts';
import { createFlight, listFlights } from '#lib/server/flights.ts';
import { apiEvent } from '#lib/server/test-support/api-request.ts';
import { startTestDb, type TestDb } from '#lib/server/test-support/miniflare-d1.ts';

// The route is imported after the platform module, which puts the adapter's platform in place. It
// is found by `API_VERSION`, so that this file does not spell out the date.
const routes = import.meta.glob<Record<string, unknown>>('../../api/*/flights/imports/+server.ts');
const imports = await routes[`../../api/${API_VERSION}/flights/imports/+server.ts`]();

// A fictional file in the real format: line 2 is a new flight, line 3 repeats it, line 4 is
// another airline, line 5 is a United Express flight, line 6 is non-flight PQP and line 7 is an
// airport that is not in the table.
const FILE = [
	'"Transaction Date","Activity Type","Description","PQF","PQP","PQM","PQS","PQD","Miles"',
	'"2099-01-01","Airline","UA 9999 SFO - ORD","1.0","500.0","0.0","0.0","0.0","0.0"',
	'"2099-01-01","Airline","UA 9999 SFO - ORD","1.0","500.0","0.0","0.0","0.0","0.0"',
	'"2099-01-02","Airline","ZZ 9998 ORD - SFO","1.0","500.0","0.0","0.0","0.0","0.0"',
	'"2099-01-03","Airline","OO 9997 ORD - DEN","1.0","300.0","0.0","0.0","0.0","0.0"',
	'"2099-01-04","Non-Air","A fictional seat purchase","0.0","60.0","0.0","0.0","0.0","0.0"',
	'"2099-01-05","Airline","UA 9996 ZZZ - ORD","1.0","500.0","0.0","0.0","0.0","0.0"',
	''
].join('\r\n');

let testDb: TestDb | undefined;
let db: D1Database;

beforeAll(async () => {
	testDb = await startTestDb();
	db = testDb.db;
	setWorkerEnv({ DB: db });
});

beforeEach(async () => {
	await testDb?.reset();
});

afterAll(async () => {
	setWorkerEnv({});
	await testDb?.dispose();
});

/** A `fetch` that answers the bulk import from the API's handler, as the Worker would. */
const apiFetch: FlightFetch = (input, init = {}) => {
	expect(input).toBe(importsPath());
	const method = init.method ?? 'GET';
	const headers = Object.fromEntries(new Headers(init.headers));
	const handler = imports[method] as (e: unknown) => Response;
	return Promise.resolve(
		handler(apiEvent(input, { method, headers, body: init.body ?? undefined }))
	);
};

/** The preview the page shows, against the flights the page's load would give. */
async function preview(text: string): Promise<ImportPreview> {
	const parsed = parseActivityCsv(text);
	if (!parsed.ok) throw new Error(parsed.message);
	return buildImportPreview(parsed.rows, await listFlights(db));
}

describe('the import page’s logic against the API', () => {
	it('saves only the new flights, and a second import of the file saves nothing', async () => {
		const first = await preview(FILE);
		expect(first.newFlights.map((entry) => entry.line)).toEqual([2, 5]);
		expect(first.duplicates).toMatchObject([{ line: 3, duplicateOfLine: 2 }]);
		expect(first.bad.map((entry) => entry.line)).toEqual([4, 7]);
		expect(first.pqpActivity.map((entry) => entry.line)).toEqual([6]);

		expect(await saveImport(apiFetch, first.newFlights)).toEqual({ status: 'ok' });
		const saved = await listFlights(db);
		expect(saved).toHaveLength(2);
		expect(saved).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					departureDate: '2099-01-01',
					flightNumber: 9999,
					origin: 'SFO',
					destination: 'ORD',
					airline: 'UA',
					cabin: null,
					fareClass: null,
					priceCents: null,
					flownMiles: null,
					pqp: 500,
					pqf: true
				}),
				expect.objectContaining({ departureDate: '2099-01-03', flightNumber: 9997, airline: 'UA' })
			])
		);

		const second = await preview(FILE);
		expect(second.newFlights).toEqual([]);
		expect(second.duplicates.map((entry) => entry.line)).toEqual([2, 3, 5]);
		expect(second.duplicates.every((entry) => entry.savedId !== null)).toBe(true);
		expect(await listFlights(db)).toHaveLength(2);
	});

	it('shows the 409 by line and saves nothing when a flight was saved in the meantime', async () => {
		const shown = await preview(FILE);
		// Another tab saves the Express flight after the preview was built.
		await createFlight(db, { ...shown.newFlights[1].flight });

		const result = await saveImport(apiFetch, shown.newFlights);
		expect(result).toEqual({
			status: 'failed',
			message: IMPORT_CLIENT_MESSAGES.duplicates('Line 5 is already saved.')
		});
		expect(await listFlights(db)).toHaveLength(1);
	});
});
