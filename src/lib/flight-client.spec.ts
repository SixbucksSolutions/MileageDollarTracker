import { describe, expect, it } from 'vitest';
import { API_VERSION } from './api.ts';
import {
	CLIENT_MESSAGES,
	createDeleteSubmitter,
	createFlight,
	createFlightSubmitter,
	createGuard,
	deleteFlight,
	toRequestBody,
	updateFlight,
	type FlightFetch,
	type WriteResult
} from './flight-client.ts';
import { parseFlightForm, type FlightFormValue } from './flight-form.ts';
import { EDITABLE_FIELDS, parseFlightJson } from './flight-json.ts';

// Every value is fictional: made-up routes on dates far in the past or the future.
const ID = '3f2b8c1e-9d4a-4e7b-8a6c-0b1d2e3f4a5b';

const value: FlightFormValue = {
	departureDate: '2199-11-30',
	origin: 'ZZA',
	destination: 'ZZB',
	flightNumber: 4321,
	cabin: 'premium_economy',
	fareClass: 'Q',
	priceCents: 123450,
	pqp: 678,
	pqf: true,
	flownMiles: 910
};

/** The form's text for the flight above, as the browser's FormData holds it. */
function formData(overrides: Record<string, string | null> = {}): FormData {
	const fields: Record<string, string | null> = {
		departureDate: '2199-11-30',
		origin: 'zza',
		destination: 'ZZB',
		flightNumber: '4321',
		cabin: 'premium_economy',
		fareClass: 'q',
		priceCents: '$1,234.50',
		pqp: '678',
		pqf: 'on',
		flownMiles: '910',
		...overrides
	};
	const form = new FormData();
	for (const [name, text] of Object.entries(fields)) if (text !== null) form.set(name, text);
	return form;
}

function problem(status: number, extra: Record<string, unknown> = {}): Response {
	return new Response(
		JSON.stringify({ type: 'about:blank', title: 'Error', status, detail: 'Detail.', ...extra }),
		{ status, headers: { 'content-type': 'application/problem+json' } }
	);
}

/** A fake `fetch` that answers every request the same way and records what it was asked. */
function fakeFetch(answer: Response | Error | (() => Promise<Response>)) {
	const calls: { input: string; init: RequestInit | undefined }[] = [];
	const fn: FlightFetch = async (input, init) => {
		calls.push({ input, init });
		if (answer instanceof Error) throw answer;
		if (typeof answer === 'function') return answer();
		return answer.clone();
	};
	return { fn, calls };
}

/** A promise that the test settles by hand, to hold a request in flight. */
function deferred<T = void>() {
	let resolve!: (v: T) => void;
	const promise = new Promise<T>((r) => (resolve = r));
	return { promise, resolve };
}

describe('toRequestBody', () => {
	it('has exactly the API’s editable fields, in its order, and nothing else', () => {
		const withExtras = { ...value, id: ID, airline: 'ZZ', currency: 'EUR' };
		expect(Object.keys(toRequestBody(withExtras))).toEqual([...EDITABLE_FIELDS]);
		expect(toRequestBody(withExtras)).toEqual(value);
	});

	it('is accepted by the API’s own JSON parser, for a flight from the form', () => {
		const parsed = parseFlightForm(formData());
		if (!parsed.ok) throw new Error('The form was refused.');
		const body: unknown = JSON.parse(JSON.stringify(toRequestBody(parsed.value)));
		expect(parseFlightJson(body)).toEqual({ ok: true, value: parsed.value });
	});

	it.each([
		['no flown miles', { flownMiles: '' }],
		['no PQF', { pqf: null }],
		['zero PQP and a price with no cents', { pqp: '0', priceCents: '12' }],
		['the lowest flight number', { flightNumber: '1' }],
		['the highest flight number', { flightNumber: '9999' }]
	])('is accepted by the API’s JSON parser with %s', (_name, overrides) => {
		const parsed = parseFlightForm(formData(overrides));
		if (!parsed.ok) throw new Error('The form was refused.');
		const body: unknown = JSON.parse(JSON.stringify(toRequestBody(parsed.value)));
		expect(parseFlightJson(body)).toEqual({ ok: true, value: parsed.value });
	});

	it('sends the price as a whole number of cents and PQF as a boolean', () => {
		const body: Record<string, unknown> = { ...toRequestBody(value) };
		expect(body.priceCents).toBe(123450);
		expect(body.pqf).toBe(true);
		expect(toRequestBody({ ...value, flownMiles: null })).toHaveProperty('flownMiles', null);
	});
});

