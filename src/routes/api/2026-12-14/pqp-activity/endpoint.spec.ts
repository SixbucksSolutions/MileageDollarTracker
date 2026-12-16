import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { setWorkerEnv } from '#lib/server/test-support/platform.ts';
import { pqpActivityItemPath, pqpActivityPath } from '#lib/api.ts';
import {
	createPqpActivity,
	getPqpActivity,
	listPqpActivity,
	type PqpActivityInput
} from '#lib/server/pqp-activity.ts';
import {
	apiEvent,
	corsHeaders,
	expectProblem,
	omit,
	type ApiCall
} from '#lib/server/test-support/api-request.ts';
import { startTestDb, type TestDb } from '#lib/server/test-support/miniflare-d1.ts';

// The route is imported after the platform module, which puts the adapter's platform in place.
const { GET, POST, fallback } = await import('./+server.ts');

// Every row is fictional, on dates far in the future.
const stored: PqpActivityInput = {
	activityDate: '2099-01-01',
	description: 'Fictional seat purchase',
	pqpTenths: 125,
	pqf: false,
	annualRecurring: false
};

/** A valid body, as a caller sends it: PQP as a number of PQP, PQF as 0 or 1, the mark a boolean. */
const body = {
	activityDate: '2099-03-04',
	description: 'Fictional partner flight CDG-JNB',
	pqp: 400.5,
	pqf: 1,
	annualRecurring: true
};

const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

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

type Event = Parameters<typeof GET>[0];

function get(call: ApiCall = {}) {
	return GET(apiEvent(pqpActivityPath(), call) as unknown as Event);
}

function post(call: ApiCall) {
	return POST(apiEvent(pqpActivityPath(), { method: 'POST', ...call }) as unknown as Event);
}

describe(`GET ${pqpActivityPath()}`, () => {
	it('answers 200 with an empty JSON array when there is no activity', async () => {
		const response = await get();
		expect(response.status).toBe(200);
		expect(response.headers.get('content-type')).toBe('application/json');
		expect(response.headers.get('cache-control')).toBe('no-store');
		expect(await response.json()).toEqual([]);
	});

	it('answers 200 with every row, newest activity date first', async () => {
		await createPqpActivity(db, { ...stored, activityDate: '2099-01-01' });
		await createPqpActivity(db, { ...stored, activityDate: '2099-03-01' });
		await createPqpActivity(db, { ...stored, activityDate: '2099-02-01' });
		const rows = await (await get()).json<{ id: string; activityDate: string }[]>();
		expect(rows.map((row) => row.activityDate)).toEqual(['2099-03-01', '2099-02-01', '2099-01-01']);
		expect(rows.map((row) => row.id)).toEqual((await listPqpActivity(db)).map((row) => row.id));
	});

	it('lists the rows of one date most recently saved first, which is part of the contract', async () => {
		const savedFirst = await createPqpActivity(db, stored);
		const savedSecond = await createPqpActivity(db, stored);
		const savedThird = await createPqpActivity(db, stored);
		// The first two saved in one second, and the third a second later.
		await db
			.prepare('UPDATE pqp_activity SET created_at = ? WHERE uuid IN (?, ?)')
			.bind('2099-01-01 00:00:01', savedFirst, savedSecond)
			.run();
		await db
			.prepare('UPDATE pqp_activity SET created_at = ? WHERE uuid = ?')
			.bind('2099-01-01 00:00:02', savedThird)
			.run();
		const rows = await (await get()).json<{ id: string }[]>();
		expect(rows.map((row) => row.id)).toEqual([savedThird, savedSecond, savedFirst]);
	});

	it('sends each row with exactly the contract fields, PQP from tenths and PQF as 0 or 1', async () => {
		const id = await createPqpActivity(db, stored);
		const partner = await createPqpActivity(db, {
			activityDate: '2098-12-31',
			description: 'Fictional partner flight NRT-SYD',
			pqpTenths: -40,
			pqf: true,
			annualRecurring: true
		});
		const rows = await (await get()).json<Record<string, unknown>[]>();
		expect(rows).toEqual([
			{
				id,
				activityDate: '2099-01-01',
				description: 'Fictional seat purchase',
				pqp: 12.5,
				pqf: 0,
				annualRecurring: false
			},
			{
				id: partner,
				activityDate: '2098-12-31',
				description: 'Fictional partner flight NRT-SYD',
				pqp: -4,
				pqf: 1,
				annualRecurring: true
			}
		]);
		expect(Object.keys(rows[0])).toEqual([
			'id',
			'activityDate',
			'description',
			'pqp',
			'pqf',
			'annualRecurring'
		]);
	});

	it('sends no CORS header', async () => {
		const response = await get({ headers: { origin: 'https://other.example.test' } });
		expect(corsHeaders(response)).toEqual([]);
	});
});

