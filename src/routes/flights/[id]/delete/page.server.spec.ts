import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import { setWorkerEnv } from '#lib/server/test-support/platform.ts';
import { isHttpError, isRedirect } from '@sveltejs/kit';
import { createFlight, getFlight, type FlightInput } from '#lib/server/flights.ts';
import { startTestDb, type TestDb } from '#lib/server/test-support/miniflare-d1.ts';
import Page from './+page.svelte';

// The routes are imported after the platform module, which puts the adapter's platform in place.
const { load } = await import('./+page.server.ts');
const { actions: editActions } = await import('../+page.server.ts');

// Every value is fictional: made-up routes on dates far in the past or the future.
const sample: FlightInput = {
	departureDate: '2199-11-30',
	origin: 'ZZA',
	destination: 'ZZB',
	flightNumber: 4321,
	cabin: 'premium_economy',
	fareClass: 'Q',
	priceCents: 12345,
	pqp: 678,
	pqf: true,
	flownMiles: 910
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

type ActionEvent = Parameters<typeof editActions.delete>[0];

const runLoad = (id: string) =>
	load({ params: { id }, url: new URL(`https://app.example.test/flights/${id}/delete`) } as never);

/** Runs a handler that is expected to throw, and returns what it threw. */
async function thrown(run: () => unknown): Promise<unknown> {
	try {
		await run();
	} catch (e) {
		return e;
	}
	throw new Error('The handler did not throw.');
}

async function expectNotFound(run: () => unknown) {
	const e = await thrown(run);
	expect(isHttpError(e)).toBe(true);
	expect(isHttpError(e) && e.status).toBe(404);
}

const badIds = ['1.5', '0', '-1', 'abc', '1e3', '01', '+1', ' 1', '1 ', '', '9007199254740992'];

describe('load', () => {
	it('returns the saved flight', async () => {
		const id = await createFlight(db, sample);
		const data = (await runLoad(String(id))) as { flight: unknown };
		expect(data.flight).toEqual({ id, airline: 'UA', currency: 'USD', ...sample });
	});

	it.each(badIds)('answers 404 to the id %j', async (id) => {
		await createFlight(db, sample);
		await expectNotFound(() => runLoad(id));
	});

	it('answers 404 to an id that is not saved, and to a flight that was deleted', async () => {
		await expectNotFound(() => runLoad('999'));
		const id = await createFlight(db, sample);
		await db.prepare('DELETE FROM flights WHERE id = ?').bind(id).run();
		await expectNotFound(() => runLoad(String(id)));
	});
});

/** The page rendered for a flight, without Svelte's scoped-style classes. */
function html(flight: Awaited<ReturnType<typeof getFlight>>): string {
	const props = { data: { flight }, params: { id: String(flight?.id) }, form: null };
	const body = render(Page, { props: props as never }).body;
	return body.replace(/ class="svelte-[a-z0-9]+"/g, '').replace(/ svelte-[a-z0-9]+"/g, '"');
}

/** The fields of the page's form, as the browser would post them. */
function formFields(body: string): { action: string; fields: Record<string, string> } {
	const form = /<form\b([^>]*)>([\s\S]*?)<\/form>/.exec(body);
	expect(form).not.toBeNull();
	const action = /\baction="([^"]*)"/.exec(form?.[1] ?? '')?.[1] ?? '';
	const fields: Record<string, string> = {};
	for (const input of (form?.[2] ?? '').matchAll(/<input\b[^>]*>/g)) {
		const name = /\bname="([^"]*)"/.exec(input[0])?.[1];
		const value = /\bvalue="([^"]*)"/.exec(input[0])?.[1] ?? '';
		if (name !== undefined) fields[name] = value;
	}
	return { action, fields };
}

describe('the confirmation page', () => {
	it('names the flight: date, route, airline and flight number', async () => {
		const id = await createFlight(db, sample);
		const body = html(await getFlight(db, id));
		expect(body).toContain('<dd>2199-11-30</dd>');
		expect(body).toMatch(/<dd>ZZA to ZZB<\/dd>/);
		expect(body).toContain('<dd>UA</dd>');
		expect(body).toContain('<dd>4321</dd>');
	});

	it('shows a dash for a flight with no number', async () => {
		const id = await createFlight(db, { ...sample, flightNumber: null });
		expect(html(await getFlight(db, id))).toContain('<dd>—</dd>');
	});

	it('has a form that posts confirm=yes to the edit route’s delete action', async () => {
		const id = await createFlight(db, sample);
		const { action, fields } = formFields(html(await getFlight(db, id)));
		const resolved = new URL(action, `https://app.example.test/flights/${id}/delete`);
		expect(resolved.pathname + resolved.search).toBe(`/flights/${id}?/delete`);
		expect(fields).toEqual({ confirm: 'yes' });
		expect(html(await getFlight(db, id))).toMatch(/<form method="POST"/);
	});

	it('has a Delete button and a Cancel link back to the list', async () => {
		const id = await createFlight(db, sample);
		const body = html(await getFlight(db, id));
		expect(body).toMatch(
			/<button type="submit" class="delete">(<!---->)?Delete(<!---->)?<\/button>/
		);
		expect(body).toMatch(/<a href="\/flights">Cancel<\/a>/);
	});

	it('posts through the existing delete action, which deletes the flight and redirects 303', async () => {
		const id = await createFlight(db, sample);
		const other = await createFlight(db, { ...sample, origin: 'ZZE' });
		const { action, fields } = formFields(html(await getFlight(db, id)));
		// Production renders a relative action, which the browser resolves against the page's URL.
		const url = new URL(action, `https://app.example.test/flights/${id}/delete`);
		expect(url.pathname + url.search).toBe(`/flights/${id}?/delete`);
		const body = new FormData();
		for (const [name, value] of Object.entries(fields)) body.set(name, value);
		const event = {
			params: { id: String(id) },
			url,
			locals: {},
			request: new Request(url, { method: 'POST', body })
		};
		const e = await thrown(() => editActions.delete(event as unknown as ActionEvent));
		expect(isRedirect(e) && e.status).toBe(303);
		expect(isRedirect(e) && e.location).toBe('/flights');
		expect(await getFlight(db, id)).toBeNull();
		expect(await getFlight(db, other)).not.toBeNull();
	});
});
