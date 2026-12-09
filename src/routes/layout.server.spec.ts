import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { setWorkerEnv } from '#lib/server/test-support/platform.ts';
import { startTestDb, type TestDb } from '#lib/server/test-support/miniflare-d1.ts';

let testDb: TestDb | undefined;

beforeAll(async () => {
	testDb = await startTestDb();
});

afterAll(async () => {
	setWorkerEnv({});
	await testDb?.dispose();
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
		setWorkerEnv({ DB: testDb?.db });
		expect(await callLoad()).toEqual({ schema: { ok: true, version: 4 } });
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
