import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { isHttpError } from '@sveltejs/kit';
import { setWorkerEnv } from '#lib/server/test-support/platform.ts';
import { emptyActivityFormValues } from '#lib/activity-form.ts';
import {
	createPqpActivity,
	type PqpActivity,
	type PqpActivityInput
} from '#lib/server/pqp-activity.ts';
import { startTestDb, type TestDb } from '#lib/server/test-support/miniflare-d1.ts';

// The routes are imported after the platform module, which puts the adapter's platform in place.
const listPage = await import('./+page.server.ts');
const newPage = await import('./new/+page.server.ts');
const editPage = await import('./[id]/+page.server.ts');

// Every row is fictional, on dates far in the past or the future.
const older: PqpActivityInput = {
	activityDate: '1901-03-04',
	description: 'Fictional card spend',
	pqpTenths: 1005,
	pqf: false
};
const newer: PqpActivityInput = {
	activityDate: '2099-01-01',
	description: 'Fictional partner flight',
	pqpTenths: -125,
	pqf: true
};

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

function eventFor(path: string, params: Record<string, string> = {}) {
	const url = new URL(`https://app.example.test${path}`);
	return { params, url, locals: {}, request: new Request(url) };
}

async function loadList(): Promise<{ activity: PqpActivity[] }> {
	const event = eventFor('/activity');
	return (await listPage.load(event as unknown as Parameters<typeof listPage.load>[0])) as {
		activity: PqpActivity[];
	};
}

const loadEdit = (id: string) =>
	editPage.load(
		eventFor(`/activity/${id}`, { id }) as unknown as Parameters<typeof editPage.load>[0]
	);

/** Runs a load that is expected to throw, and returns what it threw. */
async function thrown(run: () => unknown): Promise<unknown> {
	try {
		await run();
	} catch (e) {
		return e;
	}
	throw new Error('The load did not throw.');
}

describe('the activity list page', () => {
	it('is not prerendered, and exports no actions, so a POST to it is answered with 405', () => {
		expect(listPage.prerender).toBe(false);
		expect(Object.keys(listPage).sort()).toEqual(['load', 'prerender']);
		expect('actions' in listPage).toBe(false);
	});

	it('returns no rows from an empty table', async () => {
		expect((await loadList()).activity).toEqual([]);
	});

	it('returns every row, newest date first, with every field', async () => {
		const olderId = await createPqpActivity(db, older);
		const newerId = await createPqpActivity(db, newer);
		expect((await loadList()).activity).toEqual([
			{ id: newerId, ...newer },
			{ id: olderId, ...older }
		]);
	});

	it('orders rows on one date with the one added last first', async () => {
		const firstId = await createPqpActivity(db, { ...newer, description: 'Fictional first' });
		const secondId = await createPqpActivity(db, { ...newer, description: 'Fictional second' });
		expect((await loadList()).activity.map((row) => row.id)).toEqual([secondId, firstId]);
	});

	it('keys each row by its UUID, and never by the table’s integer key', async () => {
		await createPqpActivity(db, older);
		await createPqpActivity(db, newer);
		for (const row of (await loadList()).activity) {
			expect(row.id).toMatch(
				/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
			);
			expect(Object.keys(row).sort()).toEqual([
				'activityDate',
				'description',
				'id',
				'pqf',
				'pqpTenths'
			]);
		}
	});
});

describe('the add page', () => {
	it('is not prerendered, and exports no actions, so a POST to it is answered with 405', () => {
		expect(newPage.prerender).toBe(false);
		expect(Object.keys(newPage).sort()).toEqual(['load', 'prerender']);
		expect('actions' in newPage).toBe(false);
	});

	it('starts with an empty form', async () => {
		const data = (await (newPage.load as unknown as () => Promise<unknown>)()) as {
			values: unknown;
		};
		expect(data.values).toEqual(emptyActivityFormValues());
	});
});

describe('the edit page', () => {
	it('is not prerendered, and exports no actions, so a POST to it is answered with 405', () => {
		expect(editPage.prerender).toBe(false);
		expect(Object.keys(editPage).sort()).toEqual(['load', 'prerender']);
		expect('actions' in editPage).toBe(false);
	});

	it('returns the row’s text for the form', async () => {
		const id = await createPqpActivity(db, newer);
		expect(await loadEdit(id)).toEqual({
			values: {
				activityDate: '2099-01-01',
				description: 'Fictional partner flight',
				pqp: '-12.5',
				pqf: 'on'
			}
		});
		const otherId = await createPqpActivity(db, older);
		expect(await loadEdit(otherId)).toEqual({
			values: {
				activityDate: '1901-03-04',
				description: 'Fictional card spend',
				pqp: '100.5',
				pqf: ''
			}
		});
	});

	it('answers 404 for a row that is not there', async () => {
		const e = await thrown(() => loadEdit('3f2b8c1e-9d4a-4e7b-8a6c-0b1d2e3f4a5b'));
		expect(isHttpError(e) && e.status).toBe(404);
	});

	it.each(['1', '0', '-1', '1.5', 'abc', '3F2B8C1E-9D4A-4E7B-8A6C-0B1D2E3F4A5B', ''])(
		'answers 404 for the id %j, which is not a lower-case UUIDv4',
		async (id) => {
			const e = await thrown(() => loadEdit(id));
			expect(isHttpError(e) && e.status).toBe(404);
		}
	);
});
