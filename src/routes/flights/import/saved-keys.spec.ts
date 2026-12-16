// The import page's saved keys, built both ways over one test database: from the server's lists as
// the page's server load built them before card #102, and from the API's JSON as the page's
// universal load builds them now. The card requires them equal, and the previews of one file against
// them equal, so that the preview names the same saved rows as before: which saved flight a changed
// flight corrects, and which saved row each duplicate copy names.
//
// Every value is fictional: made-up flights and activity on dates far in the future.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { setWorkerEnv } from '#lib/server/test-support/platform.ts';
import { API_VERSION, flightsPath, pqpActivityPath } from '#lib/api.ts';
import type { ApiFetch } from '#lib/api-client.ts';
import { parseActivityCsv } from '#lib/activity-csv.ts';
import {
	buildImportPreview,
	type SavedActivityKey,
	type SavedFlightKey
} from '#lib/import-preview.ts';
import { createFlight, listFlights, type FlightInput } from '#lib/server/flights.ts';
import {
	createPqpActivity,
	listPqpActivityOldestFirst,
	type PqpActivityInput
} from '#lib/server/pqp-activity.ts';
import { apiEvent } from '#lib/server/test-support/api-request.ts';
import { startTestDb, type TestDb } from '#lib/server/test-support/miniflare-d1.ts';

// The routes are imported after the platform module, which puts the adapter's platform in place.
// They are found by `API_VERSION`, so that this file does not spell out the date.
const routes = import.meta.glob<Record<string, unknown>>([
	'../../api/*/flights/+server.ts',
	'../../api/*/pqp-activity/+server.ts'
]);
const flightList = await routes[`../../api/${API_VERSION}/flights/+server.ts`]();
const activityList = await routes[`../../api/${API_VERSION}/pqp-activity/+server.ts`]();
const { load } = await import('./+page.ts');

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

type Keys = { saved: SavedFlightKey[]; savedActivity: SavedActivityKey[] };

/** The saved keys as the page's server load gave them before card #102, from the server's lists. */
async function keysFromServer(): Promise<Keys> {
	const [flights, activity] = await Promise.all([listFlights(db), listPqpActivityOldestFirst(db)]);
	return {
		saved: flights.map((flight) => ({
			id: flight.id,
			departureDate: flight.departureDate,
			flightNumber: flight.flightNumber,
			origin: flight.origin,
			destination: flight.destination,
			pqp: flight.pqp,
			pqf: flight.pqf
		})),
		savedActivity: activity.map((row) => ({
			id: row.id,
			activityDate: row.activityDate,
			description: row.description,
			pqpTenths: row.pqpTenths
		}))
	};
}

/** A `fetch` that answers the two lists from the API's own handlers, as the Worker would. */
const apiFetch: ApiFetch = (input, init = {}) => {
	const route =
		input === flightsPath() ? flightList : input === pqpActivityPath() ? activityList : null;
	if (route === null) throw new Error(`The load read ${input}, which is not a list it reads.`);
	const method = init.method ?? 'GET';
	const headers = Object.fromEntries(new Headers(init.headers));
	const handler = route[method] as (e: unknown) => Promise<Response>;
	return handler(apiEvent(input, { method, headers }));
};

/** The saved keys as the page's universal load gives them now, from the API's JSON. */
async function keysFromApi(): Promise<Keys> {
	return (await load({ fetch: apiFetch } as unknown as Parameters<typeof load>[0])) as Keys;
}

const flight: FlightInput = {
	departureDate: '2099-01-01',
	origin: 'SFO',
	destination: 'ORD',
	flightNumber: 9999,
	cabin: null,
	fareClass: null,
	priceCents: null,
	pqp: 500,
	pqf: true,
	flownMiles: null
};

const purchase: PqpActivityInput = {
	activityDate: '2099-01-04',
	description: 'A fictional seat purchase',
	pqpTenths: 605,
	pqf: false,
	annualRecurring: false
};

/** Sets a row's `created_at`, which has a resolution of one second. */
async function createdAt(table: 'flights' | 'pqp_activity', id: string, value: string) {
	await db.prepare(`UPDATE ${table} SET created_at = ? WHERE uuid = ?`).bind(value, id).run();
}

/**
 * Gives every row of a table a new rowid, in the order of `ids`, as a restore or a migration that
 * rebuilds the table can, so that the rowids no longer follow the order the rows were saved in.
 */
async function renumber(table: 'flights' | 'pqp_activity', ids: readonly string[]) {
	for (const [index, id] of ids.entries()) {
		await db
			.prepare(`UPDATE ${table} SET rowid = ? WHERE uuid = ?`)
			.bind(100000 + index, id)
			.run();
	}
}

/** Changes a row's id, so that the order of the ids can be set against the order of saving. */
async function setId(table: 'flights' | 'pqp_activity', from: string, to: string) {
	await db.prepare(`UPDATE ${table} SET uuid = ? WHERE uuid = ?`).bind(to, from).run();
}