describe('createFlight', () => {
	it('sends a POST of JSON to the flight collection at the API version', async () => {
		const { fn, calls } = fakeFetch(new Response('{}', { status: 201 }));
		await createFlight(fn, value);

		expect(calls).toHaveLength(1);
		expect(calls[0].input).toBe(`/api/${API_VERSION}/flights`);
		expect(calls[0].init?.method).toBe('POST');
		expect(calls[0].init?.headers).toEqual({
			'content-type': 'application/json',
			accept: 'application/json'
		});
		expect(JSON.parse(calls[0].init?.body as string)).toEqual(value);
	});

	it('is ok on 201', async () => {
		const { fn } = fakeFetch(new Response('{}', { status: 201 }));
		expect(await createFlight(fn, value)).toEqual({ status: 'ok' });
	});

	it('gives the server’s message for each field on a 400, and drops a key that is no field', async () => {
		const { fn } = fakeFetch(
			problem(400, {
				errors: { origin: 'Enter a three-letter airport code, such as AAA.', surprise: 'Hm.' }
			})
		);
		expect(await createFlight(fn, value)).toEqual({
			status: 'fieldErrors',
			errors: { origin: 'Enter a three-letter airport code, such as AAA.' }
		});
	});

	it('shows the server’s detail on a 400 that blames no field', async () => {
		const { fn } = fakeFetch(problem(400, { detail: 'The body is not valid JSON.' }));
		expect(await createFlight(fn, value)).toEqual({
			status: 'failed',
			message: 'The server refused the request: The body is not valid JSON.'
		});
	});

	it('fails with a message on a 400 that is not problem JSON', async () => {
		const { fn } = fakeFetch(new Response('Bad.', { status: 400 }));
		expect(await createFlight(fn, value)).toEqual({
			status: 'failed',
			message: 'The server refused the request.'
		});
	});

	it('fails with a message when problem JSON is not JSON', async () => {
		const { fn } = fakeFetch(
			new Response('{oops', {
				status: 400,
				headers: { 'content-type': 'application/problem+json' }
			})
		);
		expect(await createFlight(fn, value)).toEqual({
			status: 'failed',
			message: 'The server refused the request.'
		});
	});

	it.each([
		[404, CLIENT_MESSAGES.notServed],
		[413, CLIENT_MESSAGES.tooLarge],
		[415, CLIENT_MESSAGES.notAccepted],
		[401, CLIENT_MESSAGES.refused],
		[403, CLIENT_MESSAGES.refused],
		[500, CLIENT_MESSAGES.serverError],
		[502, CLIENT_MESSAGES.serverError],
		[503, CLIENT_MESSAGES.serverError]
	])('fails with a message on a %i', async (status, message) => {
		const { fn } = fakeFetch(problem(status));
		expect(await createFlight(fn, value)).toEqual({ status: 'failed', message });
	});

	it('fails with a message on an answer that is not problem JSON, such as an HTML page', async () => {
		const html = new Response('<html>Sign in</html>', {
			status: 200,
			headers: { 'content-type': 'text/html' }
		});
		expect(await createFlight(fakeFetch(html).fn, value)).toEqual({
			status: 'failed',
			message: CLIENT_MESSAGES.unexpected(200)
		});
		const teapot = new Response('No.', { status: 418 });
		expect(await createFlight(fakeFetch(teapot).fn, value)).toEqual({
			status: 'failed',
			message: CLIENT_MESSAGES.unexpected(418)
		});
	});

	it('does not take another success status for the write, because 201 is what the API sends', async () => {
		const { fn } = fakeFetch(new Response('{}', { status: 200 }));
		expect(await createFlight(fn, value)).toEqual({
			status: 'failed',
			message: CLIENT_MESSAGES.unexpected(200)
		});
	});

	it('fails with a message, telling the person to reload to sign in again, when fetch throws', async () => {
		const { fn } = fakeFetch(new TypeError('Failed to fetch'));
		const result = await createFlight(fn, value);
		expect(result).toEqual({ status: 'failed', message: CLIENT_MESSAGES.network });
		expect(CLIENT_MESSAGES.network).toContain('reload the page to sign in again');
	});
});

