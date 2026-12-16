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
const { GET, PUT, DELETE, fallback } = await import('./+server.ts');

// Every row is fictional, on dates far in the future.
const sample: PqpActivityInput = {
	activityDate: '2099-01-01',
	description: 'Fictional seat purchase',
	pqpTenths: 125,
	pqf: false,
	annualRecurring: false
};

/** The JSON the API sends for `sample`, without its id. */
const sampleJson = {
	activityDate: '2099-01-01',
	description: 'Fictional seat purchase',
	pqp: 12.5,
	pqf: 0,
	annualRecurring: false
};

/** A valid replacement, different from `sample` in every field. */
const replacement = {
	activityDate: '2098-06-07',
	description: 'Fictional partner flight GRU-JNB',
	pqp: -33.3,
	pqf: 1,
	annualRecurring: true
};

const UNKNOWN_ID = '0aa0aa0a-0aa0-4aa0-8aa0-0aa0aa0aa0aa';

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

function call(handler: typeof GET, id: string, extra: ApiCall = {}): Promise<Response> {
	return Promise.resolve(
		handler(apiEvent(pqpActivityItemPath(id), { params: { id }, ...extra }) as unknown as Event)
	);
}

const MALFORMED_IDS = [
	['an integer id', '5'],
	['an upper-case UUID', '0AA0AA0A-0AA0-4AA0-8AA0-0AA0AA0AA0AA'],
	['a UUID without hyphens', '0aa0aa0a0aa04aa08aa00aa0aa0aa0aa'],
	['a version 1 UUID', '0aa0aa0a-0aa0-1aa0-8aa0-0aa0aa0aa0aa'],
	['text', 'new']
];

describe(`GET ${pqpActivityPath()}/<id>`, () => {
	it('answers 200 with the row', async () => {
		const id = await createPqpActivity(db, sample);
		const response = await call(GET, id);
		expect(response.status).toBe(200);
		expect(response.headers.get('content-type')).toBe('application/json');
		expect(response.headers.get('cache-control')).toBe('no-store');
		expect(corsHeaders(response)).toEqual([]);
		expect(await response.json()).toEqual({ id, ...sampleJson });
	});

	it('answers 404 as problem JSON for an id no row has', async () => {
		const problem = await expectProblem(await call(GET, UNKNOWN_ID), 404);
		expect(problem.detail).toBe('PQP activity not found.');
	});

	it.each(MALFORMED_IDS)('answers 404 as problem JSON for %s', async (_, id) => {
		await createPqpActivity(db, sample);
		const problem = await expectProblem(await call(GET, id), 404);
		expect(problem.detail).toBe('PQP activity not found.');
	});
});

