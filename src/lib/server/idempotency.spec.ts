// Tests the `Idempotency-Key` adds of `idempotency.ts`, through `createFlightWithKey` and
// `createPqpActivityWithKey`, against real D1 with the migrations applied, and with a fixed clock.
// Every value is fictional.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { canonicalJson, sha256Hex } from './backup-format.ts';
import {
	createFlight,
	createFlightWithKey,
	deleteFlight,
	flightBodySha256,
	getFlight,
	type FlightInput
} from './flights.ts';
import {
	IDEMPOTENCY_KEY_TTL_MS,
	addWithKey,
	bodySha256,
	readIdempotencyKey,
	sqliteTime
} from './idempotency.ts';
import {
	createPqpActivityWithKey,
	pqpActivityBodySha256,
	type PqpActivityInput
} from './pqp-activity.ts';
import { startTestDb, type TestDb } from './test-support/miniflare-d1.ts';
import { racingDb } from './test-support/racing-d1.ts';

const flight: FlightInput = {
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

const activity: PqpActivityInput = {
	activityDate: '2099-03-04',
	description: 'Fictional seat purchase',
	pqpTenths: 125,
	pqf: false,
	annualRecurring: false
};

const KEY = '00000000-0000-4000-8000-0000000000a1';
const OTHER_KEY = '00000000-0000-4000-8000-0000000000a2';
const NOW = new Date('2099-06-15T12:00:00.000Z');

/** A time `ms` milliseconds after `NOW`. */
function after(ms: number): Date {
	return new Date(NOW.getTime() + ms);
}

let testDb: TestDb | undefined;
let db: D1Database;

beforeAll(async () => {
	testDb = await startTestDb();
	db = testDb.db;
});

beforeEach(async () => {
	await testDb?.reset();
});

afterAll(async () => {
	await testDb?.dispose();
});

/** Wraps `db` so that every batch fails before it reaches D1, and nothing else changes. */
function failingBatches(target: D1Database): D1Database {
	const fail = () => Promise.reject(new Error('Fictional D1 failure'));
	return new Proxy(target, {
		get(object, name): unknown {
			if (name === 'batch') return fail;
			const value: unknown = Reflect.get(object, name, object);
			return typeof value === 'function' ? (value as () => unknown).bind(object) : value;
		}
	});
}

async function count(table: string): Promise<number> {
	const row = await db.prepare(`SELECT count(*) AS n FROM ${table}`).first<{ n: number }>();
	return row?.n ?? -1;
}

type KeyRow = {
	idempotency_key: string;
	resource: string;
	created_id: string;
	body_sha256: string;
	created_at: string;
};

async function keys(): Promise<KeyRow[]> {
	const { results } = await db
		.prepare('SELECT * FROM idempotency_keys ORDER BY idempotency_key')
		.all<KeyRow>();
	return results;
}

describe('bodySha256 and its canonical form', () => {
	it('hashes the canonical JSON: keys sorted and no whitespace, so their order does not matter', async () => {
		const expected = await sha256Hex('{"a":1,"b":"x","c":null,"d":true}');
		expect(await bodySha256({ d: true, c: null, b: 'x', a: 1 })).toBe(expected);
		expect(await bodySha256({ a: 1, b: 'x', c: null, d: true })).toBe(expected);
		expect(expected).toMatch(/^[0-9a-f]{64}$/);
	});

	it('hashes a flight by its ten input fields by name, with a missing optional one as null', async () => {
		expect(await flightBodySha256(flight)).toBe(
			await sha256Hex(
				canonicalJson({
					cabin: 'economy',
					departureDate: '2099-01-01',
					destination: 'ORD',
					fareClass: 'Y',
					flightNumber: 1234,
					flownMiles: 1846,
					origin: 'SFO',
					pqf: true,
					pqp: 500,
					priceCents: 12345
				})
			)
		);
		const left = { ...flight, flownMiles: undefined } as unknown as FlightInput;
		expect(await flightBodySha256(left)).toBe(
			await flightBodySha256({ ...flight, flownMiles: null })
		);
		// A field that is not an input, such as an id, does not count.
		const withId = { ...flight, id: KEY } as FlightInput;
		expect(await flightBodySha256(withId)).toBe(await flightBodySha256(flight));
		expect(await flightBodySha256({ ...flight, pqp: 501 })).not.toBe(
			await flightBodySha256(flight)
		);
	});

	it('hashes a marked PQP activity row with annualRecurring, so it differs from an unmarked one', async () => {
		const marked = await pqpActivityBodySha256({ ...activity, annualRecurring: true });
		expect(marked).toBe(
			await sha256Hex(
				'{"activityDate":"2099-03-04","annualRecurring":true,"description":"Fictional seat purchase","pqf":false,"pqpTenths":125}'
			)
		);
		expect(marked).not.toBe(await pqpActivityBodySha256(activity));
	});

	it('hashes an unmarked PQP activity row as before the mark existed: four fields, PQP as whole tenths', async () => {
		expect(await pqpActivityBodySha256(activity)).toBe(
			await sha256Hex(
				'{"activityDate":"2099-03-04","description":"Fictional seat purchase","pqf":false,"pqpTenths":125}'
			)
		);
	});

	it('writes a time as datetime(now) does: UTC to the second', () => {
		expect(sqliteTime(new Date('2099-06-15T12:34:56.789Z'))).toBe('2099-06-15 12:34:56');
	});
});

describe('readIdempotencyKey', () => {
	const request = (headers: Record<string, string>) =>
		new Request('https://app.example.test/', { method: 'POST', headers });

	it('reads no key from a request without the header', () => {
		expect(readIdempotencyKey(request({}))).toEqual({ ok: true, key: null });
	});

	it('reads a lower-case UUIDv4, as a quoted string or bare', () => {
		expect(readIdempotencyKey(request({ 'Idempotency-Key': `"${KEY}"` }))).toEqual({
			ok: true,
			key: KEY
		});
		expect(readIdempotencyKey(request({ 'idempotency-key': KEY }))).toEqual({ ok: true, key: KEY });
	});

	it('refuses any other value with a 400 problem that names the header', async () => {
		const refused = readIdempotencyKey(request({ 'Idempotency-Key': KEY.toUpperCase() }));
		if (refused.ok) throw new Error('An upper-case key was accepted.');
		expect(refused.response.status).toBe(400);
		expect(refused.response.headers.get('content-type')).toBe('application/problem+json');
		const body = await refused.response.json<{ detail: string }>();
		expect(body.detail).toContain('Idempotency-Key');
	});
});

describe('an add with a new key', () => {
	it('saves the row and the key, with the resource, the row id, the body hash and the time', async () => {
		const added = await createFlightWithKey(db, flight, KEY, NOW);
		if (added.kind !== 'created') throw new Error(`Expected created, got ${added.kind}.`);
		// The flown miles are never written (card #181).
		expect(await getFlight(db, added.id)).toMatchObject({ ...flight, flownMiles: null });
		expect(await keys()).toEqual([
			{
				idempotency_key: KEY,
				resource: 'flights',
				created_id: added.id,
				body_sha256: await flightBodySha256(flight),
				created_at: '2099-06-15 12:00:00'
			}
		]);
	});

	it('saves neither the key nor the row when the row is refused, because they are one batch', async () => {
		// A PQP of 0 breaks the table's CHECK, which the API's rules would have refused first.
		await expect(
			createPqpActivityWithKey(db, { ...activity, pqpTenths: 0 }, KEY, NOW)
		).rejects.toThrow();
		expect(await count('pqp_activity')).toBe(0);
		expect(await keys()).toEqual([]);
	});

	it('saves neither when the key is refused', async () => {
		await expect(createFlightWithKey(db, flight, KEY.toUpperCase(), NOW)).rejects.toThrow();
		expect(await count('flights')).toBe(0);
		expect(await keys()).toEqual([]);
	});
});

describe('an add with a key that an earlier add saved', () => {
	it('is a repeat of the same id for the same resource and body, and saves nothing', async () => {
		const first = await createPqpActivityWithKey(db, activity, KEY, NOW);
		const before = await keys();
		const again = await createPqpActivityWithKey(db, { ...activity }, KEY, after(60_000));
		expect(first.kind).toBe('created');
		expect(again).toEqual({ kind: 'repeat', id: (first as { id: string }).id });
		expect(await count('pqp_activity')).toBe(1);
		expect(await keys()).toEqual(before);
	});

	it('is a mismatch for another body, and saves nothing', async () => {
		await createFlightWithKey(db, flight, KEY, NOW);
		const before = await keys();
		expect(await createFlightWithKey(db, { ...flight, pqp: 501 }, KEY, NOW)).toEqual({
			kind: 'mismatch'
		});
		expect(await count('flights')).toBe(1);
		expect(await keys()).toEqual(before);
	});

	it('is a mismatch for another resource, and saves nothing', async () => {
		await createFlightWithKey(db, flight, KEY, NOW);
		expect(await createPqpActivityWithKey(db, activity, KEY, NOW)).toEqual({ kind: 'mismatch' });
		expect(await count('pqp_activity')).toBe(0);
		expect(await count('idempotency_keys')).toBe(1);
	});

	it('is still a repeat after its row is deleted, which the endpoint answers with a 409', async () => {
		const first = await createFlightWithKey(db, flight, KEY, NOW);
		if (first.kind !== 'created') throw new Error('The first add was not created.');
		await deleteFlight(db, first.id);
		expect(await createFlightWithKey(db, flight, KEY, NOW)).toEqual({
			kind: 'repeat',
			id: first.id
		});
		expect(await count('flights')).toBe(0);
	});

	it('does not count another key', async () => {
		await createFlightWithKey(db, flight, KEY, NOW);
		expect((await createFlightWithKey(db, flight, OTHER_KEY, NOW)).kind).toBe('created');
		expect(await count('flights')).toBe(2);
	});
});

describe('two adds with one key, racing', () => {
	it('save one row: the batch that loses fails on the key and is answered as a repeat', async () => {
		const race = racingDb(db, 2);
		const [a, b] = await Promise.all([
			createFlightWithKey(race.db, flight, KEY, NOW),
			createFlightWithKey(race.db, flight, KEY, NOW)
		]);
		// Both read no key and sent a batch, and D1 refused one of the two.
		expect(race.batches).toBe(2);
		expect(race.failures).toBe(1);
		expect([a.kind, b.kind].sort()).toEqual(['created', 'repeat']);
		expect((a as { id: string }).id).toBe((b as { id: string }).id);
		expect(await count('flights')).toBe(1);
		expect(await count('idempotency_keys')).toBe(1);
	});

	it('answer the loser with a mismatch when its body differs, and save one row', async () => {
		const race = racingDb(db, 2);
		const results = await Promise.all([
			createPqpActivityWithKey(race.db, activity, KEY, NOW),
			createPqpActivityWithKey(race.db, { ...activity, pqpTenths: 126 }, KEY, NOW)
		]);
		expect(race.failures).toBe(1);
		expect(results.map((r) => r.kind).sort()).toEqual(['created', 'mismatch']);
		expect(await count('pqp_activity')).toBe(1);
	});

	it('throws a failed batch when no add saved the key', async () => {
		const failing = failingBatches(db);
		await expect(createFlightWithKey(failing, flight, KEY, NOW)).rejects.toThrow(
			'Fictional D1 failure'
		);
		expect(await count('flights')).toBe(0);
	});
});

describe('a key lasts 24 hours', () => {
	it('is one constant of 24 hours', () => {
		expect(IDEMPOTENCY_KEY_TTL_MS).toBe(24 * 60 * 60 * 1000);
	});

	it('is a repeat a second before 24 hours', async () => {
		const first = await createFlightWithKey(db, flight, KEY, NOW);
		const again = await createFlightWithKey(db, flight, KEY, after(IDEMPOTENCY_KEY_TTL_MS - 1000));
		expect(again).toEqual({ kind: 'repeat', id: (first as { id: string }).id });
		expect(await count('flights')).toBe(1);
	});

	it('is unknown at 24 hours, even before it is deleted, so the add saves a new row', async () => {
		const first = await createFlightWithKey(db, flight, KEY, NOW);
		const later = after(IDEMPOTENCY_KEY_TTL_MS);
		// Another body under the same key would be a mismatch if the key still counted.
		const again = await createFlightWithKey(db, { ...flight, pqp: 501 }, KEY, later);
		if (again.kind !== 'created') throw new Error(`Expected created, got ${again.kind}.`);
		expect(again.id).not.toBe((first as { id: string }).id);
		expect(await count('flights')).toBe(2);
		// The old key was deleted in the same batch, and the key now names the new row.
		expect(await keys()).toEqual([
			expect.objectContaining({
				idempotency_key: KEY,
				created_id: again.id,
				created_at: sqliteTime(later)
			})
		]);
	});

	it('checks the age when it reads the key, not only when it deletes keys', async () => {
		await createFlightWithKey(db, flight, KEY, NOW);
		const later = after(IDEMPOTENCY_KEY_TTL_MS);
		// An add whose batch never runs leaves the old key in place, yet does not read it as a repeat.
		const failing = failingBatches(db);
		await expect(createFlightWithKey(failing, flight, KEY, later)).rejects.toThrow(
			'Fictional D1 failure'
		);
		expect(await count('idempotency_keys')).toBe(1);
	});

	it('deletes every key 24 hours old or older in the batch of a keyed add, and keeps the rest', async () => {
		await createFlightWithKey(db, flight, '00000000-0000-4000-8000-0000000000b1', NOW);
		await createFlightWithKey(db, flight, '00000000-0000-4000-8000-0000000000b2', after(1000));
		await createFlightWithKey(db, flight, '00000000-0000-4000-8000-0000000000b3', after(2000));
		// At NOW + 24 hours + 1 second, the first two are 24 hours old or older and the third is not.
		await createPqpActivityWithKey(db, activity, KEY, after(IDEMPOTENCY_KEY_TTL_MS + 1000));
		expect((await keys()).map((row) => row.idempotency_key)).toEqual([
			'00000000-0000-4000-8000-0000000000a1',
			'00000000-0000-4000-8000-0000000000b3'
		]);
		// The rows the keys saved are not touched.
		expect(await count('flights')).toBe(3);
	});

	it('is not deleted by an add without a key', async () => {
		await createFlightWithKey(db, flight, KEY, NOW);
		await createFlight(db, flight);
		expect(await count('idempotency_keys')).toBe(1);
	});

	it('is not deleted by a repeat, which saves nothing', async () => {
		await createFlightWithKey(db, flight, OTHER_KEY, NOW);
		await createFlightWithKey(db, flight, KEY, after(1000));
		const later = after(IDEMPOTENCY_KEY_TTL_MS + 500);
		expect((await createFlightWithKey(db, flight, KEY, later)).kind).toBe('repeat');
		expect(await count('idempotency_keys')).toBe(2);
	});
});

describe('addWithKey', () => {
	it('runs the row insert it is given, under the id it reports', async () => {
		const added = await addWithKey(db, {
			key: KEY,
			resource: 'flights',
			bodySha256: '0'.repeat(64),
			now: NOW,
			insert: (id) =>
				db
					.prepare(
						'INSERT INTO flights (uuid, departure_date, origin, destination, pqp, pqf) VALUES (?, ?, ?, ?, ?, ?)'
					)
					.bind(id, '2099-01-01', 'SFO', 'ORD', 0, 0)
		});
		if (added.kind !== 'created') throw new Error('Expected created.');
		expect((await getFlight(db, added.id))?.origin).toBe('SFO');
	});
});