describe('updateFlight', () => {
	it('sends a PUT of JSON to the flight', async () => {
		const { fn, calls } = fakeFetch(new Response('{}', { status: 200 }));
		expect(await updateFlight(fn, ID, value)).toEqual({ status: 'ok' });

		expect(calls).toHaveLength(1);
		expect(calls[0].input).toBe(`/api/${API_VERSION}/flights/${ID}`);
		expect(calls[0].init?.method).toBe('PUT');
		expect(calls[0].init?.headers).toEqual({
			'content-type': 'application/json',
			accept: 'application/json'
		});
		expect(JSON.parse(calls[0].init?.body as string)).toEqual(value);
	});

	it('encodes the id in the path', async () => {
		const { fn, calls } = fakeFetch(new Response('{}', { status: 200 }));
		await updateFlight(fn, 'a/b?c', value);
		expect(calls[0].input).toBe(`/api/${API_VERSION}/flights/a%2Fb%3Fc`);
	});

	it('gives the server’s field errors on a 400', async () => {
		const { fn } = fakeFetch(problem(400, { errors: { priceCents: 'Enter a price.' } }));
		expect(await updateFlight(fn, ID, value)).toEqual({
			status: 'fieldErrors',
			errors: { priceCents: 'Enter a price.' }
		});
	});

	it('is not found on a 404', async () => {
		const { fn } = fakeFetch(problem(404));
		expect(await updateFlight(fn, ID, value)).toEqual({
			status: 'notFound',
			message: CLIENT_MESSAGES.gone
		});
	});

	it.each([
		[413, CLIENT_MESSAGES.tooLarge],
		[415, CLIENT_MESSAGES.notAccepted],
		[500, CLIENT_MESSAGES.serverError]
	])('fails with a message on a %i', async (status, message) => {
		const { fn } = fakeFetch(problem(status));
		expect(await updateFlight(fn, ID, value)).toEqual({ status: 'failed', message });
	});

	it('fails with a message when fetch throws', async () => {
		const { fn } = fakeFetch(new TypeError('Failed to fetch'));
		expect(await updateFlight(fn, ID, value)).toEqual({
			status: 'failed',
			message: CLIENT_MESSAGES.network
		});
	});
});

describe('deleteFlight', () => {
	it('sends a DELETE with no body to the flight', async () => {
		const { fn, calls } = fakeFetch(new Response(null, { status: 204 }));
		expect(await deleteFlight(fn, ID)).toEqual({ status: 'ok' });

		expect(calls).toHaveLength(1);
		expect(calls[0].input).toBe(`/api/${API_VERSION}/flights/${ID}`);
		expect(calls[0].init?.method).toBe('DELETE');
		expect(calls[0].init?.body).toBeUndefined();
		expect(calls[0].init?.headers).toEqual({ accept: 'application/json' });
	});

	it('is not found on a 404, with a message for the dialog', async () => {
		const { fn } = fakeFetch(problem(404));
		expect(await deleteFlight(fn, ID)).toEqual({
			status: 'notFound',
			message: CLIENT_MESSAGES.goneOnDelete
		});
	});

	it.each([
		[500, CLIENT_MESSAGES.serverError],
		[503, CLIENT_MESSAGES.serverError],
		[403, CLIENT_MESSAGES.refused]
	])('fails with a message on a %i', async (status, message) => {
		const { fn } = fakeFetch(problem(status));
		expect(await deleteFlight(fn, ID)).toEqual({ status: 'failed', message });
	});

	it('fails with a message on an answer that is not the 204 the API sends', async () => {
		const { fn } = fakeFetch(new Response('{}', { status: 200 }));
		expect(await deleteFlight(fn, ID)).toEqual({
			status: 'failed',
			message: CLIENT_MESSAGES.unexpected(200)
		});
	});

	it('fails with a message when fetch throws', async () => {
		const { fn } = fakeFetch(new TypeError('Failed to fetch'));
		expect(await deleteFlight(fn, ID)).toEqual({
			status: 'failed',
			message: CLIENT_MESSAGES.network
		});
	});
});

