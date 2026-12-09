import { describe, expect, it } from 'vitest';
import { readSchemaVersion } from './schema-version.ts';

function stubDb(first: () => Promise<unknown>): D1Database {
	return {
		prepare: () => ({ first })
	} as unknown as D1Database;
}

describe('readSchemaVersion', () => {
	it('returns the version and when it was applied', async () => {
		const db = stubDb(() => Promise.resolve({ version: 3, applied_at: '2030-01-02 03:04:05' }));
		expect(await readSchemaVersion(db)).toEqual({
			ok: true,
			version: 3,
			appliedAt: '2030-01-02 03:04:05'
		});
	});

	it('asks for the newest version', async () => {
		let sql = '';
		const db = {
			prepare: (query: string) => {
				sql = query;
				return { first: () => Promise.resolve(null) };
			}
		} as unknown as D1Database;
		await readSchemaVersion(db);
		expect(sql).toContain('ORDER BY version DESC LIMIT 1');
	});

	it('reports a missing binding', async () => {
		const result = await readSchemaVersion(undefined);
		expect(result).toEqual({ ok: false, message: 'The D1 binding DB is missing.' });
	});

	it('reports an empty table', async () => {
		const result = await readSchemaVersion(stubDb(() => Promise.resolve(null)));
		expect(result.ok).toBe(false);
	});

	it('reports a missing table without throwing', async () => {
		const result = await readSchemaVersion(
			stubDb(() => Promise.reject(new Error('no such table: schema_version')))
		);
		expect(result).toMatchObject({ ok: false });
		expect(result.ok === false && result.message).toContain('npm run db:migrate:local');
	});
});
