import { describe, expect, it } from 'vitest';
import { API_VERSION, UNSERVED_VERSION_TYPE } from './api.ts';
import {
	CLIENT_MESSAGES,
	createDeleteSubmitter,
	createFlight,
	createFlightSubmitter,
	createGuard,
	deleteFlight,
	handleDeleteClick,
	handleFlightSubmit,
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
	origin: 'ORD',
	destination: 'DEN',
	flightNumber: 4321,
	cabin: 'premium_economy',
	fareClass: 'Q',
	priceCents: 123450,
	pqp: 678,
	pqf: true,
	flownMiles: 910
};

/** What the API is sent for `value`: every field but the flown miles, which it works out (card #181). */
const { flownMiles: _miles, ...sentValue } = value;
void _miles;

/** The form's text for the flight above, as the browser's FormData holds it. */
function formData(overrides: Record<string, string | null> = {}): FormData {
	const fields: Record<string, string | null> = {
		departureDate: '2199-11-30',
		origin: 'ord',
		destination: 'DEN',
		flightNumber: '4321',
		cabin: 'premium_economy',
		fareClass: 'q',
		priceCents: '$1,234.50',
		pqp: '678',
		pqf: 'on',
		...overrides
	};
	const form = new FormData();
	for (const [name, text] of Object.entries(fields)) if (text !== null) form.set(name, text);
	return form;
}

/** The answer the API sends for a write that was made: JSON with a status such as 201 or 200. */
function jsonAnswer(status: number): Response {
	return new Response('{}', { status, headers: { 'content-type': 'application/json' } });
}

/** An answer with its `type`, `redirected` or both set, as a browser sets them. */
function answerWith(
	response: Response,
	props: { type?: string; redirected?: boolean }
): () => Promise<Response> {
	for (const [name, value] of Object.entries(props)) {
		Object.defineProperty(response, name, { value });
	}
	// A function, because the fake `fetch` clones a plain answer, and a clone has none of this.
	return () => Promise.resolve(response);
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
		expect(toRequestBody(withExtras)).toEqual(sentValue);
	});

	it('is accepted by the API’s own JSON parser, for a flight from the form', () => {
		const parsed = parseFlightForm(formData());
		if (!parsed.ok) throw new Error('The form was refused.');
		const body: unknown = JSON.parse(JSON.stringify(toRequestBody(parsed.value)));
		expect(parseFlightJson(body)).toEqual({
			ok: true,
			value: { ...parsed.value, flownMiles: null }
		});
	});

	it.each([
		['no PQF', { pqf: null }],
		['zero PQP and a price with no cents', { pqp: '0', priceCents: '12' }],
		['the lowest flight number', { flightNumber: '1' }],
		['the highest flight number', { flightNumber: '9999' }],
		['no cabin, fare class or price', { cabin: '', fareClass: '', priceCents: '' }]
	])('is accepted by the API’s JSON parser with %s', (_name, overrides) => {
		const parsed = parseFlightForm(formData(overrides));
		if (!parsed.ok) throw new Error('The form was refused.');
		const body: unknown = JSON.parse(JSON.stringify(toRequestBody(parsed.value)));
		expect(parseFlightJson(body)).toEqual({
			ok: true,
			value: { ...parsed.value, flownMiles: null }
		});
	});

	it('sends the price as a whole number of cents, PQF as a boolean and no flown miles', () => {
		const body: Record<string, unknown> = { ...toRequestBody(value) };
		expect(body.priceCents).toBe(123450);
		expect(body.pqf).toBe(true);
		expect(body).not.toHaveProperty('flownMiles');
	});

	it('sends an unknown cabin, fare class and price as null', () => {
		const unknown = { ...value, cabin: null, fareClass: null, priceCents: null };
		expect(JSON.parse(JSON.stringify(toRequestBody(unknown)))).toMatchObject({
			cabin: null,
			fareClass: null,
			priceCents: null
		});
	});
});

