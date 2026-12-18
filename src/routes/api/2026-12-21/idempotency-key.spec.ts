// Tests the optional `Idempotency-Key` header on `POST .../flights` and `POST .../pqp-activity`
// (card #103), through the route handlers, against real D1 with the migrations applied. Every value
// is fictional.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setWorkerEnv } from '#lib/server/test-support/platform.ts';
import {
	flightPath,
	flightsPath,
	importsPath,
	pqpActivityItemPath,
	pqpActivityPath
} from '#lib/api.ts';
import { deleteFlight, getFlight, updateFlight, type FlightInput } from '#lib/server/flights.ts';
import { IDEMPOTENCY_KEY_TTL_MS } from '#lib/server/idempotency.ts';
import { deletePqpActivity, updatePqpActivity } from '#lib/server/pqp-activity.ts';
import { apiEvent, expectProblem, type ApiCall } from '#lib/server/test-support/api-request.ts';
import { startTestDb, type TestDb } from '#lib/server/test-support/miniflare-d1.ts';
import { racingDb } from '#lib/server/test-support/racing-d1.ts';

// The routes are imported after the platform module, which puts the adapter's platform in place.
const flights = await import('./flights/+server.ts');
const flight = await import('./flights/[id]/+server.ts');
const imports = await import('./flights/imports/+server.ts');
const activities = await import('./pqp-activity/+server.ts');
const activityItem = await import('./pqp-activity/[id]/+server.ts');

// Real airport codes, which the API requires, on dates far in the future.
const flightBody = {
	departureDate: '2099-01-01',
	origin: 'SFO',
	destination: 'ORD',
	flightNumber: 1234,
	cabin: 'economy',
	fareClass: 'Y',
	priceCents: 12345,
	pqp: 500,
	pqf: true,
	flownMiles: 1846
};

const activityBody = {
	activityDate: '2099-03-04',
	description: 'Fictional partner flight CDG-JNB',
	pqp: 12.5,
	pqf: 1
};

const KEY = '00000000-0000-4000-8000-0000000000a1';
const OTHER_KEY = '00000000-0000-4000-8000-0000000000a2';
const NOW = new Date('2099-06-15T12:00:00.000Z');

let testDb: TestDb | undefined;
let db: D1Database;

beforeAll(async () => {
	testDb = await startTestDb();
	db = testDb.db;
});

beforeEach(async () => {
	setWorkerEnv({ DB: db });
	await testDb?.reset();
	vi.useFakeTimers({ toFake: ['Date'] });
	vi.setSystemTime(NOW);
});

afterEach(() => {
	vi.useRealTimers();
});

afterAll(async () => {
	setWorkerEnv({});
	await testDb?.dispose();
});

type Event = Parameters<typeof flights.POST>[0];
type ActivityEvent = Parameters<typeof activities.POST>[0];

/** A request's call, with the key in the draft's quoted form when one is given. */
function keyed(call: ApiCall & { key?: string }): ApiCall {
	const headers = { ...call.headers };
	if (call.key !== undefined) headers['idempotency-key'] = `"${call.key}"`;
	return { method: 'POST', ...call, headers };
}

async function postFlight(call: ApiCall & { key?: string }) {
	return flights.POST(apiEvent(flightsPath(), keyed(call)) as unknown as Event);
}

async function postActivity(call: ApiCall & { key?: string }) {
	return activities.POST(apiEvent(pqpActivityPath(), keyed(call)) as unknown as ActivityEvent);
}

async function count(table: string): Promise<number> {
	const row = await db.prepare(`SELECT count(*) AS n FROM ${table}`).first<{ n: number }>();
	return row?.n ?? -1;
}

/** The rows of every table the adds write, to show that a request saved nothing. */
async function snapshot() {
	const read = (table: string) => db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all();
	const [f, a, k] = await Promise.all([
		read('flights'),
		read('pqp_activity'),
		read('idempotency_keys')
	]);
	return { flights: f.results, activity: a.results, keys: k.results };
}

describe('a POST without an Idempotency-Key', () => {
	it('is answered as before, and saves no key', async () => {
		const first = await postFlight({ json: flightBody });
		const second = await postFlight({ json: flightBody });
		expect(first.status).toBe(201);
		expect(second.status).toBe(201);
		expect((await first.json<{ id: string }>()).id).not.toBe(
			(await second.json<{ id: string }>()).id
		);
		expect((await postActivity({ json: activityBody })).status).toBe(201);
		expect(await count('flights')).toBe(2);
		expect(await count('idempotency_keys')).toBe(0);
	});
});

