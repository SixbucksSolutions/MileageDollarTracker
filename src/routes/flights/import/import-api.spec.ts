// The import page's logic against the API's own bulk import, over a test database: a file is
// parsed, previewed against the flights and the PQP activity the page's load reads from the API's
// lists, and saved with one `POST`. It shows that a row the preview calls new is one the API
// accepts, and that a second import of the same file saves nothing, and that a flight whose PQP or
// PQF changed is corrected.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { setWorkerEnv } from '#lib/server/test-support/platform.ts';
import { API_VERSION, flightsPath, importsPath, pqpActivityPath } from '#lib/api.ts';
import { parseActivityCsv } from '#lib/activity-csv.ts';
import type { FlightFetch } from '#lib/flight-client.ts';
import { importActivityJson } from '#lib/flight-import.ts';
import { IMPORT_CLIENT_MESSAGES, saveImport } from '#lib/import-client.ts';
import {
	buildImportPreview,
	type ImportPreview,
	type SavedActivityKey,
	type SavedFlightKey
} from '#lib/import-preview.ts';
import { createFlight, listFlights, updateFlight } from '#lib/server/flights.ts';
import { createPqpActivity, listPqpActivity } from '#lib/server/pqp-activity.ts';
import { apiEvent } from '#lib/server/test-support/api-request.ts';
import { startTestDb, type TestDb } from '#lib/server/test-support/miniflare-d1.ts';

// The routes are imported after the platform module, which puts the adapter's platform in place.
// They are found by `API_VERSION`, so that this file does not spell out the date.
const routes = import.meta.glob<Record<string, unknown>>([
	'../../api/*/flights/imports/+server.ts',
	'../../api/*/flights/+server.ts',
	'../../api/*/pqp-activity/+server.ts'
]);
const imports = await routes[`../../api/${API_VERSION}/flights/imports/+server.ts`]();
const flightList = await routes[`../../api/${API_VERSION}/flights/+server.ts`]();
const activityList = await routes[`../../api/${API_VERSION}/pqp-activity/+server.ts`]();
const { load } = await import('./+page.ts');

// A fictional file in the real format: line 2 is a new flight, line 3 repeats it, line 4 is a
// partner flight, line 5 is a United Express flight, line 6 is non-flight PQP, line 7 is an airport
// that is not in the table and line 8 is a second copy of line 6, which is saved as well (card #64).
const FILE = [
	'"Transaction Date","Activity Type","Description","PQF","PQP","PQM","PQS","PQD","Miles"',
	'"2099-01-01","Airline","UA 9999 SFO - ORD","1.0","500.0","0.0","0.0","0.0","0.0"',
	'"2099-01-01","Airline","UA 9999 SFO - ORD","1.0","500.0","0.0","0.0","0.0","0.0"',
	'"2099-01-02","Airline","ZZ 9998 NRT - CDG","1.0","250.0","0.0","0.0","0.0","0.0"',
	'"2099-01-03","Airline","OO 9997 ORD - DEN","1.0","300.0","0.0","0.0","0.0","0.0"',
	'"2099-01-04","Non-Air","A fictional seat purchase","0.0","60.5","0.0","0.0","0.0","0.0"',
	'"2099-01-05","Airline","UA 9996 ZZZ - ORD","1.0","500.0","0.0","0.0","0.0","0.0"',
	'"2099-01-04","Non-Air","A fictional seat purchase","0.0","60.5","0.0","0.0","0.0","0.0"',
	''
].join('\r\n');

/** The fictional file a person can choose on the deployed app to check the import. */
const FIXTURE = readFileSync(new URL('./fictional-activity.csv', import.meta.url), 'utf8');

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

/** A `fetch` that answers the two lists the page's load reads from the API's handlers. */
const listFetch: FlightFetch = (input, init = {}) => {
	const method = init.method ?? 'GET';
	expect(method).toBe('GET');
	const route =
		input === flightsPath() ? flightList : input === pqpActivityPath() ? activityList : null;
	if (route === null) throw new Error(`The load read ${input}, which is not a list it reads.`);
	const headers = Object.fromEntries(new Headers(init.headers));
	const handler = route[method] as (e: unknown) => Response;
	return Promise.resolve(handler(apiEvent(input, { method, headers })));
};

