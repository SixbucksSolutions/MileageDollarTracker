// Tests the `Idempotency-Key` header's value, and that the add forms' clients send one key on every
// attempt from a form. Every value is fictional.
import { describe, expect, it } from 'vitest';
import {
	ACTIVITY_CLIENT_MESSAGES,
	activityAdder,
	createActivity,
	createActivitySubmitter,
	deleteActivity,
	updateActivity
} from './activity-client.ts';
import type { ActivityFormValue } from './activity-form.ts';
import type { ApiFetch } from './api-client.ts';
import {
	CLIENT_MESSAGES,
	createFlight,
	createFlightSubmitter,
	deleteFlight,
	flightAdder,
	updateFlight
} from './flight-client.ts';
import type { FlightFormValue } from './flight-form.ts';
import {
	IDEMPOTENCY_KEY_HEADER,
	idempotencyKeyHeaderValue,
	newIdempotencyKey,
	parseIdempotencyKey
} from './idempotency-key.ts';

const KEY = '00000000-0000-4000-8000-0000000000a1';
const ID = '3f2b8c1e-9d4a-4e7b-8a6c-0b1d2e3f4a5b';
const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const flight: FlightFormValue = {
	departureDate: '2099-01-01',
	origin: 'SFO',
	destination: 'ORD',
	flightNumber: 1234,
	cabin: 'economy',
	fareClass: 'Y',
	priceCents: 12345,
	pqp: 500,
	pqf: true,
	flownMiles: 1846
};

const activity: ActivityFormValue = {
	activityDate: '2099-03-04',
	description: 'Fictional seat purchase',
	pqp: 12.5,
	pqf: 0,
	annualRecurring: false
};

function created(): Response {
	return new Response('{}', { status: 201, headers: { 'content-type': 'application/json' } });
}

function problem(status: number): Response {
	return new Response(JSON.stringify({ type: 'about:blank', status, detail: 'Detail.' }), {
		status,
		headers: { 'content-type': 'application/problem+json' }
	});
}

/** A fake `fetch` that gives each answer in turn, a thrown error included, and records each call. */
function fakeFetch(...answers: (Response | Error)[]) {
	const keys: (string | undefined)[] = [];
	const fn: ApiFetch = (_input, init) => {
		const headers = (init?.headers ?? {}) as Record<string, string>;
		keys.push(headers[IDEMPOTENCY_KEY_HEADER]);
		const answer = answers.shift();
		if (answer === undefined)
			return Promise.reject(new Error('The fake fetch has no more answers.'));
		if (answer instanceof Error) return Promise.reject(answer);
		return Promise.resolve(answer);
	};
	return { fn, keys };
}

const offline = () => new TypeError('Failed to fetch');

describe('the header value', () => {
	it('makes a lower-case UUIDv4, a new one each time', () => {
		const a = newIdempotencyKey();
		expect(a).toMatch(uuidV4);
		expect(newIdempotencyKey()).not.toBe(a);
	});

	it('sends a key as the draft’s Structured Field String, which the server reads back', () => {
		expect(idempotencyKeyHeaderValue(KEY)).toBe(`"${KEY}"`);
		expect(parseIdempotencyKey(idempotencyKeyHeaderValue(KEY))).toBe(KEY);
		expect(parseIdempotencyKey(KEY)).toBe(KEY);
	});

	it.each([
		['upper case', KEY.toUpperCase()],
		['version 1', '00000000-0000-1000-8000-0000000000a1'],
		['empty', ''],
		['empty quotes', '""'],
		['one quote', `"${KEY}`],
		['a quote inside', `"${KEY}""`],
		['a trailing newline', `${KEY}\n`]
	])('refuses a value that is %s', (_name, raw) => {
		expect(parseIdempotencyKey(raw)).toBeNull();
	});
});