describe('the Idempotency-Key header', () => {
	const invalid: [string, string][] = [
		['an upper-case UUID', KEY.toUpperCase()],
		['a UUID that is not version 4', '00000000-0000-1000-8000-0000000000a1'],
		['an empty value', ''],
		['an empty quoted string', '""'],
		['a UUID with one quote', `"${KEY}`],
		['two keys', `"${KEY}", "${OTHER_KEY}"`],
		['a UUID without dashes', KEY.replaceAll('-', '')],
		['a word', 'retry-1']
	];

	for (const [what, value] of invalid) {
		it(`refuses ${what} with a 400 that names the header, on both adds, and saves nothing`, async () => {
			for (const send of [postFlight, postActivity]) {
				const json = send === postFlight ? flightBody : activityBody;
				const problem = await expectProblem(
					await send({ json, headers: { 'idempotency-key': value } }),
					400
				);
				expect(problem.detail).toContain('Idempotency-Key');
			}
			expect(await snapshot()).toEqual({ flights: [], activity: [], keys: [] });
		});
	}

	it('is checked after the media type, so a body that is not JSON is a 415 first', async () => {
		const response = await postFlight({
			body: 'x',
			headers: { 'content-type': 'text/plain', 'idempotency-key': 'retry-1' }
		});
		await expectProblem(response, 415);
	});

	it('accepts the bare UUID as well as the quoted one', async () => {
		const quoted = await postFlight({ json: flightBody, key: KEY });
		const bare = await postFlight({ json: flightBody, headers: { 'idempotency-key': KEY } });
		expect(quoted.status).toBe(201);
		expect(bare.status).toBe(201);
		expect((await bare.json<{ id: string }>()).id).toBe((await quoted.json<{ id: string }>()).id);
		expect(await count('flights')).toBe(1);
	});

	it('saves no key for an add refused with a 400, so the key is new to a later, valid add', async () => {
		const refused = await postFlight({ json: { ...flightBody, origin: 'ZZZ' }, key: KEY });
		await expectProblem(refused, 400);
		expect(await snapshot()).toEqual({ flights: [], activity: [], keys: [] });
		const saved = await postFlight({ json: flightBody, key: KEY });
		expect(saved.status).toBe(201);
		expect(await count('flights')).toBe(1);
	});

	it('is ignored by every other route', async () => {
		const added = await postFlight({ json: flightBody });
		const { id } = await added.json<{ id: string }>();
		const headers = { 'idempotency-key': 'not-a-key' };
		const flightEvent = (call: ApiCall) =>
			apiEvent(flightPath(id), { ...call, headers, params: { id } }) as unknown as Parameters<
				typeof flight.PUT
			>[0];
		expect(
			(await flights.GET(apiEvent(flightsPath(), { headers }) as unknown as Event)).status
		).toBe(200);
		expect((await flight.PUT(flightEvent({ method: 'PUT', json: flightBody }))).status).toBe(200);
		const importEvent = apiEvent(importsPath(), {
			method: 'POST',
			json: { flights: [{ ...flightBody, departureDate: '2099-01-02' }] },
			headers
		}) as unknown as Parameters<typeof imports.POST>[0];
		expect((await imports.POST(importEvent)).status).toBe(201);
		expect((await flight.DELETE(flightEvent({ method: 'DELETE' }))).status).toBe(204);
		const row = await (await postActivity({ json: activityBody })).json<{ id: string }>();
		const activityEvent = apiEvent(pqpActivityItemPath(row.id), {
			method: 'PUT',
			json: activityBody,
			headers,
			params: { id: row.id }
		}) as unknown as Parameters<typeof activityItem.PUT>[0];
		expect((await activityItem.PUT(activityEvent)).status).toBe(200);
		expect(await count('idempotency_keys')).toBe(0);
	});
});