/** The preview the page shows, against the flights and the activity the page's load gives. */
async function preview(text: string): Promise<ImportPreview> {
	const parsed = parseActivityCsv(text);
	if (!parsed.ok) throw new Error(parsed.message);
	const data = (await load({ fetch: listFetch } as unknown as Parameters<typeof load>[0])) as {
		saved: SavedFlightKey[];
		savedActivity: SavedActivityKey[];
	};
	return buildImportPreview(parsed.rows, data.saved, data.savedActivity);
}

/** What Save sends for a preview. */
function newItems(shown: ImportPreview) {
	return { flights: shown.newFlights, updates: shown.changedFlights, activity: shown.newActivity };
}

describe('the import page’s logic against the API', () => {
	it('saves the new flights and activity, and a second import of the file saves nothing', async () => {
		const first = await preview(FILE);
		expect(first.newFlights.map((entry) => entry.line)).toEqual([2, 5]);
		expect(first.duplicates).toMatchObject([{ line: 3, duplicateOfLine: 2 }]);
		expect(first.newActivity.map((entry) => entry.line)).toEqual([4, 6, 8]);
		expect(first.duplicateActivity).toEqual([]);
		expect(first.bad.map((entry) => entry.line)).toEqual([7]);

		expect(await saveImport(apiFetch, newItems(first))).toEqual({ status: 'ok' });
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
		const activity = await listPqpActivity(db);
		expect(
			activity.map(({ activityDate, description, pqpTenths, pqf, annualRecurring }) => ({
				activityDate,
				description,
				pqpTenths,
				pqf,
				annualRecurring
			}))
		).toEqual([
			{
				activityDate: '2099-01-04',
				description: 'A fictional seat purchase',
				pqpTenths: 605,
				pqf: false,
				annualRecurring: false
			},
			{
				activityDate: '2099-01-04',
				description: 'A fictional seat purchase',
				pqpTenths: 605,
				pqf: false,
				annualRecurring: false
			},
			{
				activityDate: '2099-01-02',
				description: 'ZZ 9998 NRT - CDG',
				pqpTenths: 2500,
				pqf: true,
				annualRecurring: false
			}
		]);

		const second = await preview(FILE);
		expect(second.newFlights).toEqual([]);
		expect(second.newActivity).toEqual([]);
		expect(second.duplicates.map((entry) => entry.line)).toEqual([2, 3, 5]);
		expect(second.duplicates.every((entry) => entry.savedId !== null)).toBe(true);
		expect(second.duplicateActivity.map((entry) => entry.line)).toEqual([4, 6, 8]);
		expect(second.duplicateActivity.every((entry) => entry.savedId !== null)).toBe(true);
		expect(await listFlights(db)).toHaveLength(2);
		expect(await listPqpActivity(db)).toHaveLength(3);
	});

	it('saves the activity of a file whose flights were imported before activity was', async () => {
		// The flights of the file are saved, as an import before this story saved them.
		const before = await preview(FILE);
		for (const entry of before.newFlights) await createFlight(db, { ...entry.flight });

		const shown = await preview(FILE);
		expect(shown.newFlights).toEqual([]);
		expect(shown.newActivity.map((entry) => entry.line)).toEqual([4, 6, 8]);
		expect(await saveImport(apiFetch, newItems(shown))).toEqual({ status: 'ok' });
		expect(await listPqpActivity(db)).toHaveLength(3);

		const third = await preview(FILE);
		expect(third.newFlights).toEqual([]);
		expect(third.newActivity).toEqual([]);
	});

	it('saves the fictional fixture’s flight, partner flight and non-flight row, then nothing', async () => {
		const first = await preview(FIXTURE);
		expect(first.newFlights.map((entry) => entry.line)).toEqual([2]);
		expect(first.newActivity).toMatchObject([
			{ line: 3, partnerCarrier: 'ZZ' },
			{ line: 4, partnerCarrier: null }
		]);
		expect(first.bad).toEqual([]);
		expect(await saveImport(apiFetch, newItems(first))).toEqual({ status: 'ok' });
		expect(await listFlights(db)).toHaveLength(1);
		expect(await listPqpActivity(db)).toHaveLength(2);

		const second = await preview(FIXTURE);
		expect(second.newFlights.length + second.newActivity.length).toBe(0);
		expect(second.duplicates.length + second.duplicateActivity.length).toBe(3);
	});

	it('shows the 409 by line and saves nothing when a flight was saved in the meantime', async () => {
		const shown = await preview(FILE);
		// Another tab saves the Express flight after the preview was built.
		await createFlight(db, { ...shown.newFlights[1].flight });

		const result = await saveImport(apiFetch, newItems(shown));
		expect(result).toEqual({
			status: 'failed',
			message: IMPORT_CLIENT_MESSAGES.duplicates('Line 5 is already saved.')
		});
		expect(await listFlights(db)).toHaveLength(1);
		expect(await listPqpActivity(db)).toEqual([]);
	});

	it('saves the second copy of a row when one copy is saved, and then nothing', async () => {
		// One copy of the repeated row is saved, as a row added by hand with the file's description.
		const before = await preview(FILE);
		await createPqpActivity(db, before.newActivity[1].activity);

		const shown = await preview(FILE);
		expect(shown.duplicateActivity.map((entry) => entry.line)).toEqual([6]);
		expect(shown.newActivity.map((entry) => entry.line)).toEqual([4, 8]);
		expect(await saveImport(apiFetch, newItems(shown))).toEqual({ status: 'ok' });
		expect(await listPqpActivity(db)).toHaveLength(3);

		const again = await preview(FILE);
		expect(again.newFlights.length + again.newActivity.length).toBe(0);
	});

	it('names the same saved rows in the preview as in the server’s 409, m = 2', async () => {
		// A preview built before any copy was saved sends both copies of lines 6 and 8.
		const stale = await preview(FILE);
		const copies = stale.newActivity.filter((entry) => entry.line === 6 || entry.line === 8);
		expect(copies.map((entry) => entry.savedCopies)).toEqual([0, 0]);
		// Two copies of the row are then saved, one at a time.
		await createPqpActivity(db, copies[0].activity);
		await createPqpActivity(db, copies[1].activity);

		const fresh = await preview(FILE);
		expect(fresh.duplicateActivity.map((entry) => entry.line)).toEqual([6, 8]);

		const response = await apiFetch(importsPath(), {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({
				flights: [],
				activity: copies.map((entry) => ({
					...importActivityJson(entry.activity),
					savedCopies: entry.savedCopies
				}))
			})
		});
		expect(response.status).toBe(409);
		const problem = await response.json<{
			activityDuplicates: { index: number; savedId: string }[];
		}>();
		expect(problem.activityDuplicates.map((entry) => entry.savedId)).toEqual(
			fresh.duplicateActivity.map((entry) => entry.savedId)
		);
		expect(new Set(fresh.duplicateActivity.map((entry) => entry.savedId)).size).toBe(2);
	});

	it('refuses the second of two previews of one file, so its copies are saved once', async () => {
		// Two tabs preview the file before either saves.
		const one = await preview(FILE);
		const two = await preview(FILE);
		expect(await saveImport(apiFetch, newItems(one))).toEqual({ status: 'ok' });
		expect(await saveImport(apiFetch, newItems(two))).toEqual({
			status: 'failed',
			message: IMPORT_CLIENT_MESSAGES.duplicates(
				'Line 2 is already saved. Line 5 is already saved. Line 4 is already saved. Line 6 is already saved. Line 8 is already saved.'
			)
		});
		expect(await listFlights(db)).toHaveLength(2);
		expect(await listPqpActivity(db)).toHaveLength(3);
	});

	it('shows the 409 by line and saves nothing when activity was saved in the meantime', async () => {
		const shown = await preview(FILE);
		// Another tab saves the partner flight's row after the preview was built.
		await createPqpActivity(db, shown.newActivity[0].activity);

		const result = await saveImport(apiFetch, newItems(shown));
		expect(result).toEqual({
			status: 'failed',
			message: IMPORT_CLIENT_MESSAGES.duplicates('Line 4 is already saved.')
		});
		expect(await listFlights(db)).toEqual([]);
		expect(await listPqpActivity(db)).toHaveLength(1);
	});
});