describe('createFlight', () => {
	it('sends a POST of JSON to the flight collection at the API version', async () => {
		const { fn, calls } = fakeFetch(jsonAnswer(201));
		await createFlight(fn, value);

		expect(calls).toHaveLength(1);
		expect(calls[0].input).toBe(`/api/${API_VERSION}/flights`);
		expect(calls[0].init?.method).toBe('POST');
		expect(calls[0].init?.headers).toEqual({
			'content-type': 'application/json',
			accept: 'application/json'
		});
		expect(calls[0].init?.redirect).toBe('manual');
		expect(JSON.parse(calls[0].init?.body as string)).toEqual(sentValue);
	});

	it('is ok on 201', async () => {
		const { fn } = fakeFetch(jsonAnswer(201));
		expect(await createFlight(fn, value)).toEqual({ status: 'ok' });
	});

	it('gives the server’s message for each field on a 400, and drops a key that is no field', async () => {
		const { fn } = fakeFetch(
			problem(400, {
				errors: { origin: 'Enter a three-letter airport code, such as ORD.', surprise: 'Hm.' }
			})
		);
		expect(await createFlight(fn, value)).toEqual({
			status: 'fieldErrors',
			errors: { origin: 'Enter a three-letter airport code, such as ORD.' }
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
		const { fn } = fakeFetch(jsonAnswer(200));
		expect(await createFlight(fn, value)).toEqual({
			status: 'failed',
			message: CLIENT_MESSAGES.unexpected(200)
		});
	});

	it('does not take a 201 that is not JSON, such as an HTML page, for a save', async () => {
		const html = new Response('<html>Sign in</html>', {
			status: 201,
			headers: { 'content-type': 'text/html' }
		});
		expect(await createFlight(fakeFetch(html).fn, value)).toEqual({
			status: 'failed',
			message: CLIENT_MESSAGES.unexpected(201)
		});
		const none = new Response('{}', { status: 201 });
		expect(await createFlight(fakeFetch(none).fn, value)).toMatchObject({ status: 'failed' });
	});

	it('does not take an answer that followed a redirect for a save', async () => {
		const answer = answerWith(jsonAnswer(201), { redirected: true });
		expect(await createFlight(fakeFetch(answer).fn, value)).toEqual({
			status: 'failed',
			message: CLIENT_MESSAGES.unexpected(201)
		});
	});

	it('says to reload the page to sign in again when the answer is a redirect it did not follow', async () => {
		const answer = answerWith(new Response(null, { status: 200 }), { type: 'opaqueredirect' });
		expect(await createFlight(fakeFetch(answer).fn, value)).toEqual({
			status: 'failed',
			message: CLIENT_MESSAGES.refused
		});
		expect(CLIENT_MESSAGES.refused).toContain('Reload the page to sign in again');
	});

	it('tells an add that may have been saved that adding again from this form is safe', () => {
		expect(CLIENT_MESSAGES.networkOnAdd).toContain(
			'You can safely add it again from this form, which cannot save it twice.'
		);
		expect(CLIENT_MESSAGES.networkOnAdd).toContain('check the flight list before you reload');
		expect(CLIENT_MESSAGES.network).not.toContain('flight list');
	});

	it('fails with a message, telling the person to reload to sign in again, when fetch throws', async () => {
		const { fn } = fakeFetch(new TypeError('Failed to fetch'));
		const result = await createFlight(fn, value);
		expect(result).toEqual({ status: 'failed', message: CLIENT_MESSAGES.networkOnAdd });
		expect(CLIENT_MESSAGES.networkOnAdd).toContain('reload the page to sign in again');
	});
});

describe('updateFlight', () => {
	it('sends a PUT of JSON to the flight', async () => {
		const { fn, calls } = fakeFetch(jsonAnswer(200));
		expect(await updateFlight(fn, ID, value)).toEqual({ status: 'ok' });

		expect(calls).toHaveLength(1);
		expect(calls[0].input).toBe(`/api/${API_VERSION}/flights/${ID}`);
		expect(calls[0].init?.method).toBe('PUT');
		expect(calls[0].init?.redirect).toBe('manual');
		expect(calls[0].init?.headers).toEqual({
			'content-type': 'application/json',
			accept: 'application/json'
		});
		expect(JSON.parse(calls[0].init?.body as string)).toEqual(sentValue);
	});

	it('sends no price for a flight on a ticket, whatever the form holds (card #185)', async () => {
		const { fn, calls } = fakeFetch(jsonAnswer(200));
		expect(await updateFlight(fn, ID, value, true)).toEqual({ status: 'ok' });
		const body = JSON.parse(calls[0].init?.body as string) as Record<string, unknown>;
		expect(body).not.toHaveProperty('priceCents');
		const { priceCents: _price, ...others } = sentValue;
		void _price;
		expect(body).toEqual(others);
		// The API takes such a body, because a missing price is a null one, and then keeps the share.
		expect(parseFlightJson(body)).toEqual({
			ok: true,
			value: { ...others, priceCents: null, flownMiles: null }
		});
	});

	it('sends the price for a flight on no ticket', async () => {
		const { fn, calls } = fakeFetch(jsonAnswer(200));
		await updateFlight(fn, ID, value, false);
		expect(JSON.parse(calls[0].init?.body as string)).toHaveProperty('priceCents', 123450);
	});

	it('encodes the id in the path', async () => {
		const { fn, calls } = fakeFetch(jsonAnswer(200));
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

	it('does not take a 200 that is not JSON, such as an HTML page, for a save', async () => {
		const html = new Response('<html>Sign in</html>', {
			status: 200,
			headers: { 'content-type': 'text/html; charset=utf-8' }
		});
		expect(await updateFlight(fakeFetch(html).fn, ID, value)).toEqual({
			status: 'failed',
			message: CLIENT_MESSAGES.unexpected(200)
		});
	});

	it('accepts JSON with a charset parameter', async () => {
		const answer = new Response('{}', {
			status: 200,
			headers: { 'content-type': 'Application/JSON; charset=utf-8' }
		});
		expect(await updateFlight(fakeFetch(answer).fn, ID, value)).toEqual({ status: 'ok' });
	});

	it('says to reload the page to sign in again when the answer is a redirect it did not follow', async () => {
		const answer = answerWith(new Response(null, { status: 200 }), { type: 'opaqueredirect' });
		expect(await updateFlight(fakeFetch(answer).fn, ID, value)).toEqual({
			status: 'failed',
			message: CLIENT_MESSAGES.refused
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

describe('a write to an unserved API version', () => {
	it('says the app was updated, for an add, an edit and a delete', async () => {
		const { fn } = fakeFetch(problem(404, { type: UNSERVED_VERSION_TYPE }));
		const failed = { status: 'failed', message: CLIENT_MESSAGES.updated };
		expect(await createFlight(fn, value)).toEqual(failed);
		expect(await updateFlight(fn, ID, value)).toEqual(failed);
		expect(await deleteFlight(fn, ID)).toEqual(failed);
		expect(CLIENT_MESSAGES.updated).not.toContain('no longer exists');
	});
});

describe('deleteFlight', () => {
	it('sends a DELETE with no body to the flight', async () => {
		const { fn, calls } = fakeFetch(new Response(null, { status: 204 }));
		expect(await deleteFlight(fn, ID)).toEqual({ status: 'ok' });

		expect(calls).toHaveLength(1);
		expect(calls[0].input).toBe(`/api/${API_VERSION}/flights/${ID}`);
		expect(calls[0].init?.method).toBe('DELETE');
		expect(calls[0].init?.redirect).toBe('manual');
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

	it('does not take a 204 that followed a redirect for a delete', async () => {
		const answer = answerWith(new Response(null, { status: 204 }), { redirected: true });
		expect(await deleteFlight(fakeFetch(answer).fn, ID)).toEqual({
			status: 'failed',
			message: CLIENT_MESSAGES.unexpected(204)
		});
	});

	it('says to reload the page to sign in again when the answer is a redirect it did not follow', async () => {
		const answer = answerWith(new Response(null, { status: 200 }), { type: 'opaqueredirect' });
		expect(await deleteFlight(fakeFetch(answer).fn, ID)).toEqual({
			status: 'failed',
			message: CLIENT_MESSAGES.refused
		});
	});

	it('fails with a message on an answer that is not the 204 the API sends', async () => {
		const { fn } = fakeFetch(jsonAnswer(200));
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
		const made = createFlightSubmitter({
			parse: parseFlightForm,
			save,
			onSaved,
			onBusyChange: (b) => busy.push(b)
		});
		return { submit: (form: FormData) => made.submit(form), busy, state: made };
	}

	it('refuses a form the browser-side check refuses, and sends nothing', async () => {
		const { fn, calls } = fakeFetch(jsonAnswer(201));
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
		const { fn, calls } = fakeFetch(jsonAnswer(201));
		const s = submitter((v) => createFlight(fn, v));
		expect((await s.submit(new FormData())).status).toBe('invalid');
		expect(calls).toEqual([]);
	});

	it('sends the checked flight, goes on to the list and is done', async () => {
		const { fn, calls } = fakeFetch(jsonAnswer(201));
		let saved = 0;
		const s = submitter(
			(v) => createFlight(fn, v),
			() => Promise.resolve(void saved++)
		);
		expect(await s.submit(formData())).toEqual({ status: 'done' });
		expect(saved).toBe(1);
		expect(JSON.parse(calls[0].init?.body as string)).toEqual(sentValue);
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
		answer = jsonAnswer(201);
		expect(await s.submit(formData())).toEqual({ status: 'done' });
		expect(calls).toHaveLength(2);
	});

	it('shows a network failure, and can submit again after it', async () => {
		let fail = true;
		const calls: unknown[] = [];
		const fn: FlightFetch = (input, init) => {
			calls.push([input, init]);
			if (fail) return Promise.reject(new TypeError('Failed to fetch'));
			return Promise.resolve(jsonAnswer(201));
		};
		const s = submitter((v) => createFlight(fn, v));
		expect(await s.submit(formData())).toEqual({
			status: 'message',
			message: CLIENT_MESSAGES.networkOnAdd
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
		gate.resolve(jsonAnswer(201));
		expect(await first).toEqual({ status: 'done' });

		expect(calls).toHaveLength(1);
		expect(s.state.busy).toBe(false);
	});

	it('stays busy through the move to the list, so a click then sends nothing', async () => {
		const { fn, calls } = fakeFetch(jsonAnswer(201));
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
		const { fn } = fakeFetch(jsonAnswer(201));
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
		const { fn, calls } = fakeFetch(jsonAnswer(200));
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

describe('handleFlightSubmit', () => {
	/** A fake submit event that records each call to `preventDefault`. */
	function fakeEvent() {
		const event = {
			prevented: 0,
			preventDefault() {
				event.prevented++;
			}
		};
		return event;
	}

	/** The setters, recording every value they are called with. */
	function setters() {
		const errors: unknown[] = [];
		const messages: string[] = [];
		return {
			errors,
			messages,
			setErrors: (next: unknown) => void errors.push(next),
			setMessage: (next: string) => void messages.push(next)
		};
	}

	function handling(
		save: (v: FlightFormValue) => Promise<WriteResult>,
		recorded = setters(),
		read: () => FormData | null = () => formData()
	) {
		const submitter = createFlightSubmitter({
			parse: parseFlightForm,
			save,
			onSaved: () => Promise.resolve()
		});
		return {
			recorded,
			submitter,
			read,
			setErrors: recorded.setErrors,
			setMessage: recorded.setMessage
		};
	}

	it('stops the native submit and clears the old errors and message when the save is ok', async () => {
		const event = fakeEvent();
		const h = handling(() => Promise.resolve({ status: 'ok' }));
		expect(await handleFlightSubmit(event, h)).toEqual({ status: 'done' });
		expect(event.prevented).toBe(1);
		expect(h.recorded.errors).toEqual([{}]);
		expect(h.recorded.messages).toEqual(['']);
	});

	it('stops the native submit and sets the errors when the browser-side check refuses', async () => {
		const event = fakeEvent();
		let saves = 0;
		const h = handling(() => Promise.resolve((saves++, { status: 'ok' as const })));
		const outcome = await handleFlightSubmit(event, {
			...h,
			read: () => formData({ origin: 'ZZ' })
		});
		expect(outcome.status).toBe('invalid');
		expect(event.prevented).toBe(1);
		expect(saves).toBe(0);
		expect(h.recorded.errors).toHaveLength(2);
		expect(Object.keys(h.recorded.errors[1] as object)).toEqual(['origin']);
		expect(h.recorded.messages).toEqual(['']);
	});

	it('stops the native submit and sets the server’s field errors', async () => {
		const event = fakeEvent();
		const h = handling(() =>
			Promise.resolve({ status: 'fieldErrors', errors: { origin: 'No such airport.' } })
		);
		expect((await handleFlightSubmit(event, h)).status).toBe('fieldErrors');
		expect(event.prevented).toBe(1);
		expect(h.recorded.errors).toEqual([{}, { origin: 'No such airport.' }]);
		expect(h.recorded.messages).toEqual(['']);
	});

	it('stops the native submit and sets the message when the write fails', async () => {
		const event = fakeEvent();
		const h = handling(() => Promise.resolve({ status: 'failed', message: 'It failed.' }));
		expect(await handleFlightSubmit(event, h)).toEqual({
			status: 'message',
			message: 'It failed.'
		});
		expect(event.prevented).toBe(1);
		expect(h.recorded.errors).toEqual([{}]);
		expect(h.recorded.messages).toEqual(['', 'It failed.']);
	});

	it('stops the native submit, and changes nothing shown, for a submit while one is in flight', async () => {
		const gate = deferred<WriteResult>();
		const first = fakeEvent();
		const second = fakeEvent();
		const h = handling(() => gate.promise);
		const running = handleFlightSubmit(first, h);
		await settle();
		const ignored = await handleFlightSubmit(second, h);
		expect(ignored).toEqual({ status: 'ignored' });
		expect(second.prevented).toBe(1);
		// Only the first submit cleared anything.
		expect(h.recorded.errors).toEqual([{}]);
		expect(h.recorded.messages).toEqual(['']);
		gate.resolve({ status: 'ok' });
		expect(await running).toEqual({ status: 'done' });
	});

	it('stops the native submit even when the form is not there', async () => {
		const event = fakeEvent();
		const h = handling(
			() => Promise.resolve({ status: 'ok' }),
			setters(),
			() => null
		);
		expect(await handleFlightSubmit(event, h)).toEqual({ status: 'ignored' });
		expect(event.prevented).toBe(1);
		expect(h.recorded.errors).toEqual([]);
		expect(h.recorded.messages).toEqual([]);
	});
});

describe('handleDeleteClick', () => {
	function setup(remove: (id: string) => Promise<WriteResult>) {
		const messages: string[] = [];
		const submitter = createDeleteSubmitter({ remove, onDeleted: () => Promise.resolve() });
		return { messages, submitter, setMessage: (next: string) => void messages.push(next) };
	}

	it('sends the delete for the flight the dialog shows and clears the old message', async () => {
		const ids: string[] = [];
		const h = setup((id) => Promise.resolve((ids.push(id), { status: 'ok' as const })));
		expect(await handleDeleteClick({ ...h, flightId: ID })).toEqual({ status: 'done' });
		expect(ids).toEqual([ID]);
		expect(h.messages).toEqual(['']);
	});

	it('sets the message when the delete fails', async () => {
		const h = setup(() => Promise.resolve({ status: 'notFound', message: 'Gone.' }));
		expect(await handleDeleteClick({ ...h, flightId: ID })).toEqual({
			status: 'message',
			message: 'Gone.'
		});
		expect(h.messages).toEqual(['', 'Gone.']);
	});

	it('does nothing when the dialog shows no flight', async () => {
		let sent = 0;
		const h = setup(() => Promise.resolve((sent++, { status: 'ok' as const })));
		expect(await handleDeleteClick({ ...h, flightId: undefined })).toEqual({ status: 'ignored' });
		expect(sent).toBe(0);
		expect(h.messages).toEqual([]);
	});

	it('sends one request for a second click, and the second changes no message', async () => {
		const gate = deferred<WriteResult>();
		let sent = 0;
		const h = setup(() => (sent++, gate.promise));
		const first = handleDeleteClick({ ...h, flightId: ID });
		await settle();
		expect(await handleDeleteClick({ ...h, flightId: ID })).toEqual({ status: 'ignored' });
		expect(h.messages).toEqual(['']);
		gate.resolve({ status: 'ok' });
		await first;
		expect(sent).toBe(1);
	});
});

/** Lets the microtasks that are waiting run, so that a submit has reached its first await. */
function settle(): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, 0));
}