/** A fictional id whose order among the others is `n`. */
function idOf(n: number): string {
	return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

/** A small deterministic random number generator, so that a failure can be repeated. */
function random(seed: number): () => number {
	let state = seed >>> 0;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

function pick<T>(next: () => number, values: readonly T[]): T {
	return values[Math.floor(next() * values.length)];
}

function shuffled<T>(next: () => number, values: readonly T[]): T[] {
	const copy = [...values];
	for (let i = copy.length - 1; i > 0; i -= 1) {
		const j = Math.floor(next() * (i + 1));
		[copy[i], copy[j]] = [copy[j], copy[i]];
	}
	return copy;
}

/**
 * A fictional file that matches the saved rows below: line 2 matches key A with a PQP no saved
 * flight of the key has, so it is a changed flight; line 3 repeats it; line 4 matches key B with
 * the PQP of its second saved flight, so it is a duplicate; lines 5 to 8 are four copies of the
 * purchase, of which three are saved; line 9 is a partner flight, two copies of which are saved;
 * line 10 is a new flight.
 */
const FILE = [
	'"Transaction Date","Activity Type","Description","PQF","PQP","PQM","PQS","PQD","Miles"',
	'"2099-01-01","Airline","UA 9999 SFO - ORD","1.0","700.0","0.0","0.0","0.0","0.0"',
	'"2099-01-01","Airline","UA 9999 SFO - ORD","1.0","700.0","0.0","0.0","0.0","0.0"',
	'"2099-01-01","Airline","UA 9998 SFO - ORD","0.0","250.0","0.0","0.0","0.0","0.0"',
	'"2099-01-04","Non-Air","A fictional seat purchase","0.0","60.5","0.0","0.0","0.0","0.0"',
	'"2099-01-04","Non-Air","A fictional seat purchase","0.0","60.5","0.0","0.0","0.0","0.0"',
	'"2099-01-04","Non-Air","A fictional seat purchase","0.0","60.5","0.0","0.0","0.0","0.0"',
	'"2099-01-04","Non-Air","A fictional seat purchase","0.0","60.5","0.0","0.0","0.0","0.0"',
	'"2099-01-02","Airline","ZZ 9997 NRT - CDG","1.0","250.0","0.0","0.0","0.0","0.0"',
	'"2099-01-03","Airline","UA 9996 ORD - DEN","1.0","300.0","0.0","0.0","0.0","0.0"',
	''
].join('\r\n');

/**
 * Saves rows whose order turns on every tie the lists have: three flights of key A, two of them on
 * one day in one second, and two of key B on the same day in one second; three copies of the
 * purchase, two in one second, and two copies of the partner flight's row in one second; and ids
 * that sort against the order of saving. It also saves a row with negative PQP.
 */
async function saveTiedRows() {
	const a1 = await createFlight(db, { ...flight, pqp: 500 });
	const a2 = await createFlight(db, { ...flight, pqp: 400 });
	const a3 = await createFlight(db, { ...flight, pqp: 300, pqf: false });
	await createdAt('flights', a1, '2098-06-01 10:00:00');
	await createdAt('flights', a2, '2098-06-01 10:00:00');
	await createdAt('flights', a3, '2098-05-01 09:00:00');
	const b1 = await createFlight(db, { ...flight, flightNumber: 9998, pqp: 100, pqf: false });
	const b2 = await createFlight(db, { ...flight, flightNumber: 9998, pqp: 250, pqf: false });
	for (const id of [b1, b2]) await createdAt('flights', id, '2098-06-01 10:00:00');
	const nullNumber = await createFlight(db, { ...flight, flightNumber: null });
	await createdAt('flights', nullNumber, '2098-06-01 10:00:00');
	// The ids run against the order of saving, so an order by id would show up as a failure.
	for (const [index, id] of [a1, a2, a3, b1, b2, nullNumber].entries()) {
		await setId('flights', id, idOf(90 - index));
	}

	const p1 = await createPqpActivity(db, purchase);
	const p2 = await createPqpActivity(db, purchase);
	const p3 = await createPqpActivity(db, purchase);
	await createdAt('pqp_activity', p1, '2098-06-01 10:00:00');
	await createdAt('pqp_activity', p2, '2098-06-01 10:00:00');
	await createdAt('pqp_activity', p3, '2098-04-01 08:00:00');
	const partner = { ...purchase, activityDate: '2099-01-02', description: 'ZZ 9997 NRT - CDG' };
	const z1 = await createPqpActivity(db, {
		...partner,
		pqpTenths: 2500,
		pqf: true,
		annualRecurring: false
	});
	const z2 = await createPqpActivity(db, {
		...partner,
		pqpTenths: 2500,
		pqf: true,
		annualRecurring: false
	});
	for (const id of [z1, z2]) await createdAt('pqp_activity', id, '2098-06-01 10:00:00');
	// A row that differs from the purchase only in its PQP, so it is a key of its own.
	await createPqpActivity(db, { ...purchase, pqpTenths: 606 });
	// A row with negative PQP, such as a refund, so that one goes through the API's JSON too.
	await createPqpActivity(db, { ...purchase, description: 'A fictional refund', pqpTenths: -123 });
	for (const [index, id] of [p1, p2, p3, z1, z2].entries()) {
		await setId('pqp_activity', id, idOf(90 - index));
	}
}

/** The preview of the file against one set of saved keys. */
function previewOf(keys: Keys) {
	const parsed = parseActivityCsv(FILE);
	if (!parsed.ok) throw new Error(parsed.message);
	return buildImportPreview(parsed.rows, keys.saved, keys.savedActivity);
}

describe('the import page’s saved keys, from the server’s lists and from the API', () => {
	it('are equal for an empty database', async () => {
		expect(await keysFromApi()).toEqual({ saved: [], savedActivity: [] });
		expect(await keysFromApi()).toEqual(await keysFromServer());
	});

	it('are equal over repeated keys, repeated copies and same-day and same-second saves', async () => {
		await saveTiedRows();
		const fromServer = await keysFromServer();
		expect(fromServer.saved).toHaveLength(6);
		expect(fromServer.savedActivity).toHaveLength(7);
		expect(fromServer.savedActivity.map((row) => row.pqpTenths)).toContain(-123);
		expect(await keysFromApi()).toEqual(fromServer);
	});

	it('are equal after the rowids stop following the order of saving, as after a restore', async () => {
		await saveTiedRows();
		const flightIds = (await listFlights(db)).map((row) => row.id);
		const activityIds = (await listPqpActivityOldestFirst(db)).map((row) => row.id);
		// The flights are listed with the higher rowid first within a second, and the activity with
		// the lower one first, so these rowids make each tie within a second break the other way.
		await renumber('flights', flightIds);
		await renumber('pqp_activity', [...activityIds].reverse());
		const fromServer = await keysFromServer();
		expect(fromServer.saved.map((row) => row.id)).not.toEqual(flightIds);
		expect(fromServer.savedActivity.map((row) => row.id)).not.toEqual(activityIds);
		expect(await keysFromApi()).toEqual(fromServer);
	});

	it('give the same preview, naming the same saved rows, as the server’s lists do', async () => {
		await saveTiedRows();
		const fromServer = previewOf(await keysFromServer());
		const fromApi = previewOf(await keysFromApi());
		expect(fromApi).toEqual(fromServer);
		// The file reaches every choice of a saved row: a changed flight, a duplicate flight, a
		// repeat in the file, duplicate copies with new ones beyond them, and a new flight.
		expect(fromServer.changedFlights.map((entry) => entry.line)).toEqual([2]);
		expect(fromServer.duplicates.map((entry) => entry.line)).toEqual([3, 4]);
		expect(fromServer.duplicateActivity.map((entry) => entry.line)).toEqual([5, 6, 7, 9]);
		expect(fromServer.newActivity.map((entry) => entry.line)).toEqual([8]);
		expect(fromServer.newFlights.map((entry) => entry.line)).toEqual([10]);
		expect(new Set(fromServer.duplicateActivity.map((entry) => entry.savedId)).size).toBe(4);
	});

	it.each([1, 2, 3, 4, 5, 6])(
		'are equal, and give the same preview, over random tied rows (seed %i)',
		async (seed) => {
			const next = random(seed);
			const seconds = ['2098-06-01 10:00:00', '2098-06-01 10:00:01', '2098-05-01 09:00:00'];
			const flightIds: string[] = [];
			for (let i = 0; i < 24; i += 1) {
				const id = await createFlight(db, {
					...flight,
					departureDate: pick(next, ['2099-01-01', '2099-01-03']),
					flightNumber: pick(next, [9999, 9998, null]),
					origin: pick(next, ['SFO', 'ORD']),
					destination: 'DEN',
					pqp: pick(next, [500, 700, 300]),
					pqf: pick(next, [true, false])
				});
				await createdAt('flights', id, pick(next, seconds));
				flightIds.push(id);
			}
			const activityIds: string[] = [];
			for (let i = 0; i < 24; i += 1) {
				const id = await createPqpActivity(db, {
					...purchase,
					activityDate: pick(next, ['2099-01-04', '2099-01-02']),
					description: pick(next, ['A fictional seat purchase', 'ZZ 9997 NRT - CDG']),
					pqpTenths: pick(next, [605, 2500]),
					pqf: pick(next, [true, false])
				});
				await createdAt('pqp_activity', id, pick(next, seconds));
				activityIds.push(id);
			}
			// Half the seeds also renumber the rows, as a restore can.
			if (seed % 2 === 0) {
				await renumber('flights', shuffled(next, flightIds));
				await renumber('pqp_activity', shuffled(next, activityIds));
			}
			const fromServer = await keysFromServer();
			const fromApi = await keysFromApi();
			expect(fromApi).toEqual(fromServer);
			expect(previewOf(fromApi)).toEqual(previewOf(fromServer));
		}
	);
});
