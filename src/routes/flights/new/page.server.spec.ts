import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { setWorkerEnv } from '#lib/server/test-support/platform.ts';
import { isActionFailure, isRedirect } from '@sveltejs/kit';
import { emptyFlightFormValues } from '#lib/flight-form.ts';
import { listFlights } from '#lib/server/flights.ts';
import { startTestDb, type TestDb } from '#lib/server/test-support/miniflare-d1.ts';

// Every value is fictional: made-up routes on dates far in the past or the future.
const validFields: Record<string, string> = {
	departureDate: '2199-11-30',
	origin: 'zza',
	destination: 'ZZB',
	flightNumber: '4321',
	cabin: 'premium_economy',
	fareClass: 'q',
	priceCents: '$1,234.50',
	// The form has no currency field, so the server ignores one that a request carries.
	currency: 'EUR',
	pqp: '678',
	pqf: 'on',
	flownMiles: '910'
};

let testDb: TestDb | undefined;

beforeAll(async () => {
	testDb = await startTestDb();
	setWorkerEnv({ DB: testDb.db });
});

beforeEach(async () => {
	await testDb?.reset();
});

afterAll(async () => {
	setWorkerEnv({});
	await testDb?.dispose();
});

/** Calls the default action with a form post, as SvelteKit would after routing the request. */
async function post(fields: Record<string, string>): Promise<unknown> {
	const { actions } = await import('./+page.server.ts');
	const body = new FormData();
	for (const [name, value] of Object.entries(fields)) body.set(name, value);
	const event = {
		request: new Request('https://app.example.test/flights/new', { method: 'POST', body }),
		url: new URL('https://app.example.test/flights/new'),
		params: {},
		locals: {}
	};
	const action = actions.default as (e: unknown) => Promise<unknown>;
	return action(event);
}

describe('the add-flight page', () => {
	it('is not prerendered', async () => {
		const { prerender } = await import('./+page.server.ts');
		expect(prerender).toBe(false);
	});

	it('starts with an empty form', async () => {
		const { load } = await import('./+page.server.ts');
		const data = (await (load as unknown as () => Promise<unknown>)()) as { values: unknown };
		expect(data.values).toEqual(emptyFlightFormValues());
	});

	it('saves a valid flight and redirects to the list with a 303', async () => {
		let thrown: unknown;
		try {
			await post(validFields);
		} catch (error) {
			thrown = error;
		}

		expect(isRedirect(thrown)).toBe(true);
		expect(thrown).toMatchObject({ status: 303, location: '/flights' });

		const saved = (await listFlights(testDb!.db)).map(({ id, ...fields }) => {
			expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
			return fields;
		});
		expect(saved).toEqual([
			{
				airline: 'UA',
				departureDate: '2199-11-30',
				origin: 'ZZA',
				destination: 'ZZB',
				flightNumber: 4321,
				cabin: 'premium_economy',
				fareClass: 'Q',
				priceCents: 123450,
				currency: 'USD',
				pqp: 678,
				pqf: true,
				flownMiles: 910
			}
		]);
	});

	it('writes UA whatever airline fields the request carries', async () => {
		await expect(
			post({ ...validFields, operatingCarrier: 'ZZ', marketingCarrier: 'ZZ', airline: 'ZZ' })
		).rejects.toMatchObject({ status: 303 });
		const rows = await testDb!.db
			.prepare('SELECT operating_carrier, marketing_carrier FROM flights')
			.all();
		expect(rows.results).toEqual([{ operating_carrier: 'UA', marketing_carrier: 'UA' }]);
	});

	it('writes USD whatever currency the request carries', async () => {
		await expect(post({ ...validFields, currency: 'GBP' })).rejects.toMatchObject({ status: 303 });
		const rows = await testDb!.db.prepare('SELECT currency FROM flights').all();
		expect(rows.results).toEqual([{ currency: 'USD' }]);
	});

	it('refuses a missing flight number and saves nothing', async () => {
		const withoutNumber = { ...validFields };
		delete withoutNumber.flightNumber;
		const result = await post(withoutNumber);

		expect(isActionFailure(result)).toBe(true);
		const { data } = result as { data: { errors: Record<string, string> } };
		expect(Object.keys(data.errors)).toEqual(['flightNumber']);
		expect(await listFlights(testDb!.db)).toEqual([]);
	});

	it('returns a 400 failure with the errors and the submitted values, and saves nothing', async () => {
		const submitted = { ...validFields, origin: 'ZZ', priceCents: '12.345', flownMiles: '0' };

		const result = await post(submitted);

		expect(isActionFailure(result)).toBe(true);
		expect(result).toMatchObject({ status: 400 });
		const { data } = result as {
			data: { errors: Record<string, string>; values: Record<string, string> };
		};
		expect(Object.keys(data.errors).sort()).toEqual(['flownMiles', 'origin', 'priceCents']);
		// The form has no currency field, so the values it hands back leave the currency out.
		expect(data.values).toEqual({ ...submitted, currency: undefined });

		expect(await listFlights(testDb!.db)).toEqual([]);
	});

	it('returns a 400 failure for an empty submission', async () => {
		const result = await post({});

		expect(isActionFailure(result)).toBe(true);
		expect(result).toMatchObject({ status: 400 });
		expect(await listFlights(testDb!.db)).toEqual([]);
	});
});
