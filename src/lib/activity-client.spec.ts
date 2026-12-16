import { describe, expect, it } from 'vitest';
import { UNSERVED_VERSION_TYPE } from './api.ts';
import {
	ACTIVITY_CLIENT_MESSAGES as MESSAGES,
	createActivity,
	createActivityDeleteSubmitter,
	createActivitySubmitter,
	deleteActivity,
	handleActivityDeleteClick,
	handleActivitySubmit,
	toActivityRequestBody,
	updateActivity,
	type ActivityFetch,
	type ActivityWriteResult
} from './activity-client.ts';
import { parseActivityForm, type ActivityFormValue } from './activity-form.ts';
import { API_VERSION } from './api.ts';
import { PQP_ACTIVITY_EDITABLE_FIELDS, parsePqpActivityJson } from './pqp-activity-json.ts';

// Every value is fictional: made-up rows on dates far in the future.
const ID = '3f2b8c1e-9d4a-4e7b-8a6c-0b1d2e3f4a5b';

const value: ActivityFormValue = {
	activityDate: '2099-01-01',
	description: 'Fictional seat purchase',
	pqp: -12.5,
	pqf: 0,
	annualRecurring: false
};

function formData(overrides: Record<string, string | null> = {}): FormData {
	const fields: Record<string, string | null> = {
		activityDate: '2099-01-01',
		description: 'Fictional seat purchase',
		pqp: '250',
		pqf: null,
		annualRecurring: null,
		...overrides
	};
	const form = new FormData();
	for (const [name, text] of Object.entries(fields)) if (text !== null) form.set(name, text);
	return form;
}

function jsonAnswer(status: number): Response {
	return new Response('{}', { status, headers: { 'content-type': 'application/json' } });
}