describe('every message', () => {
	it('starts with a capital', () => {
		const messages = [
			...Object.values(CLIENT_MESSAGES).filter((m) => typeof m === 'string'),
			CLIENT_MESSAGES.unexpected(500),
			CLIENT_MESSAGES.badRequest(undefined),
			CLIENT_MESSAGES.badRequest('Detail.')
		];
		for (const message of messages) expect(message).toMatch(/^[A-Z]/);
	});
});

describe('the guard', () => {
	it('runs one task at a time and ignores a second while one runs', async () => {
		const guard = createGuard();
		const gate = deferred();
		let runs = 0;
		const first = guard.run(async () => {
			runs++;
			await gate.promise;
			return 'first';
		});
		expect(guard.busy).toBe(true);
		expect(await guard.run(() => Promise.resolve((runs++, 'second')))).toEqual({ ran: false });
		gate.resolve();
		expect(await first).toEqual({ ran: true, value: 'first' });
		expect(runs).toBe(1);
		expect(guard.busy).toBe(false);
	});

	it('tells its listener when a task starts and ends, and runs the next task after one ends', async () => {
		const changes: boolean[] = [];
		const guard = createGuard((busy) => changes.push(busy));
		await guard.run(() => Promise.resolve(1));
		expect(await guard.run(() => Promise.resolve(2))).toEqual({ ran: true, value: 2 });
		expect(changes).toEqual([true, false, true, false]);
	});

	it('is free again after a task throws, and the throw reaches the caller', async () => {
		const changes: boolean[] = [];
		const guard = createGuard((busy) => changes.push(busy));
		await expect(guard.run(() => Promise.reject(new Error('Boom.')))).rejects.toThrow('Boom.');
		expect(guard.busy).toBe(false);
		expect(changes).toEqual([true, false]);
		expect(await guard.run(() => Promise.resolve(3))).toEqual({ ran: true, value: 3 });
	});
});