describe('the flight add form’s save', () => {
	it('sends one key on every attempt from one form, and a new key from another form', async () => {
		const { fn, keys } = fakeFetch(offline(), offline(), created(), created());
		const save = flightAdder(fn);
		expect(await save(flight)).toEqual({ status: 'failed', message: CLIENT_MESSAGES.networkOnAdd });
		expect(await save(flight)).toEqual({ status: 'failed', message: CLIENT_MESSAGES.networkOnAdd });
		expect(await save(flight)).toEqual({ status: 'ok' });
		expect(new Set(keys).size).toBe(1);
		expect(keys[0]).toMatch(/^"[0-9a-f-]{36}"$/);
		expect(parseIdempotencyKey(keys[0] ?? '')).toMatch(uuidV4);

		await flightAdder(fn)(flight);
		expect(keys[3]).not.toBe(keys[0]);
	});

	it('sends the same key through the form’s submitter when the person retries', async () => {
		const { fn, keys } = fakeFetch(offline(), created());
		const form = new FormData();
		const submitter = createFlightSubmitter({
			parse: () => ({ ok: true, value: flight }),
			save: flightAdder(fn, KEY),
			onSaved: async () => {}
		});
		expect(await submitter.submit(form)).toEqual({
			status: 'message',
			message: CLIENT_MESSAGES.networkOnAdd
		});
		expect(await submitter.submit(form)).toEqual({ status: 'done' });
		expect(keys).toEqual([`"${KEY}"`, `"${KEY}"`]);
	});

	it('words a 422 and a 409 for a key, and leaves them unexpected without one', async () => {
		const keyed = fakeFetch(problem(422), problem(409));
		expect(await createFlight(keyed.fn, flight, KEY)).toEqual({
			status: 'failed',
			message: CLIENT_MESSAGES.keyReused
		});
		expect(await createFlight(keyed.fn, flight, KEY)).toEqual({
			status: 'failed',
			message: CLIENT_MESSAGES.addedThenDeleted
		});
		const bare = fakeFetch(problem(422), problem(409));
		for (const status of [422, 409]) {
			expect(await createFlight(bare.fn, flight)).toEqual({
				status: 'failed',
				message: CLIENT_MESSAGES.unexpected(status)
			});
		}
		expect(bare.keys).toEqual([undefined, undefined]);
	});

	it('sends no key with an edit or a delete', async () => {
		const { fn, keys } = fakeFetch(
			new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }),
			new Response(null, { status: 204 })
		);
		await updateFlight(fn, ID, flight);
		await deleteFlight(fn, ID);
		expect(keys).toEqual([undefined, undefined]);
	});
});

describe('the PQP activity add form’s save', () => {
	it('sends one key on every attempt from one form, and a new key from another form', async () => {
		const { fn, keys } = fakeFetch(offline(), created(), created());
		const save = activityAdder(fn);
		expect(await save(activity)).toEqual({
			status: 'failed',
			message: ACTIVITY_CLIENT_MESSAGES.networkOnAdd
		});
		expect(await save(activity)).toEqual({ status: 'ok' });
		expect(keys[0]).toBe(keys[1]);
		expect(parseIdempotencyKey(keys[0] ?? '')).toMatch(uuidV4);

		await activityAdder(fn)(activity);
		expect(keys[2]).not.toBe(keys[0]);
	});

	it('sends the same key through the form’s submitter when the person retries', async () => {
		const { fn, keys } = fakeFetch(offline(), created());
		const submitter = createActivitySubmitter({
			parse: () => ({ ok: true, value: activity }),
			save: activityAdder(fn, KEY),
			onSaved: async () => {}
		});
		await submitter.submit(new FormData());
		expect(await submitter.submit(new FormData())).toEqual({ status: 'done' });
		expect(keys).toEqual([`"${KEY}"`, `"${KEY}"`]);
	});

	it('words a 422 and a 409 for a key', async () => {
		const { fn } = fakeFetch(problem(422), problem(409));
		expect(await createActivity(fn, activity, KEY)).toEqual({
			status: 'failed',
			message: ACTIVITY_CLIENT_MESSAGES.keyReused
		});
		expect(await createActivity(fn, activity, KEY)).toEqual({
			status: 'failed',
			message: ACTIVITY_CLIENT_MESSAGES.addedThenDeleted
		});
	});

	it('sends no key with an edit or a delete', async () => {
		const { fn, keys } = fakeFetch(
			new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }),
			new Response(null, { status: 204 })
		);
		await updateActivity(fn, ID, activity);
		await deleteActivity(fn, ID);
		expect(keys).toEqual([undefined, undefined]);
	});
});