describe('a repeat: the same key, resource and body, with the row still saved', () => {
	it('answers a flight with 201, the same id and Location, and saves nothing', async () => {
		const first = await postFlight({ json: flightBody, key: KEY });
		expect(first.status).toBe(201);
		const saved = await first.json<{ id: string }>();
		const before = await snapshot();

		vi.setSystemTime(new Date(NOW.getTime() + 60_000));
		const again = await postFlight({ json: flightBody, key: KEY });
		expect(again.status).toBe(201);
		expect(again.headers.get('location')).toBe(flightPath(saved.id));
		expect(again.headers.get('location')).toBe(first.headers.get('location'));
		expect(await again.json()).toEqual(saved);
		expect(await snapshot()).toEqual(before);
	});

	it('answers a PQP activity row with 201, the same id and Location, and saves nothing', async () => {
		const first = await postActivity({ json: activityBody, key: KEY });
		const saved = await first.json<{ id: string }>();
		const before = await snapshot();
		const again = await postActivity({ json: activityBody, key: KEY });
		expect(again.status).toBe(201);
		expect(again.headers.get('location')).toBe(pqpActivityItemPath(saved.id));
		expect(await again.json()).toEqual(saved);
		expect(await snapshot()).toEqual(before);
	});

	it('answers with the row as it is now, after an edit', async () => {
		const first = await (await postFlight({ json: flightBody, key: KEY })).json<{ id: string }>();
		const edited: FlightInput = { ...flightBody, cabin: 'first', pqp: 900 };
		expect(await updateFlight(db, first.id, edited)).toBe('done');
		const again = await postFlight({ json: flightBody, key: KEY });
		expect(again.status).toBe(201);
		expect(await again.json()).toMatchObject({ id: first.id, cabin: 'first', pqp: 900 });

		const row = await (
			await postActivity({ json: activityBody, key: OTHER_KEY })
		).json<{
			id: string;
		}>();
		await updatePqpActivity(db, row.id, {
			activityDate: '2099-03-05',
			description: 'Fictional edited row',
			pqpTenths: 300,
			pqf: false,
			annualRecurring: false
		});
		const repeat = await postActivity({ json: activityBody, key: OTHER_KEY });
		expect(await repeat.json()).toEqual({
			id: row.id,
			activityDate: '2099-03-05',
			description: 'Fictional edited row',
			pqp: 30,
			pqf: 0,
			annualRecurring: false
		});
	});

	it('counts a flight with a lower-case airport code, which is saved in capitals, as the same body', async () => {
		const first = await (await postFlight({ json: flightBody, key: KEY })).json<{ id: string }>();
		const lower = { ...flightBody, origin: 'sfo', destination: 'ord' };
		const again = await postFlight({ json: lower, key: KEY });
		expect(again.status).toBe(201);
		expect((await again.json<{ id: string }>()).id).toBe(first.id);
		expect(await count('flights')).toBe(1);
	});

	it('counts a body with its keys in another order, other spacing and ignored fields as the same', async () => {
		const first = await (await postFlight({ json: flightBody, key: KEY })).json<{ id: string }>();
		const reordered = Object.fromEntries(Object.entries(flightBody).reverse());
		const text = JSON.stringify({ ...reordered, id: OTHER_KEY, airline: 'UA' }, null, 4);
		const again = await postFlight({
			body: text,
			headers: { 'content-type': 'application/json' },
			key: KEY
		});
		expect(again.status).toBe(201);
		expect((await again.json<{ id: string }>()).id).toBe(first.id);
		expect(await count('flights')).toBe(1);
	});

	it('counts a missing optional field as the null it is saved as', async () => {
		const withNull = { ...flightBody, flownMiles: null };
		const without: Partial<typeof flightBody> = { ...flightBody };
		delete without.flownMiles;
		const first = await (await postFlight({ json: withNull, key: KEY })).json<{ id: string }>();
		const again = await postFlight({ json: without, key: KEY });
		expect((await again.json<{ id: string }>()).id).toBe(first.id);
	});

	it('counts a missing, null or false annualRecurring as the same body', async () => {
		const first = await (
			await postActivity({ json: activityBody, key: KEY })
		).json<{ id: string }>();
		for (const annualRecurring of [false, null]) {
			const again = await postActivity({ json: { ...activityBody, annualRecurring }, key: KEY });
			expect(again.status).toBe(201);
			expect((await again.json<{ id: string }>()).id).toBe(first.id);
		}
		expect(await count('pqp_activity')).toBe(1);
	});

	it('counts a PQP of 12.50 as the 12.5 it is saved as, and a padded description as trimmed', async () => {
		const first = await (
			await postActivity({ json: activityBody, key: KEY })
		).json<{
			id: string;
		}>();
		const again = await postActivity({
			body: `{ "pqf": 1, "pqp": 12.50, "description": "  ${activityBody.description} ", "activityDate": "2099-03-04" }`,
			headers: { 'content-type': 'application/json' },
			key: KEY
		});
		expect(again.status).toBe(201);
		expect((await again.json<{ id: string }>()).id).toBe(first.id);
		expect(await count('pqp_activity')).toBe(1);
	});
});

describe('the same key with a different body or resource', () => {
	it('is a 422 problem for another flight body, and saves nothing', async () => {
		await postFlight({ json: flightBody, key: KEY });
		const before = await snapshot();
		const problem = await expectProblem(
			await postFlight({ json: { ...flightBody, pqp: 501 }, key: KEY }),
			422
		);
		expect(problem.title).toBe('Unprocessable Content');
		expect(problem.detail).toContain('another body');
		expect(await snapshot()).toEqual(before);
	});

	it('is a 422 problem for another PQP activity body, and saves nothing', async () => {
		await postActivity({ json: activityBody, key: KEY });
		const before = await snapshot();
		await expectProblem(await postActivity({ json: { ...activityBody, pqf: 0 }, key: KEY }), 422);
		// A body that differs only in the annual recurring mark is another body.
		const marked = { ...activityBody, annualRecurring: true };
		await expectProblem(await postActivity({ json: marked, key: KEY }), 422);
		expect(await snapshot()).toEqual(before);
	});

	it('is a 422 problem for the other collection, either way round, and saves nothing', async () => {
		await postFlight({ json: flightBody, key: KEY });
		await postActivity({ json: activityBody, key: OTHER_KEY });
		const before = await snapshot();
		await expectProblem(await postActivity({ json: activityBody, key: KEY }), 422);
		await expectProblem(await postFlight({ json: flightBody, key: OTHER_KEY }), 422);
		expect(await snapshot()).toEqual(before);
	});
});