describe(`PUT ${pqpActivityPath()}/<id>`, () => {
	it('answers 200 with the row, and replaces every editable field', async () => {
		const id = await createPqpActivity(db, sample);
		const response = await call(PUT, id, { method: 'PUT', json: replacement });
		expect(response.status).toBe(200);
		expect(response.headers.get('content-type')).toBe('application/json');
		expect(await response.json()).toEqual({ id, ...replacement });
		expect(await getPqpActivity(db, id)).toEqual({
			id,
			activityDate: '2098-06-07',
			description: 'Fictional partner flight GRU-JNB',
			pqpTenths: -333,
			pqf: true,
			annualRecurring: true
		});
		expect(await listPqpActivity(db)).toHaveLength(1);
	});

	it.each([false, true])(
		'takes back its own GET body unchanged, marked %s',
		async (annualRecurring) => {
			const id = await createPqpActivity(db, { ...sample, annualRecurring });
			const read = await (await call(GET, id)).json();
			const response = await call(PUT, id, { method: 'PUT', json: read });
			expect(response.status).toBe(200);
			expect(await response.json()).toEqual(read);
			expect((await getPqpActivity(db, id))?.annualRecurring).toBe(annualRecurring);
		}
	);

	it('clears the annual recurring mark when the body has none, or has it null or false', async () => {
		const id = await createPqpActivity(db, sample);
		for (const json of [
			omit(replacement, 'annualRecurring'),
			{ ...replacement, annualRecurring: null },
			{ ...replacement, annualRecurring: false }
		]) {
			await call(PUT, id, { method: 'PUT', json: replacement });
			expect((await getPqpActivity(db, id))?.annualRecurring).toBe(true);
			const response = await call(PUT, id, { method: 'PUT', json });
			expect(response.status).toBe(200);
			expect(await response.json()).toMatchObject({ annualRecurring: false });
			expect((await getPqpActivity(db, id))?.annualRecurring).toBe(false);
		}
	});

	it('turns a missing or null pqf into 0', async () => {
		const id = await createPqpActivity(db, { ...sample, pqf: true });
		await call(PUT, id, { method: 'PUT', json: omit(replacement, 'pqf') });
		expect((await getPqpActivity(db, id))?.pqf).toBe(false);

		await call(PUT, id, { method: 'PUT', json: replacement });
		expect((await getPqpActivity(db, id))?.pqf).toBe(true);
		await call(PUT, id, { method: 'PUT', json: { ...replacement, pqf: null } });
		expect((await getPqpActivity(db, id))?.pqf).toBe(false);
	});

	it('ignores an id in the body, and keeps its own', async () => {
		const id = await createPqpActivity(db, sample);
		const response = await call(PUT, id, {
			method: 'PUT',
			json: { ...replacement, id: UNKNOWN_ID }
		});
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ id, ...replacement });
		expect(await getPqpActivity(db, UNKNOWN_ID)).toBeNull();
	});

	it.each([
		['a missing required field', omit(replacement, 'description'), 'description'],
		['a PQP of 0', { ...replacement, pqp: 0 }, 'pqp'],
		['a PQP with two decimal places', { ...replacement, pqp: 1.25 }, 'pqp'],
		['a boolean PQF', { ...replacement, pqf: true }, 'pqf'],
		['a mark of 1', { ...replacement, annualRecurring: 1 }, 'annualRecurring'],
		['a mark as text', { ...replacement, annualRecurring: 'true' }, 'annualRecurring'],
		['a date that is not real', { ...replacement, activityDate: '2099-13-01' }, 'activityDate'],
		['an unknown field', { ...replacement, colour: 'blue' }, 'colour']
	])('answers 400 for %s, naming only that field, and changes nothing', async (_, json, field) => {
		const id = await createPqpActivity(db, sample);
		const problem = await expectProblem(await call(PUT, id, { method: 'PUT', json }), 400);
		expect(Object.keys(problem.errors ?? {})).toEqual([field]);
		expect(await getPqpActivity(db, id)).toEqual({ id, ...sample });
	});

	it('answers 400 for a body that is not valid JSON, or not an object', async () => {
		const id = await createPqpActivity(db, sample);
		for (const raw of ['', '{', '[]', 'null']) {
			await expectProblem(
				await call(PUT, id, {
					method: 'PUT',
					body: raw,
					headers: { 'content-type': 'application/json' }
				}),
				400
			);
		}
		expect(await getPqpActivity(db, id)).toEqual({ id, ...sample });
	});

	it('answers 413 to a body over 64 KiB, and changes nothing', async () => {
		const id = await createPqpActivity(db, sample);
		const padded = JSON.stringify(replacement) + ' '.repeat(64 * 1024);
		await expectProblem(
			await call(PUT, id, {
				method: 'PUT',
				body: padded,
				headers: { 'content-type': 'application/json' }
			}),
			413
		);
		expect(await getPqpActivity(db, id)).toEqual({ id, ...sample });
	});

	it('answers 404 for an unknown id even when the body is invalid', async () => {
		await expectProblem(await call(PUT, UNKNOWN_ID, { method: 'PUT', json: { pqp: 'x' } }), 404);
		await expectProblem(
			await call(PUT, UNKNOWN_ID, {
				method: 'PUT',
				body: '{',
				headers: { 'content-type': 'application/json' }
			}),
			404
		);
		await expectProblem(await call(PUT, UNKNOWN_ID, { method: 'PUT', json: replacement }), 404);
		expect(await listPqpActivity(db)).toEqual([]);
	});

	it.each(MALFORMED_IDS)('answers 404 for %s', async (_, id) => {
		await expectProblem(await call(PUT, id, { method: 'PUT', json: replacement }), 404);
		expect(await listPqpActivity(db)).toEqual([]);
	});

	it.each([
		['form-encoded', 'application/x-www-form-urlencoded', 'pqp=1'],
		['plain text', 'text/plain', JSON.stringify(replacement)]
	])('answers 415 to a %s body before anything else, and writes nothing', async (_, type, raw) => {
		const id = await createPqpActivity(db, sample);
		for (const target of [id, UNKNOWN_ID, '5']) {
			const event = apiEvent(pqpActivityItemPath(target), {
				method: 'PUT',
				params: { id: target },
				body: raw,
				headers: { 'content-type': type }
			});
			await expectProblem(await PUT(event as unknown as Event), 415);
			expect(event.request.bodyUsed).toBe(false);
		}
		expect(await getPqpActivity(db, id)).toEqual({ id, ...sample });
	});

	it('answers 415 when the request has no Content-Type', async () => {
		const id = await createPqpActivity(db, sample);
		await expectProblem(await call(PUT, id, { method: 'PUT' }), 415);
	});
});

describe(`DELETE ${pqpActivityPath()}/<id>`, () => {
	it('answers 204 with no body, and deletes only that row', async () => {
		const id = await createPqpActivity(db, sample);
		const other = await createPqpActivity(db, { ...sample, activityDate: '2099-02-02' });
		const response = await call(DELETE, id, { method: 'DELETE' });
		expect(response.status).toBe(204);
		expect(await response.text()).toBe('');
		expect(response.headers.get('content-type')).toBeNull();
		expect(corsHeaders(response)).toEqual([]);
		expect(await getPqpActivity(db, id)).toBeNull();
		expect(await getPqpActivity(db, other)).not.toBeNull();
	});

	it('answers 404 as problem JSON the second time, and for an unknown id', async () => {
		const id = await createPqpActivity(db, sample);
		await call(DELETE, id, { method: 'DELETE' });
		await expectProblem(await call(DELETE, id, { method: 'DELETE' }), 404);
		await expectProblem(await call(DELETE, UNKNOWN_ID, { method: 'DELETE' }), 404);
	});

	it.each(MALFORMED_IDS)('answers 404 for %s, and deletes nothing', async (_, id) => {
		const kept = await createPqpActivity(db, sample);
		await expectProblem(await call(DELETE, id, { method: 'DELETE' }), 404);
		expect(await getPqpActivity(db, kept)).not.toBeNull();
	});
});

describe(`every other method on ${pqpActivityPath()}/<id>`, () => {
	it.each(['POST', 'PATCH', 'OPTIONS', 'QUERY'])(
		'answers %s with 405 as problem JSON, an Allow header and no CORS header',
		async (method) => {
			const id = await createPqpActivity(db, sample);
			const response = await fallback(
				apiEvent(pqpActivityItemPath(id), {
					method,
					params: { id },
					headers: { origin: 'https://other.example.test', 'access-control-request-method': 'PUT' }
				}) as unknown as Parameters<typeof fallback>[0]
			);
			await expectProblem(response, 405);
			expect(response.headers.get('allow')).toBe('GET, HEAD, PUT, DELETE');
			expect(await listPqpActivity(db)).toHaveLength(1);
		}
	);
});
