import { afterEach, describe, expect, it, vi } from 'vitest';
import { readSchemaVersion } from './schema-version.ts';

function stubDb(first: () => Promise<unknown>): D1Database {
	return { prepare: () => ({ first }) } as unknown as D1Database;
}

afterEach(() => {
	vi.restoreAllMocks();
});

describe('readSchemaVersion', () => {
	it('returns the version', async () => {
		const db = stubDb(() => Promise.resolve({ version: 3 }));
		expect(await readSchemaVersion(db)).toEqual({ ok: true, version: 3 });
	});

	it('reports a missing binding', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		expect(await readSchemaVersion(undefined)).toMatchObject({ ok: false });
	});

	it('reports an empty table', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		expect(await readSchemaVersion(stubDb(() => Promise.resolve(null)))).toMatchObject({
			ok: false
		});
	});

	it('logs the error and returns a generic message when the read fails', async () => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		const failure = new Error('no such table: schema_version');
		const result = await readSchemaVersion(stubDb(() => Promise.reject(failure)));
		expect(result).toMatchObject({ ok: false });
		expect(JSON.stringify(result)).not.toContain('schema_version');
		expect(log).toHaveBeenCalledWith(expect.any(String), failure);
	});
});
