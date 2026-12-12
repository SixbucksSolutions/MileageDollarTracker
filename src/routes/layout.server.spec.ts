import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { setWorkerEnv } from '#lib/server/test-support/platform.ts';
import { startTestDb, type TestDb } from '#lib/server/test-support/miniflare-d1.ts';
import { startTestBucket, type TestBucket } from '#lib/server/test-support/miniflare-r2.ts';

let testDb: TestDb | undefined;
let testBucket: TestBucket | undefined;

beforeAll(async () => {
	[testDb, testBucket] = await Promise.all([startTestDb(), startTestBucket()]);
});

afterAll(async () => {
	setWorkerEnv({});
	await Promise.all([testDb?.dispose(), testBucket?.dispose()]);
});

async function callLoad(): Promise<unknown> {
	const { load } = await import('./+layout.server.ts');
	return load({} as unknown as Parameters<typeof load>[0]);
}

describe('the layout server load', () => {
	it('is not prerendered', async () => {
		const { prerender } = await import('./+layout.server.ts');
		expect(prerender).toBe(false);
	});

	it('returns the schema version of the migrated database', async () => {
		setWorkerEnv({ DB: testDb?.db, BACKUPS: testBucket?.bucket });
		expect(await callLoad()).toMatchObject({ schema: { ok: true, version: 6 } });
	});

	it('returns no backup date when the bucket holds no backup', async () => {
		await testBucket?.empty();
		setWorkerEnv({ DB: testDb?.db, BACKUPS: testBucket?.bucket });
		expect(await callLoad()).toEqual({
			schema: { ok: true, version: 6 },
			backup: { status: 'none' }
		});
	});

	it("returns the newest backup's UTC date, read from its name alone", async () => {
		await testBucket?.empty();
		// Fictional objects: only their names are read.
		await testBucket?.bucket.put('backups/2099-01-01T23-59-59Z.json', '{}');
		await testBucket?.bucket.put('backups/2098-12-31T09-17-00Z.json', '{}');
		setWorkerEnv({ DB: testDb?.db, BACKUPS: testBucket?.bucket });
		expect(await callLoad()).toEqual({
			schema: { ok: true, version: 6 },
			backup: { status: 'found', date: '2099-01-01', stale: false }
		});
	});

	it("is not stale when the request's time is within 2 days of the newest backup's name", async () => {
		await testBucket?.empty();
		await testBucket?.bucket.put('backups/2099-01-01T09-17-00Z.json', '{}');
		setWorkerEnv({ DB: testDb?.db, BACKUPS: testBucket?.bucket });
		vi.useFakeTimers({ toFake: ['Date'] });
		try {
			vi.setSystemTime(new Date('2099-01-03T09:17:00Z'));
			expect(await callLoad()).toMatchObject({
				backup: { status: 'found', date: '2099-01-01', stale: false }
			});
			vi.setSystemTime(new Date('2099-01-03T09:17:01Z'));
			expect(await callLoad()).toMatchObject({ backup: { stale: true } });
		} finally {
			vi.useRealTimers();
		}
	});

	it('returns an unknown backup date, and does not throw, when the bucket binding is missing', async () => {
		setWorkerEnv({ DB: testDb?.db });
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		try {
			expect(await callLoad()).toEqual({
				schema: { ok: true, version: 6 },
				backup: { status: 'unknown' }
			});
		} finally {
			log.mockRestore();
		}
	});

	it('returns a failure, and does not throw, when the database binding is missing', async () => {
		setWorkerEnv({});
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		try {
			const result = (await callLoad()) as { schema: { ok: boolean } };
			expect(result.schema.ok).toBe(false);
		} finally {
			log.mockRestore();
		}
	});
});