describe('the flight form’s submitter', () => {
	function submitter(
		save: (v: FlightFormValue) => Promise<WriteResult>,
		onSaved: () => Promise<void> = () => Promise.resolve()
	) {
		const busy: boolean[] = [];
		const made = createFlightSubmitter({ save, onSaved, onBusyChange: (b) => busy.push(b) });
		return { submit: (form: FormData) => made.submit(form), busy, state: made };
	}

	it('refuses a form the browser-side check refuses, and sends nothing', async () => {
		const { fn, calls } = fakeFetch(new Response('{}', { status: 201 }));
		const s = submitter((v) => createFlight(fn, v));
		const outcome = await s.submit(formData({ origin: 'ZZ', priceCents: '12.345' }));
		expect(outcome.status).toBe('invalid');
		expect(Object.keys('errors' in outcome ? outcome.errors : {}).sort()).toEqual([
			'origin',
			'priceCents'
		]);
		expect(calls).toEqual([]);
	});

	it('refuses an empty form, and sends nothing', async () => {
		const { fn, calls } = fakeFetch(new Response('{}', { status: 201 }));
		const s = submitter((v) => createFlight(fn, v));
		expect((await s.submit(new FormData())).status).toBe('invalid');
		expect(calls).toEqual([]);
	});

	it('sends the checked flight, goes on to the list and is done', async () => {
		const { fn, calls } = fakeFetch(new Response('{}', { status: 201 }));
		let saved = 0;
		const s = submitter(
			(v) => createFlight(fn, v),
			() => Promise.resolve(void saved++)
		);
		expect(await s.submit(formData())).toEqual({ status: 'done' });
		expect(saved).toBe(1);
		expect(JSON.parse(calls[0].init?.body as string)).toEqual(value);
		expect(s.busy).toEqual([true, false]);
	});

	it('does not go on to the list when the write failed', async () => {
		const { fn } = fakeFetch(problem(500));
		let saved = 0;
		const s = submitter(
			(v) => createFlight(fn, v),
			() => Promise.resolve(void saved++)
		);
		expect(await s.submit(formData())).toEqual({
			status: 'message',
			message: CLIENT_MESSAGES.serverError
		});
		expect(saved).toBe(0);
	});

	it('hands back the server’s field errors, and can submit again after them', async () => {
		let answer: Response = problem(400, { errors: { origin: 'No such airport.' } });
		const calls: unknown[] = [];
		const fn: FlightFetch = (input, init) => (
			calls.push([input, init]),
			Promise.resolve(answer.clone())
		);
		const s = submitter((v) => createFlight(fn, v));
		expect(await s.submit(formData())).toEqual({
			status: 'fieldErrors',
			errors: { origin: 'No such airport.' }
		});
		answer = new Response('{}', { status: 201 });
		expect(await s.submit(formData())).toEqual({ status: 'done' });
		expect(calls).toHaveLength(2);
	});

	it('shows a network failure, and can submit again after it', async () => {
		let fail = true;
		const calls: unknown[] = [];
		const fn: FlightFetch = (input, init) => {
			calls.push([input, init]);
			if (fail) return Promise.reject(new TypeError('Failed to fetch'));
			return Promise.resolve(new Response('{}', { status: 201 }));
		};
		const s = submitter((v) => createFlight(fn, v));
		expect(await s.submit(formData())).toEqual({
			status: 'message',
			message: CLIENT_MESSAGES.network
		});
		expect(s.state.busy).toBe(false);
		fail = false;
		expect(await s.submit(formData())).toEqual({ status: 'done' });
	});

	it('sends one request for a double submit', async () => {
		const gate = deferred<Response>();
		const { fn, calls } = fakeFetch(() => gate.promise);
		const s = submitter((v) => createFlight(fn, v));

		const first = s.submit(formData());
		const second = s.submit(formData());
		expect(await second).toEqual({ status: 'ignored' });
		expect(s.state.busy).toBe(true);
		gate.resolve(new Response('{}', { status: 201 }));
		expect(await first).toEqual({ status: 'done' });

		expect(calls).toHaveLength(1);
		expect(s.state.busy).toBe(false);
	});

	it('stays busy through the move to the list, so a click then sends nothing', async () => {
		const { fn, calls } = fakeFetch(new Response('{}', { status: 201 }));
		const navigation = deferred();
		const s = submitter(
			(v) => createFlight(fn, v),
			() => navigation.promise
		);

		const first = s.submit(formData());
		await settle();
		expect(s.state.busy).toBe(true);
		expect(await s.submit(formData())).toEqual({ status: 'ignored' });
		navigation.resolve();
		expect(await first).toEqual({ status: 'done' });

		expect(calls).toHaveLength(1);
		expect(s.state.busy).toBe(false);
	});

	it('shows a message, and is free again, when the move to the list fails', async () => {
		const { fn } = fakeFetch(new Response('{}', { status: 201 }));
		const s = submitter(
			(v) => createFlight(fn, v),
			() => Promise.reject(new Error('Navigation failed.'))
		);
		expect(await s.submit(formData())).toEqual({
			status: 'message',
			message: CLIENT_MESSAGES.saved
		});
		expect(s.state.busy).toBe(false);
	});

	it('saves an edit through updateFlight with a PUT', async () => {
		const { fn, calls } = fakeFetch(new Response('{}', { status: 200 }));
		const s = submitter((v) => updateFlight(fn, ID, v));
		expect(await s.submit(formData())).toEqual({ status: 'done' });
		expect(calls[0].init?.method).toBe('PUT');
		expect(calls[0].input).toBe(`/api/${API_VERSION}/flights/${ID}`);
	});

	it('shows a flight that is gone as a message', async () => {
		const { fn } = fakeFetch(problem(404));
		const s = submitter((v) => updateFlight(fn, ID, v));
		expect(await s.submit(formData())).toEqual({
			status: 'message',
			message: CLIENT_MESSAGES.gone
		});
	});
});

