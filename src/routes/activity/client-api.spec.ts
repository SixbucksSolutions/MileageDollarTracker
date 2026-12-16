// The activity pages' client against the API's own handlers: a fake `fetch` that hands each request
// to the route that serves it, over a test database. It shows that what the client sends is what the
// API accepts, and that what the API answers is what the client reads.
import { render } from 'svelte/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { setWorkerEnv } from '#lib/server/test-support/platform.ts';
import {
	createActivity,
	deleteActivity,
	updateActivity,
	type ActivityFetch
} from '#lib/activity-client.ts';
import { activityToFormValues } from '#lib/activity-display.ts';
import { parseActivityForm } from '#lib/activity-form.ts';
import { readActivity } from '#lib/activity-reads.ts';
import { API_VERSION, pqpActivityPath } from '#lib/api.ts';
import ActivityForm from '#lib/components/ActivityForm.svelte';
import {
	createPqpActivity,
	getPqpActivity,
	listPqpActivity,
	type PqpActivityInput
} from '#lib/server/pqp-activity.ts';
import { apiEvent } from '#lib/server/test-support/api-request.ts';
import { startTestDb, type TestDb } from '#lib/server/test-support/miniflare-d1.ts';

// The routes are imported after the platform module, which puts the adapter's platform in place.
// They are found by `API_VERSION`, so that this file does not spell out the date.
const routes = import.meta.glob<Record<string, unknown>>('../api/*/pqp-activity/**/+server.ts');
const collection = await routes[`../api/${API_VERSION}/pqp-activity/+server.ts`]();
const member = await routes[`../api/${API_VERSION}/pqp-activity/[id]/+server.ts`]();

// Every value is fictional: made-up rows on dates far in the future.
const stored: PqpActivityInput = {
	activityDate: '2099-01-01',
	description: 'Fictional seat purchase',
	pqpTenths: 125,
	pqf: false,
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

/** A `fetch` that answers from the API's handlers, as the Worker would route the request. */
const apiFetch: ActivityFetch = async (input, init = {}) => {
	const method = init.method ?? 'GET';
	const headers = Object.fromEntries(new Headers(init.headers));
	const call = { method, headers, body: init.body ?? undefined };
	const prefix = pqpActivityPath();
	if (input === prefix) {
		const handler = collection[method] as (e: unknown) => Promise<Response>;
		return handler(apiEvent(input, call));
	}
	const id = decodeURIComponent(input.slice(prefix.length + 1));
	const handler = member[method] as (e: unknown) => Promise<Response>;
	return handler(apiEvent(input, { ...call, params: { id } }));
};

function parsed(overrides: Record<string, string | null> = {}) {
	const fields: Record<string, string | null> = {
		activityDate: '2099-03-04',
		description: 'Fictional partner flight',
		pqp: '1,250.5',
		pqf: 'on',
		annualRecurring: null,
		...overrides
	};
	const form = new FormData();
	for (const [name, text] of Object.entries(fields)) if (text !== null) form.set(name, text);
	const result = parseActivityForm(form);
	if (!result.ok) throw new Error('The form was refused.');
	return result.value;
}

describe('the activity pages’ client against the API', () => {
	it('adds a row with a POST that the API accepts, and the PQP is saved in tenths', async () => {
		expect(await createActivity(apiFetch, parsed())).toEqual({ status: 'ok' });
		expect((await listPqpActivity(db)).map((row) => ({ ...row, id: undefined }))).toEqual([
			{
				id: undefined,
				activityDate: '2099-03-04',
				description: 'Fictional partner flight',
				pqpTenths: 12505,
				pqf: true,
				annualRecurring: false
			}
		]);
	});

	it('adds a row with no PQF and a negative PQP', async () => {
		expect(await createActivity(apiFetch, parsed({ pqf: null, pqp: '-12.5' }))).toEqual({
			status: 'ok'
		});
		expect(await listPqpActivity(db)).toMatchObject([
			{ pqpTenths: -125, pqf: false, annualRecurring: false }
		]);
	});

	it('shows the API’s own field message for a PQP of 0 that got past the form', async () => {
		const value = { ...parsed(), pqp: 0 };
		const result = await createActivity(apiFetch, value);
		expect(result.status).toBe('fieldErrors');
		expect(result).toMatchObject({ errors: { pqp: 'Enter a PQP other than 0.' } });
		expect(await listPqpActivity(db)).toEqual([]);
	});

	it('edits a row with a PUT, replacing every field', async () => {
		const id = await createPqpActivity(db, stored);
		expect(await updateActivity(apiFetch, id, parsed({ pqf: null }))).toEqual({ status: 'ok' });
		expect(await getPqpActivity(db, id)).toEqual({
			id,
			activityDate: '2099-03-04',
			description: 'Fictional partner flight',
			pqpTenths: 12505,
			pqf: false,
			annualRecurring: false
		});
	});

	it.each([true, false])(
		'edits a row through the edit form and keeps its annual recurring mark: %s',
		async (annualRecurring) => {
			const id = await createPqpActivity(db, { ...stored, annualRecurring });
			// What the edit page does: the load reads the row, and the form shows its text.
			const values = activityToFormValues(await readActivity(apiFetch, id));
			const html = render(ActivityForm, {
				props: { values, submitLabel: 'Save changes', save: () => Promise.reject(new Error()) }
			}).body;
			// The fields the browser would send: each input of the form, a checkbox only when checked.
			const fields: Record<string, string> = {};
			for (const [tag] of html.matchAll(/<input\b[^>]*>/g)) {
				const attribute = (name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
				if (attribute('type') === 'checkbox' && !/\schecked\b/.test(tag)) continue;
				fields[attribute('name') ?? ''] = attribute('value') ?? 'on';
			}
			const edited = parsed({ pqf: null, ...fields, description: 'Fictional edited row' });
			expect(await updateActivity(apiFetch, id, edited)).toEqual({ status: 'ok' });
			expect(await getPqpActivity(db, id)).toEqual({
				...stored,
				id,
				description: 'Fictional edited row',
				annualRecurring
			});
		}
	);

	it('says the row is gone when it is edited or deleted after it was deleted elsewhere', async () => {
		const id = await createPqpActivity(db, stored);
		expect(await deleteActivity(apiFetch, id)).toEqual({ status: 'ok' });
		expect(await listPqpActivity(db)).toEqual([]);
		expect(await updateActivity(apiFetch, id, parsed())).toMatchObject({ status: 'notFound' });
		expect(await deleteActivity(apiFetch, id)).toMatchObject({ status: 'notFound' });
	});

	it('deletes one row and leaves the others', async () => {
		const keepId = await createPqpActivity(db, { ...stored, description: 'Fictional kept' });
		const goneId = await createPqpActivity(db, stored);
		expect(await deleteActivity(apiFetch, goneId)).toEqual({ status: 'ok' });
		expect((await listPqpActivity(db)).map((row) => row.id)).toEqual([keepId]);
	});
});
