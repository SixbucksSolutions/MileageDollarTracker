import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setWorkerEnv } from '#lib/server/test-support/platform.ts';
import { EXPORT_PATHS, statusPath } from '#lib/api.ts';
import { MAX_AGE_MS, MAX_FUTURE_MS } from '#lib/server/backup-format.ts';
import { apiEvent, corsHeaders, expectProblem } from '#lib/server/test-support/api-request.ts';
import { startTestDb, type TestDb } from '#lib/server/test-support/miniflare-d1.ts';
import { startTestBucket, type TestBucket } from '#lib/server/test-support/miniflare-r2.ts';

// The route is imported after the platform module, which puts the adapter's platform in place.
const mod = await import('./+server.ts');
const { GET, fallback } = mod;

// Every object name and time is fictional, far in the future. The clock is fixed at `now`.
const now = new Date('2099-06-15T12:00:00.000Z');
const NAME = 'backups/2099-06-15T12-00-00Z.json';

let testDb: TestDb | undefined;
let testBucket: TestBucket | undefined;
let db: D1Database;
let bucket: R2Bucket;
/** Every R2 call the route made, by method, to show that it only lists. */
let calls: string[];

/**
 * The bucket as the route sees it: only `list` reaches the real bucket, and any other method, such
 * as `get` or `head`, which would read a backup, is recorded and fails.
 */
function listOnly(): R2Bucket {
	return new Proxy(bucket, {
		get(target, name: string) {
			if (typeof (target as unknown as Record<string, unknown>)[name] !== 'function') {
				return (target as unknown as Record<string, unknown>)[name];
			}
			return (...args: unknown[]) => {
				calls.push(name);
				if (name !== 'list') throw new Error(`The status read called R2's ${name}.`);
				return target.list(...(args as Parameters<R2Bucket['list']>));
			};
		}
	});
}

beforeAll(async () => {
	[testDb, testBucket] = await Promise.all([startTestDb(), startTestBucket()]);
	db = testDb.db;
	bucket = testBucket.bucket;
});

beforeEach(async () => {
	await Promise.all([testDb?.reset(), testBucket?.empty()]);
	calls = [];
	setWorkerEnv({ DB: db, BACKUPS: listOnly() });
	vi.useFakeTimers({ toFake: ['Date'] });
	vi.setSystemTime(now);
});

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

afterAll(async () => {
	setWorkerEnv({});
	await Promise.all([testDb?.dispose(), testBucket?.dispose()]);
});

type Event = Parameters<typeof GET>[0];

function get(method = 'GET') {
	return GET(apiEvent(statusPath(), { method }) as unknown as Event);
}

interface Status {
	schemaVersion: number | null;
	asOf: string;
	latestBackup: { state: string; takenAt: string | null };
}

async function status(): Promise<Status> {
	const response = await get();
	expect(response.status).toBe(200);
	return response.json<Status>();
}

/** The backup name for a time `offsetMs` from `now`, to the second, as the daily backup names it. */
function nameAt(offsetMs: number): string {
	const iso = new Date(now.getTime() + offsetMs).toISOString();
	return `backups/${iso.slice(0, 10)}T${iso.slice(11, 19).replaceAll(':', '-')}Z.json`;
}

/** Puts a fictional object under each name. Its content is never read. */
async function put(...names: string[]): Promise<void> {
	for (const name of names) await bucket.put(name, 'Fictional, and never read');
}