/** An answer with its `type`, `redirected` or both set, as a browser sets them. */
function answerWith(
	response: Response,
	props: { type?: string; redirected?: boolean }
): () => Promise<Response> {
	for (const [name, propValue] of Object.entries(props)) {
		Object.defineProperty(response, name, { value: propValue });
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
	const fn: ActivityFetch = async (input, init) => {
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

describe('toActivityRequestBody', () => {
	it('has exactly the API’s editable fields, in its order, and nothing else', () => {
		const withExtras = { ...value, id: ID, extra: 'x' };
		expect(Object.keys(toActivityRequestBody(withExtras))).toEqual([
			...PQP_ACTIVITY_EDITABLE_FIELDS
		]);
		expect(toActivityRequestBody(withExtras)).toEqual(value);
	});

	it('sends the PQP as a number of PQP and the PQF as the number 0 or 1', () => {
		const body = JSON.parse(JSON.stringify(toActivityRequestBody({ ...value, pqf: 1 }))) as Record<
			string,
			unknown
		>;
		expect(body).toEqual({ ...value, pqf: 1 });
		expect(typeof body.pqp).toBe('number');
		expect(typeof body.pqf).toBe('number');
	});

	it('sends the annual recurring mark as a boolean, whether it is set or not', () => {
		for (const annualRecurring of [true, false]) {
			const body = toActivityRequestBody({ ...value, annualRecurring });
			expect(JSON.parse(JSON.stringify(body))).toEqual({ ...value, annualRecurring });
		}
	});

	it('is accepted by the API’s own body reader, for a row from the form', () => {
		const cases: Record<string, string | null>[] = [
			{},
			{ pqf: 'on' },
			{ annualRecurring: 'on' },
			{ pqp: '-12.5' },
			{ pqp: '1,250.5' }
		];
		for (const overrides of cases) {
			const parsed = parseActivityForm(formData(overrides));
			if (!parsed.ok) throw new Error('The form was refused.');
			const body: unknown = JSON.parse(JSON.stringify(toActivityRequestBody(parsed.value)));
			expect(parsePqpActivityJson(body).ok).toBe(true);
		}
	});
});

describe('createActivity', () => {
	it('sends a POST of JSON to the collection at the API version', async () => {
		const { fn, calls } = fakeFetch(jsonAnswer(201));
		expect(await createActivity(fn, value)).toEqual({ status: 'ok' });

		expect(calls).toHaveLength(1);
		expect(calls[0].input).toBe(`/api/${API_VERSION}/pqp-activity`);
		expect(calls[0].init?.method).toBe('POST');
		expect(calls[0].init?.headers).toEqual({
			'content-type': 'application/json',
			accept: 'application/json'
		});
		expect(calls[0].init?.redirect).toBe('manual');
		expect(JSON.parse(calls[0].init?.body as string)).toEqual(value);
	});

	it('gives the server’s message for each field on a 400, and drops a key that is no field', async () => {
		const { fn } = fakeFetch(
			problem(400, { errors: { pqp: 'Enter a PQP other than 0.', surprise: 'Hm.' } })
		);
		expect(await createActivity(fn, value)).toEqual({
			status: 'fieldErrors',
			errors: { pqp: 'Enter a PQP other than 0.' }
		});
	});

	it('shows the server’s detail on a 400 that blames no field', async () => {
		const { fn } = fakeFetch(problem(400, { detail: 'The body is not valid JSON.' }));
		expect(await createActivity(fn, value)).toEqual({
			status: 'failed',
			message: 'The server refused the request: The body is not valid JSON.'
		});
	});

	it('fails with a message on a 400 that is not problem JSON, or whose JSON is broken', async () => {
		expect(
			await createActivity(fakeFetch(new Response('Bad.', { status: 400 })).fn, value)
		).toEqual({ status: 'failed', message: 'The server refused the request.' });
		const broken = new Response('{oops', {
			status: 400,
			headers: { 'content-type': 'application/problem+json' }
		});
		expect(await createActivity(fakeFetch(broken).fn, value)).toEqual({
			status: 'failed',
			message: 'The server refused the request.'
		});
	});

	it.each([
		[404, MESSAGES.notServed],
		[413, MESSAGES.tooLarge],
		[415, MESSAGES.notAccepted],
		[401, MESSAGES.refused],
		[403, MESSAGES.refused],
		[500, MESSAGES.serverError],
		[503, MESSAGES.serverError]
	])('fails with a message on a %i', async (status, message) => {
		const { fn } = fakeFetch(problem(status));
		expect(await createActivity(fn, value)).toEqual({ status: 'failed', message });
	});

	it('fails with a message on an HTML page or an unexpected status', async () => {
		const html = new Response('<html>Sign in</html>', {
			status: 200,
			headers: { 'content-type': 'text/html' }
		});
		expect(await createActivity(fakeFetch(html).fn, value)).toEqual({
			status: 'failed',
			message: MESSAGES.unexpected(200)
		});
		expect(await createActivity(fakeFetch(new Response('No.', { status: 418 })).fn, value)).toEqual(
			{ status: 'failed', message: MESSAGES.unexpected(418) }
		);
	});

	it('does not take a 200, a 201 that is not JSON or one that followed a redirect for a save', async () => {
		expect(await createActivity(fakeFetch(jsonAnswer(200)).fn, value)).toMatchObject({
			status: 'failed'
		});
		const html = new Response('<html></html>', {
			status: 201,
			headers: { 'content-type': 'text/html' }
		});
		expect(await createActivity(fakeFetch(html).fn, value)).toMatchObject({ status: 'failed' });
		const redirected = answerWith(jsonAnswer(201), { redirected: true });
		expect(await createActivity(fakeFetch(redirected).fn, value)).toEqual({
			status: 'failed',
			message: MESSAGES.unexpected(201)
		});
	});

	it('says to reload the page to sign in again when the answer is a redirect it did not follow', async () => {
		const answer = answerWith(new Response(null, { status: 200 }), { type: 'opaqueredirect' });
		expect(await createActivity(fakeFetch(answer).fn, value)).toEqual({
			status: 'failed',
			message: MESSAGES.refused
		});
		expect(MESSAGES.refused).toContain('Reload the page to sign in again');
	});

	it('tells an add that may have been saved that adding again from this form is safe', async () => {
		const result = await createActivity(fakeFetch(new TypeError('Failed to fetch')).fn, value);
		expect(result).toEqual({ status: 'failed', message: MESSAGES.networkOnAdd });
		expect(MESSAGES.networkOnAdd).toContain(
			'You can safely add it again from this form, which cannot save it twice.'
		);
		expect(MESSAGES.networkOnAdd).toContain('check the activity list before you reload');
		expect(MESSAGES.network).not.toContain('activity list');
	});
});

describe('updateActivity', () => {
	it('sends a PUT of JSON to the row, with its id encoded in the path', async () => {
		const { fn, calls } = fakeFetch(jsonAnswer(200));
		expect(await updateActivity(fn, ID, value)).toEqual({ status: 'ok' });
		await updateActivity(fn, 'a/b?c', value);

		expect(calls[0].input).toBe(`/api/${API_VERSION}/pqp-activity/${ID}`);
		expect(calls[0].init?.method).toBe('PUT');
		expect(calls[0].init?.redirect).toBe('manual');
		expect(JSON.parse(calls[0].init?.body as string)).toEqual(value);
		expect(calls[1].input).toBe(`/api/${API_VERSION}/pqp-activity/a%2Fb%3Fc`);
	});

	it('gives the server’s field errors on a 400', async () => {
		const { fn } = fakeFetch(problem(400, { errors: { activityDate: 'Enter a real date.' } }));
		expect(await updateActivity(fn, ID, value)).toEqual({
			status: 'fieldErrors',
			errors: { activityDate: 'Enter a real date.' }
		});
	});

	it('says the row is gone on a 404', async () => {
		expect(await updateActivity(fakeFetch(problem(404)).fn, ID, value)).toEqual({
			status: 'notFound',
			message: MESSAGES.gone
		});
	});

	it('does not take a 200 that is not JSON for a save, and says a network failure is not a save', async () => {
		const html = new Response('<html></html>', {
			status: 200,
			headers: { 'content-type': 'text/html; charset=utf-8' }
		});
		expect(await updateActivity(fakeFetch(html).fn, ID, value)).toEqual({
			status: 'failed',
			message: MESSAGES.unexpected(200)
		});
		expect(await updateActivity(fakeFetch(new TypeError('x')).fn, ID, value)).toEqual({
			status: 'failed',
			message: MESSAGES.network
		});
	});

	it('accepts JSON with a charset parameter', async () => {
		const answer = new Response('{}', {
			status: 200,
			headers: { 'content-type': 'application/json; charset=utf-8' }
		});
		expect(await updateActivity(fakeFetch(answer).fn, ID, value)).toEqual({ status: 'ok' });
	});
});

describe('a write to an unserved API version', () => {
	it('says the app was updated, for an add, an edit and a delete', async () => {
		const { fn } = fakeFetch(problem(404, { type: UNSERVED_VERSION_TYPE }));
		const failed = { status: 'failed', message: MESSAGES.updated };
		expect(await createActivity(fn, value)).toEqual(failed);
		expect(await updateActivity(fn, ID, value)).toEqual(failed);
		expect(await deleteActivity(fn, ID)).toEqual(failed);
		expect(MESSAGES.updated).not.toContain('no longer exists');
	});
});

describe('deleteActivity', () => {
	it('sends a DELETE to the row and is ok on a 204 with no body', async () => {
		const { fn, calls } = fakeFetch(new Response(null, { status: 204 }));
		expect(await deleteActivity(fn, ID)).toEqual({ status: 'ok' });
		expect(calls[0].input).toBe(`/api/${API_VERSION}/pqp-activity/${ID}`);
		expect(calls[0].init?.method).toBe('DELETE');
		expect(calls[0].init?.redirect).toBe('manual');
		expect(calls[0].init?.body).toBeUndefined();
	});

	it('says the row is gone on a 404, with the message for a dialog', async () => {
		expect(await deleteActivity(fakeFetch(problem(404)).fn, ID)).toEqual({
			status: 'notFound',
			message: MESSAGES.goneOnDelete
		});
	});

	it('fails with a message on a 500, a network failure, a redirect and an unexpected 200', async () => {
		expect(await deleteActivity(fakeFetch(problem(500)).fn, ID)).toEqual({
			status: 'failed',
			message: MESSAGES.serverError
		});
		expect(await deleteActivity(fakeFetch(new TypeError('x')).fn, ID)).toEqual({
			status: 'failed',
			message: MESSAGES.network
		});
		const redirect = answerWith(new Response(null, { status: 200 }), { type: 'opaqueredirect' });
		expect(await deleteActivity(fakeFetch(redirect).fn, ID)).toEqual({
			status: 'failed',
			message: MESSAGES.refused
		});
		expect(await deleteActivity(fakeFetch(jsonAnswer(200)).fn, ID)).toEqual({
			status: 'failed',
			message: MESSAGES.unexpected(200)
		});
	});

	it('does not take a 204 that followed a redirect for a delete', async () => {
		const answer = answerWith(new Response(null, { status: 204 }), { redirected: true });
		expect(await deleteActivity(fakeFetch(answer).fn, ID)).toEqual({
			status: 'failed',
			message: MESSAGES.unexpected(204)
		});
	});
});

describe('createActivitySubmitter', () => {
	function submitter(
		save: (v: ActivityFormValue) => Promise<ActivityWriteResult>,
		onSaved: () => Promise<void> = () => Promise.resolve(),
		busyLog: boolean[] = []
	) {
		return createActivitySubmitter({
			parse: parseActivityForm,
			save,
			onSaved,
			onBusyChange: (busy) => busyLog.push(busy)
		});
	}

	it('refuses an invalid form without sending anything', async () => {
		let sent = 0;
		const s = submitter(() => {
			sent++;
			return Promise.resolve({ status: 'ok' });
		});
		const outcome = await s.submit(formData({ pqp: '0' }));
		expect(outcome).toMatchObject({
			status: 'invalid',
			errors: { pqp: 'Enter a PQP other than 0.' }
		});
		expect(sent).toBe(0);
	});

	it('sends the checked row, goes on to the list and is done', async () => {
		const sent: ActivityFormValue[] = [];
		let went = 0;
		const s = submitter(
			(v) => {
				sent.push(v);
				return Promise.resolve({ status: 'ok' });
			},
			() => {
				went++;
				return Promise.resolve();
			}
		);
		expect(await s.submit(formData({ pqp: '-12.5', pqf: 'on' }))).toEqual({ status: 'done' });
		expect(sent).toEqual([
			{
				activityDate: '2099-01-01',
				description: 'Fictional seat purchase',
				pqp: -12.5,
				pqf: 1,
				annualRecurring: false
			}
		]);
		expect(went).toBe(1);
	});

	it('passes on the server’s field errors and its messages, and does not go on to the list', async () => {
		let went = 0;
		const onSaved = () => {
			went++;
			return Promise.resolve();
		};
		const refusedFields = submitter(
			() => Promise.resolve({ status: 'fieldErrors', errors: { pqp: 'No.' } }),
			onSaved
		);
		expect(await refusedFields.submit(formData())).toEqual({
			status: 'fieldErrors',
			errors: { pqp: 'No.' }
		});
		const failed = submitter(
			() => Promise.resolve({ status: 'failed', message: 'Down.' }),
			onSaved
		);
		expect(await failed.submit(formData())).toEqual({ status: 'message', message: 'Down.' });
		const gone = submitter(
			() => Promise.resolve({ status: 'notFound', message: 'Gone.' }),
			onSaved
		);
		expect(await gone.submit(formData())).toEqual({ status: 'message', message: 'Gone.' });
		expect(went).toBe(0);
	});

	it('says the row was saved when the list does not open', async () => {
		const s = submitter(
			() => Promise.resolve({ status: 'ok' }),
			() => Promise.reject(new Error('Navigation failed.'))
		);
		expect(await s.submit(formData())).toEqual({ status: 'message', message: MESSAGES.saved });
	});

	it('ignores a second submit until the first has gone on to the list', async () => {
		const answer = deferred<ActivityWriteResult>();
		const navigation = deferred();
		const busyLog: boolean[] = [];
		let sent = 0;
		const s = submitter(
			() => {
				sent++;
				return answer.promise;
			},
			() => navigation.promise,
			busyLog
		);
		const first = s.submit(formData());
		expect(s.busy).toBe(true);
		expect(await s.submit(formData())).toEqual({ status: 'ignored' });
		answer.resolve({ status: 'ok' });
		await Promise.resolve();
		expect(s.busy).toBe(true);
		expect(await s.submit(formData())).toEqual({ status: 'ignored' });
		navigation.resolve();
		expect(await first).toEqual({ status: 'done' });
		expect(sent).toBe(1);
		expect(s.busy).toBe(false);
		expect(busyLog).toEqual([true, false]);
	});

	it('can submit again after a failure', async () => {
		let n = 0;
		const s = submitter(() =>
			Promise.resolve(++n === 1 ? { status: 'failed', message: 'Down.' } : { status: 'ok' })
		);
		expect(await s.submit(formData())).toMatchObject({ status: 'message' });
		expect(await s.submit(formData())).toEqual({ status: 'done' });
	});
});

describe('handleActivitySubmit', () => {
	function handling(outcomeFor: Parameters<typeof createActivitySubmitter>[0]) {
		const shown = { errors: [] as object[], messages: [] as string[] };
		const s = createActivitySubmitter(outcomeFor);
		let prevented = 0;
		const event = {
			preventDefault: () => {
				prevented++;
			}
		};
		return {
			shown,
			event,
			prevented: () => prevented,
			handling: {
				submitter: s,
				read: () => formData({ pqp: '12.5' }),
				setErrors: (errors: object) => shown.errors.push(errors),
				setMessage: (message: string) => shown.messages.push(message)
			}
		};
	}

	it('stops the native submit on every path, and clears the last attempt first', async () => {
		const h = handling({
			parse: parseActivityForm,
			save: () => Promise.resolve({ status: 'ok' }),
			onSaved: () => Promise.resolve()
		});
		expect(await handleActivitySubmit(h.event, h.handling)).toEqual({ status: 'done' });
		expect(h.prevented()).toBe(1);
		expect(h.shown.errors).toEqual([{}]);
		expect(h.shown.messages).toEqual(['']);
	});

	it('shows the server’s field errors and its messages', async () => {
		const fields = handling({
			parse: parseActivityForm,
			save: () => Promise.resolve({ status: 'fieldErrors', errors: { pqp: 'No.' } }),
			onSaved: () => Promise.resolve()
		});
		await handleActivitySubmit(fields.event, fields.handling);
		expect(fields.shown.errors.at(-1)).toEqual({ pqp: 'No.' });

		const message = handling({
			parse: parseActivityForm,
			save: () => Promise.resolve({ status: 'failed', message: 'Down.' }),
			onSaved: () => Promise.resolve()
		});
		await handleActivitySubmit(message.event, message.handling);
		expect(message.shown.messages.at(-1)).toBe('Down.');
	});

	it('does nothing but stop the submit when the form is not there', async () => {
		const h = handling({
			parse: parseActivityForm,
			save: () => Promise.resolve({ status: 'ok' }),
			onSaved: () => Promise.resolve()
		});
		const outcome = await handleActivitySubmit(h.event, { ...h.handling, read: () => null });
		expect(outcome).toEqual({ status: 'ignored' });
		expect(h.prevented()).toBe(1);
	});
});

describe('createActivityDeleteSubmitter and handleActivityDeleteClick', () => {
	function submitter(
		remove: (id: string) => Promise<ActivityWriteResult>,
		onDeleted: () => Promise<void> = () => Promise.resolve()
	) {
		return createActivityDeleteSubmitter({ remove, onDeleted });
	}

	it('deletes the row, refreshes the list and is done', async () => {
		const removed: string[] = [];
		let refreshed = 0;
		const s = submitter(
			(id) => {
				removed.push(id);
				return Promise.resolve({ status: 'ok' });
			},
			() => {
				refreshed++;
				return Promise.resolve();
			}
		);
		expect(await s.submit(ID)).toEqual({ status: 'done' });
		expect(removed).toEqual([ID]);
		expect(refreshed).toBe(1);
	});

	it('shows a message for any other answer, and does not refresh the list', async () => {
		let refreshed = 0;
		const onDeleted = () => {
			refreshed++;
			return Promise.resolve();
		};
		expect(
			await submitter(
				() => Promise.resolve({ status: 'notFound', message: 'Gone.' }),
				onDeleted
			).submit(ID)
		).toEqual({ status: 'message', message: 'Gone.' });
		expect(
			await submitter(
				() => Promise.resolve({ status: 'failed', message: 'Down.' }),
				onDeleted
			).submit(ID)
		).toEqual({ status: 'message', message: 'Down.' });
		expect(
			await submitter(
				() => Promise.resolve({ status: 'fieldErrors', errors: {} }),
				onDeleted
			).submit(ID)
		).toEqual({ status: 'message', message: MESSAGES.badRequest(undefined) });
		expect(refreshed).toBe(0);
	});

	it('says the row was deleted when the list cannot be refreshed', async () => {
		const s = submitter(
			() => Promise.resolve({ status: 'ok' }),
			() => Promise.reject(new Error('Refresh failed.'))
		);
		expect(await s.submit(ID)).toEqual({ status: 'message', message: MESSAGES.deletedButStale });
	});

	it('sends one delete for two clicks while a request is in flight', async () => {
		const answer = deferred<ActivityWriteResult>();
		let sent = 0;
		const s = submitter(() => {
			sent++;
			return answer.promise;
		});
		const messages: string[] = [];
		const click = () =>
			handleActivityDeleteClick({
				activityId: ID,
				submitter: s,
				setMessage: (m) => messages.push(m)
			});
		const first = click();
		expect(await click()).toEqual({ status: 'ignored' });
		answer.resolve({ status: 'ok' });
		expect(await first).toEqual({ status: 'done' });
		expect(sent).toBe(1);
		// The second click MUST NOT clear what the first has shown.
		expect(messages).toEqual(['']);
	});

	it('does nothing when the dialog shows no row, and shows a failure’s message', async () => {
		const s = submitter(() => Promise.resolve({ status: 'failed', message: 'Down.' }));
		const messages: string[] = [];
		const setMessage = (m: string) => messages.push(m);
		expect(
			await handleActivityDeleteClick({ activityId: undefined, submitter: s, setMessage })
		).toEqual({ status: 'ignored' });
		expect(messages).toEqual([]);
		await handleActivityDeleteClick({ activityId: ID, submitter: s, setMessage });
		expect(messages).toEqual(['', 'Down.']);
	});
});