describe('the delete dialog’s submitter', () => {
	function submitter(
		remove: (id: string) => Promise<WriteResult>,
		onDeleted: () => Promise<void> = () => Promise.resolve()
	) {
		const busy: boolean[] = [];
		const made = createDeleteSubmitter({ remove, onDeleted, onBusyChange: (b) => busy.push(b) });
		return { made, busy };
	}

	it('sends the delete, refreshes the list and is done', async () => {
		const { fn, calls } = fakeFetch(new Response(null, { status: 204 }));
		let refreshed = 0;
		const s = submitter(
			(id) => deleteFlight(fn, id),
			() => Promise.resolve(void refreshed++)
		);
		expect(await s.made.submit(ID)).toEqual({ status: 'done' });
		expect(refreshed).toBe(1);
		expect(calls[0].init?.method).toBe('DELETE');
		expect(s.busy).toEqual([true, false]);
	});

	it.each([
		[404, CLIENT_MESSAGES.goneOnDelete],
		[500, CLIENT_MESSAGES.serverError]
	])('shows a message on a %i and does not refresh', async (status, message) => {
		const { fn } = fakeFetch(problem(status));
		let refreshed = 0;
		const s = submitter(
			(id) => deleteFlight(fn, id),
			() => Promise.resolve(void refreshed++)
		);
		expect(await s.made.submit(ID)).toEqual({ status: 'message', message });
		expect(refreshed).toBe(0);
		expect(s.made.busy).toBe(false);
	});

	it('shows a message when fetch throws, and can delete again after it', async () => {
		let fail = true;
		const fn: FlightFetch = () =>
			fail
				? Promise.reject(new TypeError('Failed to fetch'))
				: Promise.resolve(new Response(null, { status: 204 }));
		const s = submitter((id) => deleteFlight(fn, id));
		expect(await s.made.submit(ID)).toEqual({
			status: 'message',
			message: CLIENT_MESSAGES.network
		});
		fail = false;
		expect(await s.made.submit(ID)).toEqual({ status: 'done' });
	});

	it('sends one request for a double click', async () => {
		const gate = deferred<Response>();
		const { fn, calls } = fakeFetch(() => gate.promise);
		const s = submitter((id) => deleteFlight(fn, id));

		const first = s.made.submit(ID);
		expect(await s.made.submit(ID)).toEqual({ status: 'ignored' });
		gate.resolve(new Response(null, { status: 204 }));
		expect(await first).toEqual({ status: 'done' });
		expect(calls).toHaveLength(1);
	});

	it('stays busy until the list is refreshed', async () => {
		const { fn, calls } = fakeFetch(new Response(null, { status: 204 }));
		const refresh = deferred();
		const s = submitter(
			(id) => deleteFlight(fn, id),
			() => refresh.promise
		);
		const first = s.made.submit(ID);
		await settle();
		expect(s.made.busy).toBe(true);
		expect(await s.made.submit(ID)).toEqual({ status: 'ignored' });
		refresh.resolve();
		await first;
		expect(calls).toHaveLength(1);
	});

	it('shows a message when the list cannot be refreshed', async () => {
		const { fn } = fakeFetch(new Response(null, { status: 204 }));
		const s = submitter(
			(id) => deleteFlight(fn, id),
			() => Promise.reject(new Error('Refresh failed.'))
		);
		expect(await s.made.submit(ID)).toEqual({
			status: 'message',
			message: CLIENT_MESSAGES.deletedButStale
		});
	});
});

/** Lets the microtasks that are waiting run, so that a submit has reached its first await. */
function settle(): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, 0));
}