describe(`GET ${statusPath()}`, () => {
	it('answers 200 with exactly the contract fields, as JSON, with no-store', async () => {
		await put(NAME);
		const response = await get();
		expect(response.status).toBe(200);
		expect(response.headers.get('content-type')).toBe('application/json');
		expect(response.headers.get('cache-control')).toBe('no-store');
		expect(corsHeaders(response)).toEqual([]);
		const body = await response.json<Status>();
		expect(body).toEqual({
			schemaVersion: 11,
			asOf: '2099-06-15T12:00:00.000Z',
			latestBackup: { state: 'current', takenAt: '2099-06-15T12:00:00Z' }
		});
		expect(Object.keys(body)).toEqual(['schemaVersion', 'asOf', 'latestBackup']);
		expect(Object.keys(body.latestBackup)).toEqual(['state', 'takenAt']);
	});

	it("gives asOf as the Worker's time in UTC, with milliseconds", async () => {
		vi.setSystemTime(new Date('2099-12-31T23:59:59.123Z'));
		expect((await status()).asOf).toBe('2099-12-31T23:59:59.123Z');
	});

	it('reads only the list of names, never a backup', async () => {
		await put(NAME, nameAt(-60_000));
		await status();
		expect(calls.length).toBeGreaterThan(0);
		expect(new Set(calls)).toEqual(new Set(['list']));
	});

	it('is none, with a null takenAt, when there is no backup', async () => {
		await put('backups/notes.txt', 'elsewhere/2099-06-15T12-00-00Z.json');
		expect((await status()).latestBackup).toEqual({ state: 'none', takenAt: null });
	});

	it('is unknown, with a null takenAt, when the binding is missing', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		setWorkerEnv({ DB: db });
		const body = await status();
		expect(body.latestBackup).toEqual({ state: 'unknown', takenAt: null });
		expect(body.schemaVersion).toBe(11);
	});

	it('is unknown, with a null takenAt, when the list fails', async () => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		const failing = { list: () => Promise.reject(new Error('Fictional R2 failure')) };
		setWorkerEnv({ DB: db, BACKUPS: failing });
		const body = await status();
		expect(body.latestBackup).toEqual({ state: 'unknown', takenAt: null });
		expect(body.schemaVersion).toBe(11);
		expect(JSON.stringify(body)).not.toContain('Fictional R2 failure');
		expect(log).toHaveBeenCalled();
	});

	it('is unknown, with a null takenAt, when the newest name is not a real time', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		await put(nameAt(-60_000), 'backups/2099-06-31T09-17-00Z.json');
		expect((await status()).latestBackup).toEqual({ state: 'unknown', takenAt: null });
	});

	it('reads the newest name, from the time in it', async () => {
		await put(nameAt(-3 * 86_400_000), nameAt(-60_000), nameAt(-86_400_000));
		expect((await status()).latestBackup).toEqual({
			state: 'current',
			takenAt: '2099-06-15T11:59:00Z'
		});
	});

	describe('is stale only when its name is strictly more than 2 days before asOf', () => {
		it.each([
			['just under 2 days', 'current', -(MAX_AGE_MS - 1000), '2099-06-13T12:00:01Z'],
			['at exactly 2 days', 'current', -MAX_AGE_MS, '2099-06-13T12:00:00Z'],
			['just over 2 days', 'stale', -(MAX_AGE_MS + 1000), '2099-06-13T11:59:59Z']
		])('%s old is %s', async (_, state, offsetMs, takenAt) => {
			await put(nameAt(offsetMs));
			expect((await status()).latestBackup).toEqual({ state, takenAt });
		});
	});

	describe('is future only when its name is strictly more than 5 minutes after asOf', () => {
		it.each([
			['just under 5 minutes', 'current', MAX_FUTURE_MS - 1000, '2099-06-15T12:04:59Z'],
			['at exactly 5 minutes', 'current', MAX_FUTURE_MS, '2099-06-15T12:05:00Z'],
			['just over 5 minutes', 'future', MAX_FUTURE_MS + 1000, '2099-06-15T12:05:01Z']
		])('%s ahead is %s', async (_, state, offsetMs, takenAt) => {
			await put(nameAt(offsetMs));
			expect((await status()).latestBackup).toEqual({ state, takenAt });
		});
	});

	it('is null for the schema version, with the backup unaffected, when the version cannot be read', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		await put(NAME);
		await db.prepare('DELETE FROM schema_version').run();
		expect(await status()).toEqual({
			schemaVersion: null,
			asOf: '2099-06-15T12:00:00.000Z',
			latestBackup: { state: 'current', takenAt: '2099-06-15T12:00:00Z' }
		});

		setWorkerEnv({ BACKUPS: listOnly() });
		expect(await status()).toMatchObject({
			schemaVersion: null,
			latestBackup: { state: 'current', takenAt: '2099-06-15T12:00:00Z' }
		});
	});

	// SvelteKit answers HEAD with the GET handler and the runtime drops the body; neither runs
	// here, because these tests call the handlers directly. This checks the GET handler answers a
	// HEAD request with the same status and headers.
	it('answers a HEAD request through GET with the same status and headers', async () => {
		await put(NAME);
		const getResponse = await get();
		const head = await get('HEAD');
		expect(head.status).toBe(200);
		expect([...head.headers]).toEqual([...getResponse.headers]);
	});

	it.each(['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'])(
		'answers %s with 405 and Allow: GET, HEAD',
		async (method) => {
			const response = await fallback(
				apiEvent(statusPath(), { method }) as unknown as Parameters<typeof fallback>[0]
			);
			await expectProblem(response, 405);
			expect(response.headers.get('allow')).toBe('GET, HEAD');
		}
	);

	it('is not prerendered, has only GET and the fallback, and is not an export path', () => {
		expect(mod.prerender).toBe(false);
		expect(Object.keys(mod).sort()).toEqual(['GET', 'fallback', 'prerender']);
		expect(EXPORT_PATHS).not.toContain(statusPath());
	});
});
