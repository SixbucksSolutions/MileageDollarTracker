// The activity pages' universal loads, run against the real API handlers and a test database, so
// that what each page draws is checked against what the pages drew from the stored rows before
// they read the API.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { isHttpError } from '@sveltejs/kit';
import { setWorkerEnv } from '#lib/server/test-support/platform.ts';
import { apiEvent } from '#lib/server/test-support/api-request.ts';
import { emptyActivityFormValues } from '#lib/activity-form.ts';
import { formatPqp } from '#lib/activity-display.ts';
import { pqpActivityItemPath, pqpActivityPath } from '#lib/api.ts';
import {
	createPqpActivity,
	type PqpActivity,
	type PqpActivityInput
} from '#lib/server/pqp-activity.ts';
import { startTestDb, type TestDb } from '#lib/server/test-support/miniflare-d1.ts';

// The routes are imported after the platform module, which puts the adapter's platform in place.
const listPage = await import('./+page.ts');
const newPage = await import('./new/+page.ts');
const editPage = await import('./[id]/+page.ts');
const collection = await import('../api/2026-12-19/pqp-activity/+server.ts');
const item = await import('../api/2026-12-19/pqp-activity/[id]/+server.ts');

// Every row is fictional, on dates far in the past or the future.
const older: PqpActivityInput = {
	activityDate: '1901-03-04',
	description: 'Fictional card spend',
	pqpTenths: 1005,
	pqf: false,
	annualRecurring: false
};
const newer: PqpActivityInput = {
	activityDate: '2099-01-01',
	description: 'Fictional partner flight',
	pqpTenths: -125,
	pqf: true,
	annualRecurring: false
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

/** A `fetch` that sends a request to the real API handler for its path, as the browser would. */
async function apiFetch(path: string, init?: RequestInit): Promise<Response> {
	expect(init?.method).toBe('GET');
	if (path === pqpActivityPath()) {
		return collection.GET(apiEvent(path) as unknown as Parameters<typeof collection.GET>[0]);
	}
	const id = decodeURIComponent(path.slice(`${pqpActivityPath()}/`.length));
	expect(path).toBe(pqpActivityItemPath(id));
	return item.GET(apiEvent(path, { params: { id } }) as unknown as Parameters<typeof item.GET>[0]);
}

async function loadList(): Promise<{ activity: PqpActivity[] }> {
	const event = { fetch: apiFetch, params: {}, url: new URL('https://app.example.test/activity') };
	return (await listPage.load(event as unknown as Parameters<typeof listPage.load>[0])) as {
		activity: PqpActivity[];
	};
}

const loadEdit = async (id: string): Promise<{ values: Record<string, string> }> =>
	(await editPage.load({
		fetch: apiFetch,
		params: { id },
		url: new URL(`https://app.example.test/activity/${id}`)
	} as unknown as Parameters<typeof editPage.load>[0])) as { values: Record<string, string> };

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

	it('returns every row, newest date first, with every field as the stored row had it', async () => {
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

	it('draws the same PQP text as the stored tenths for awkward values', async () => {
		const tenths = [1, -125, 12505, 9999999, -3, 2500, -10000000];
		for (const pqpTenths of tenths) {
			await createPqpActivity(db, { ...older, pqpTenths, description: `Fictional ${pqpTenths}` });
		}
		const rows = (await loadList()).activity;
		expect(rows.map((row) => row.pqpTenths).sort((a, b) => a - b)).toEqual(
			[...tenths].sort((a, b) => a - b)
		);
		expect(rows.map((row) => formatPqp(row.pqpTenths)).sort()).toEqual(
			tenths.map((t) => formatPqp(t)).sort()
		);
	});

	it('keys each row by its UUID, and gives only the fields the page reads', async () => {
		await createPqpActivity(db, older);
		await createPqpActivity(db, newer);
		for (const row of (await loadList()).activity) {
			expect(row.id).toMatch(
				/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
			);
			expect(Object.keys(row).sort()).toEqual([
				'activityDate',
				'annualRecurring',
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

	it('starts with an empty form, and reads nothing from the API', async () => {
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
				pqf: 'on',
				annualRecurring: ''
			}
		});
		const marked = await createPqpActivity(db, { ...newer, annualRecurring: true });
		expect(await loadEdit(marked)).toMatchObject({ values: { annualRecurring: 'on' } });
		const otherId = await createPqpActivity(db, older);
		expect(await loadEdit(otherId)).toEqual({
			values: {
				activityDate: '1901-03-04',
				description: 'Fictional card spend',
				pqp: '100.5',
				pqf: '',
				annualRecurring: ''
			}
		});
	});

	it('shows the same text as before for awkward values', async () => {
		const expected: [number, string][] = [
			[1, '0.1'],
			[-125, '-12.5'],
			[12505, '1250.5'],
			[9999999, '999999.9'],
			[-3, '-0.3']
		];
		for (const [pqpTenths, text] of expected) {
			const id = await createPqpActivity(db, { ...older, pqpTenths });
			expect((await loadEdit(id)).values.pqp).toBe(text);
		}
	});

	it('answers 404 with the same message for a row that is not there', async () => {
		const e = await thrown(() => loadEdit('3f2b8c1e-9d4a-4e7b-8a6c-0b1d2e3f4a5b'));
		expect(isHttpError(e) && e.status).toBe(404);
		expect(isHttpError(e) && e.body.message).toBe('PQP activity not found.');
	});

	// An empty id is not listed: `/activity/` matches the list route, so the edit load never gets it.
	it.each(['1', '0', '-1', '1.5', 'abc', '3F2B8C1E-9D4A-4E7B-8A6C-0B1D2E3F4A5B', 'a b'])(
		'answers 404 for the id %j, which is not a lower-case UUIDv4',
		async (id) => {
			const e = await thrown(() => loadEdit(id));
			expect(isHttpError(e) && e.status).toBe(404);
			expect(isHttpError(e) && e.body.message).toBe('PQP activity not found.');
		}
	);
});