describe(`POST ${pqpActivityPath()}`, () => {
	it('answers 201 with a Location path and the row, and stores it', async () => {
		const response = await post({ json: body });
		expect(response.status).toBe(201);
		expect(response.headers.get('content-type')).toBe('application/json');
		expect(corsHeaders(response)).toEqual([]);
		const row = await response.json<{ id: string }>();
		expect(row.id).toMatch(uuidV4);
		expect(response.headers.get('location')).toBe(pqpActivityItemPath(row.id));
		expect(row).toEqual({ ...body, id: row.id });
		expect(await getPqpActivity(db, row.id)).toEqual({
			id: row.id,
			activityDate: '2099-03-04',
			description: 'Fictional partner flight CDG-JNB',
			pqpTenths: 4005,
			pqf: true,
			annualRecurring: true
		});
	});

	it('stores a missing or null pqf as 0', async () => {
		for (const json of [omit(body, 'pqf'), { ...body, pqf: null }]) {
			const row = await (await post({ json })).json<{ id: string; pqf: unknown }>();
			expect(row.pqf).toBe(0);
			expect((await getPqpActivity(db, row.id))?.pqf).toBe(false);
		}
	});

	it('stores a missing, null or false annualRecurring as false', async () => {
		for (const json of [
			omit(body, 'annualRecurring'),
			{ ...body, annualRecurring: null },
			{ ...body, annualRecurring: false }
		]) {
			const response = await post({ json });
			expect(response.status).toBe(201);
			const row = await response.json<{ id: string; annualRecurring: unknown }>();
			expect(row.annualRecurring).toBe(false);
			expect((await getPqpActivity(db, row.id))?.annualRecurring).toBe(false);
		}
	});

	it('accepts negative PQP, whole PQP and a trimmed description', async () => {
		const response = await post({
			json: { ...body, pqp: -250, pqf: 0, description: '  Fictional refund  ' }
		});
		expect(response.status).toBe(201);
		expect(await response.json()).toMatchObject({
			pqp: -250,
			pqf: 0,
			description: 'Fictional refund'
		});
	});

	it('accepts the largest PQP either way', async () => {
		for (const pqp of [1_000_000, -1_000_000]) {
			const row = await (await post({ json: { ...body, pqp } })).json<{ pqp: number }>();
			expect(row.pqp).toBe(pqp);
		}
	});

	it('accepts a charset parameter and any case in the media type', async () => {
		for (const type of ['application/json; charset=utf-8', 'Application/JSON']) {
			const response = await post({ json: body, headers: { 'content-type': type } });
			expect(response.status, type).toBe(201);
		}
	});

	it('ignores an id in the body, of any type, and writes its own', async () => {
		for (const id of ['00000000-0000-4000-8000-000000000000', 5, null]) {
			const response = await post({ json: { ...body, id } });
			expect(response.status).toBe(201);
			const row = await response.json<{ id: string }>();
			expect(row.id).toMatch(uuidV4);
			expect(row.id).not.toBe(id);
		}
	});

	it('answers 400 with a message per field from the shared rules, and writes nothing', async () => {
		const problem = await expectProblem(
			await post({
				json: { activityDate: '2099-02-30', description: '   ', pqp: 12.25, pqf: 2 }
			}),
			400
		);
		expect(problem.detail).toBe('The PQP activity has fields that are not valid.');
		expect(problem.errors).toEqual({
			activityDate: 'Enter a real date as YYYY-MM-DD, such as 2199-11-30.',
			description: 'Enter a description, such as Seat purchase.',
			pqp: 'Enter the PQP as a number with at most one decimal place, such as 250 or -12.5.',
			pqf: 'Enter a PQF of 0 or 1: 1 only for a partner flight that earned one.'
		});
		expect(await listPqpActivity(db)).toEqual([]);
	});

	it.each([
		['a PQP of 0', { pqp: 0 }, 'pqp', 'Enter a PQP other than 0.'],
		['a PQP of -0', { pqp: -0 }, 'pqp', 'Enter a PQP other than 0.'],
		[
			'a PQP over 1,000,000',
			{ pqp: 1_000_000.1 },
			'pqp',
			'Enter a PQP between -1,000,000 and 1,000,000.'
		],
		[
			'a PQP under -1,000,000',
			{ pqp: -1_000_001 },
			'pqp',
			'Enter a PQP between -1,000,000 and 1,000,000.'
		],
		['a string for the PQP', { pqp: '12.5' }, 'pqp', 'Send this field as a JSON number.'],
		['a missing PQP', { pqp: undefined }, 'pqp', 'This field is required.'],
		['a null PQP', { pqp: null }, 'pqp', 'This field is required.'],
		[
			'true for the PQF',
			{ pqf: true },
			'pqf',
			'Enter a PQF of 0 or 1: 1 only for a partner flight that earned one.'
		],
		[
			'false for the PQF',
			{ pqf: false },
			'pqf',
			'Enter a PQF of 0 or 1: 1 only for a partner flight that earned one.'
		],
		[
			'a string for the PQF',
			{ pqf: '1' },
			'pqf',
			'Enter a PQF of 0 or 1: 1 only for a partner flight that earned one.'
		],
		[
			'a description with a line break',
			{ description: 'Fictional\nseat' },
			'description',
			'Enter a description without tabs, line breaks or other control characters.'
		],
		[
			'a description of 201 characters',
			{ description: 'x'.repeat(201) },
			'description',
			'Enter a description of at most 200 characters.'
		],
		[
			'a number for the description',
			{ description: 5 },
			'description',
			'Send this field as a JSON string.'
		],
		['a missing date', { activityDate: undefined }, 'activityDate', 'This field is required.'],
		[
			'a number for the date',
			{ activityDate: 20990101 },
			'activityDate',
			'Send this field as a JSON string.'
		]
	])('answers 400 for %s, naming only that field', async (_, change, field, message) => {
		const problem = await expectProblem(await post({ json: { ...body, ...change } }), 400);
		expect(problem.errors).toEqual({ [field]: message });
		expect(await listPqpActivity(db)).toEqual([]);
	});

	it.each([1, 0, 'true', 'on', [true], {}])(
		'answers 400 for an annualRecurring of %j, which is not a boolean, and writes nothing',
		async (annualRecurring) => {
			const problem = await expectProblem(await post({ json: { ...body, annualRecurring } }), 400);
			expect(problem.errors).toEqual({
				annualRecurring: 'Enter true or false: true only for PQP that comes once a year.'
			});
			expect(await listPqpActivity(db)).toEqual([]);
		}
	);

	it('refuses an unknown field with 400, keyed by its name', async () => {
		const problem = await expectProblem(
			await post({ json: { ...body, pqpTenths: 4005, createdAt: 'x' } }),
			400
		);
		expect(problem.errors).toEqual({
			pqpTenths: 'This field is not part of a PQP activity row.',
			createdAt: 'This field is not part of a PQP activity row.'
		});
		expect(await listPqpActivity(db)).toEqual([]);
	});

	it('names at most 20 unknown fields, and refuses the body', async () => {
		const extra = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`k${i}`, 1]));
		const problem = await expectProblem(await post({ json: { ...body, ...extra } }), 400);
		expect(Object.keys(problem.errors ?? {})).toHaveLength(20);
	});

	it('answers 400 for a body that is not valid JSON, or not an object', async () => {
		const headers = { 'content-type': 'application/json' };
		for (const raw of ['', '{', 'not json']) {
			const problem = await expectProblem(await post({ body: raw, headers }), 400);
			expect(problem.errors, raw).toBeUndefined();
		}
		for (const raw of ['null', '[]', '"text"', '5']) {
			const problem = await expectProblem(await post({ body: raw, headers }), 400);
			expect(problem.detail, raw).toBe('Send the PQP activity as a JSON object.');
			expect(problem.errors, raw).toEqual({});
		}
		expect(await listPqpActivity(db)).toEqual([]);
	});

	it('answers 413 to a body over 64 KiB as problem JSON, and writes nothing', async () => {
		const headers = { 'content-type': 'application/json' };
		const padded = JSON.stringify(body) + ' '.repeat(64 * 1024);
		await expectProblem(await post({ body: padded, headers }), 413);
		await expectProblem(
			await post({
				body: JSON.stringify(body),
				headers: { ...headers, 'content-length': '70000' }
			}),
			413
		);
		expect(await listPqpActivity(db)).toEqual([]);
	});

	it('answers 415 before 413 for a large body of the wrong type', async () => {
		await expectProblem(
			await post({ body: 'x'.repeat(70000), headers: { 'content-type': 'text/plain' } }),
			415
		);
	});

	it.each([
		['form-encoded', 'application/x-www-form-urlencoded', 'pqp=12.5'],
		['multipart', 'multipart/form-data; boundary=x', '--x--'],
		['plain text', 'text/plain', JSON.stringify(body)],
		['a structured suffix', 'application/vnd.api+json', JSON.stringify(body)]
	])('answers 415 to a %s body, without reading it or writing', async (_, type, raw) => {
		const event = apiEvent(pqpActivityPath(), {
			method: 'POST',
			body: raw,
			headers: { 'content-type': type }
		});
		await expectProblem(await POST(event as unknown as Event), 415);
		expect(event.request.bodyUsed).toBe(false);
		expect(await listPqpActivity(db)).toEqual([]);
	});

	it('answers 415 when the request has no Content-Type', async () => {
		await expectProblem(
			await POST(apiEvent(pqpActivityPath(), { method: 'POST' }) as unknown as Event),
			415
		);
	});
});

describe(`every other method on ${pqpActivityPath()}`, () => {
	it.each(['PUT', 'PATCH', 'DELETE', 'OPTIONS', 'QUERY'])(
		'answers %s with 405 as problem JSON, an Allow header and no CORS header',
		async (method) => {
			const response = await fallback(
				apiEvent(pqpActivityPath(), {
					method,
					headers: { origin: 'https://other.example.test', 'access-control-request-method': 'POST' }
				}) as unknown as Parameters<typeof fallback>[0]
			);
			await expectProblem(response, 405);
			expect(response.headers.get('allow')).toBe('GET, HEAD, POST');
		}
	);
});