describe('corrections of saved flights against the API (card #66)', () => {
	it('shows the fixture’s edited flight as changed, Save restores its PQP, and then nothing', async () => {
		// The card's check on the deployed app: import the fixture, edit its flight's PQP, import it
		// again, Save, and import it a third time.
		expect(await saveImport(apiFetch, newItems(await preview(FIXTURE)))).toEqual({ status: 'ok' });
		const [saved] = await listFlights(db);
		expect(await updateFlight(db, saved.id, { ...saved, pqp: 1 })).toBe('done');

		const second = await preview(FIXTURE);
		expect(second.newFlights).toEqual([]);
		expect(second.newActivity).toEqual([]);
		expect(second.changedFlights).toMatchObject([
			{ line: 2, savedId: saved.id, savedPqp: 1, savedPqf: true, flight: { pqp: 500 } }
		]);
		expect(await saveImport(apiFetch, newItems(second))).toEqual({ status: 'ok' });
		expect(await listFlights(db)).toEqual([saved]);

		const third = await preview(FIXTURE);
		expect(third.newFlights.length + third.changedFlights.length + third.newActivity.length).toBe(
			0
		);
		expect(third.duplicates.length + third.duplicateActivity.length).toBe(3);
	});

	it('restores a changed PQF, keeping every other field', async () => {
		const first = await preview(FILE);
		expect(await saveImport(apiFetch, newItems(first))).toEqual({ status: 'ok' });
		const before = (await listFlights(db)).find((flight) => flight.flightNumber === 9999);
		if (before === undefined) throw new Error('The flight was not saved.');
		const edited = { ...before, pqf: false, cabin: 'business' as const, priceCents: 1 };
		await updateFlight(db, before.id, edited);

		const shown = await preview(FILE);
		expect(shown.changedFlights.map((entry) => entry.line)).toEqual([2]);
		// Line 3 repeats line 2, so it stays a duplicate of that row.
		expect(shown.duplicates).toMatchObject([
			{ line: 3, savedId: null, duplicateOfLine: 2 },
			{ line: 5, duplicateOfLine: null }
		]);
		expect(await saveImport(apiFetch, newItems(shown))).toEqual({ status: 'ok' });
		const after = (await listFlights(db)).find((flight) => flight.id === before.id);
		expect(after).toEqual({ ...edited, pqf: true, price: { cents: 1, source: 'typed' } });
	});

	it('shows the 409 by line and saves nothing when the flight was edited after the preview', async () => {
		expect(await saveImport(apiFetch, newItems(await preview(FIXTURE)))).toEqual({ status: 'ok' });
		const [saved] = await listFlights(db);
		await updateFlight(db, saved.id, { ...saved, pqp: 1 });
		// The preview offers the correction, and then another tab edits the flight again.
		const shown = await preview(FIXTURE);
		await updateFlight(db, saved.id, { ...saved, pqp: 2 });
		// A new row in the file, which is not saved either.
		const withActivity = {
			...newItems(shown),
			activity: [{ ...(await preview(FILE)).newActivity[1] }]
		};

		expect(await saveImport(apiFetch, withActivity)).toEqual({
			status: 'failed',
			message: IMPORT_CLIENT_MESSAGES.changed(
				'Line 2: the PQP or PQF of the saved flight it corrects changed, or the flight was deleted, after the preview was made.'
			)
		});
		// The file has no price, so the flight's price is an estimate from its PQP.
		expect(await listFlights(db)).toEqual([
			{ ...saved, pqp: 2, price: { cents: 200, source: 'estimate' } }
		]);
		expect(await listPqpActivity(db)).toHaveLength(2);
	});
});