describe('the same key, whose row has since been deleted', () => {
	it('is a 409 problem for a flight, saying it was saved and later deleted, and saves nothing', async () => {
		const { id } = await (await postFlight({ json: flightBody, key: KEY })).json<{ id: string }>();
		expect(await deleteFlight(db, id)).toBe('done');
		const before = await snapshot();
		const problem = await expectProblem(await postFlight({ json: flightBody, key: KEY }), 409);
		expect(problem.detail).toMatch(/was saved, and the row it saved has since been deleted/);
		expect(await snapshot()).toEqual(before);
		expect(await getFlight(db, id)).toBeNull();
	});

	it('is a 409 problem for a PQP activity row, and saves nothing', async () => {
		const { id } = await (
			await postActivity({ json: activityBody, key: KEY })
		).json<{
			id: string;
		}>();
		expect(await deletePqpActivity(db, id)).toBe(true);
		const before = await snapshot();
		await expectProblem(await postActivity({ json: activityBody, key: KEY }), 409);
		expect(await snapshot()).toEqual(before);
	});
});

describe('two requests with one key, racing', () => {
	it('save one flight, and both are answered 201 with it', async () => {
		const race = racingDb(db, 2);
		setWorkerEnv({ DB: race.db });
		const [a, b] = await Promise.all([
			postFlight({ json: flightBody, key: KEY }),
			postFlight({ json: flightBody, key: KEY })
		]);
		// Each read no key, then sent its batch, and D1 refused the loser's on the key.
		expect(race.batches).toBe(2);
		expect(race.failures).toBe(1);
		expect([a.status, b.status]).toEqual([201, 201]);
		const [ja, jb] = await Promise.all([a.json<{ id: string }>(), b.json<{ id: string }>()]);
		expect(ja).toEqual(jb);
		expect(a.headers.get('location')).toBe(b.headers.get('location'));
		expect(await count('flights')).toBe(1);
		expect(await count('idempotency_keys')).toBe(1);
	});

	it('save one PQP activity row', async () => {
		const race = racingDb(db, 2);
		setWorkerEnv({ DB: race.db });
		const answers = await Promise.all([
			postActivity({ json: activityBody, key: KEY }),
			postActivity({ json: activityBody, key: KEY })
		]);
		expect(race.failures).toBe(1);
		expect(answers.map((r) => r.status)).toEqual([201, 201]);
		expect(await count('pqp_activity')).toBe(1);
	});
});

describe('a key lasts 24 hours', () => {
	it('is a repeat a second before 24 hours', async () => {
		const first = await (await postFlight({ json: flightBody, key: KEY })).json<{ id: string }>();
		vi.setSystemTime(new Date(NOW.getTime() + IDEMPOTENCY_KEY_TTL_MS - 1000));
		const again = await postFlight({ json: flightBody, key: KEY });
		expect((await again.json<{ id: string }>()).id).toBe(first.id);
		expect(await count('flights')).toBe(1);
	});

	it('is unknown at 24 hours, so the same add saves a new row and replaces the key', async () => {
		const first = await (await postFlight({ json: flightBody, key: KEY })).json<{ id: string }>();
		vi.setSystemTime(new Date(NOW.getTime() + IDEMPOTENCY_KEY_TTL_MS));
		const again = await postFlight({ json: flightBody, key: KEY });
		expect(again.status).toBe(201);
		const second = await again.json<{ id: string }>();
		expect(second.id).not.toBe(first.id);
		expect(await count('flights')).toBe(2);
		expect(await db.prepare('SELECT created_id FROM idempotency_keys').first('created_id')).toBe(
			second.id
		);
	});

	it('deletes older keys in the batch of a keyed POST', async () => {
		await postFlight({ json: flightBody, key: KEY });
		vi.setSystemTime(new Date(NOW.getTime() + IDEMPOTENCY_KEY_TTL_MS));
		await postActivity({ json: activityBody, key: OTHER_KEY });
		const { results } = await db
			.prepare('SELECT idempotency_key FROM idempotency_keys')
			.all<{ idempotency_key: string }>();
		expect(results.map((row) => row.idempotency_key)).toEqual([OTHER_KEY]);
		expect(await count('flights')).toBe(1);
	});
});
