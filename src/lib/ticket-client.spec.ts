import { describe, expect, it } from 'vitest';
import { API_VERSION, UNSERVED_VERSION_TYPE, ticketPath, ticketsPath } from './api.ts';
import {
	TICKET_CLIENT_MESSAGES,
	createTicket,
	createTicketDeleteSubmitter,
	createTicketSubmitter,
	deleteTicket,
	handleTicketDelete,
	handleTicketSubmit,
	readFlightConflicts,
	ticketAdder,
	toRequestBody,
	updateTicket,
	type FlightConflict,
	type TicketFetch,
	type TicketWriteResult
} from './ticket-client.ts';
import { parseTicketForm } from './ticket-form.ts';
import type { TicketInput } from './ticket-json.ts';

// Every value is fictional: made-up ids and amounts.
const TICKET = '00000000-0000-4000-8000-0000000000e1';
const A = '00000000-0000-4000-8000-0000000000a1';
const B = '00000000-0000-4000-8000-0000000000a2';
const KEY = '00000000-0000-4000-8000-0000000000b1';

const value: TicketInput = { airfareCents: 128450, flightIds: [A, B] };

/** A fake `fetch` that records each request and answers with `answer`. */
function fake(answer: () => Response | Promise<Response>) {
	const sent: { path: string; init: RequestInit }[] = [];
	const fetchFn: TicketFetch = async (path, init) => {
		sent.push({ path, init: init ?? {} });
		return answer();
	};
	return { fetchFn, sent };
}

const json = (status: number, body: unknown = {}) =>
	new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const noContent = () => new Response(null, { status: 204 });

function problem(status: number, extra: Record<string, unknown> = {}): Response {
	return new Response(
		JSON.stringify({ type: 'about:blank', title: 'Error', status, detail: 'Detail.', ...extra }),
		{ status, headers: { 'content-type': 'application/problem+json' } }
	);
}

const conflicts: FlightConflict[] = [
	{ id: A, reason: 'on-another-ticket' },
	{ id: B, reason: 'not-found' }
];

describe('the request', () => {
	it('is the airfare and the flights as JSON, and nothing else', () => {
		expect(JSON.parse(toRequestBody(value))).toEqual({ airfareCents: 128450, flightIds: [A, B] });
		const extra = { ...value, id: TICKET, flights: [] } as TicketInput;
		expect(Object.keys(JSON.parse(toRequestBody(extra)) as object).sort()).toEqual([
			'airfareCents',
			'flightIds'
		]);
	});

	it('makes a ticket with a POST to the collection, which the API’s date builds', async () => {
		const { fetchFn, sent } = fake(() => json(201));
		expect(await createTicket(fetchFn, value)).toEqual({ status: 'ok' });
		expect(sent).toHaveLength(1);
		expect(sent[0].path).toBe(ticketsPath());
		expect(sent[0].path).toContain(API_VERSION);
		expect(sent[0].init.method).toBe('POST');
		expect(new Headers(sent[0].init.headers).get('content-type')).toBe('application/json');
		expect(new Headers(sent[0].init.headers).has('idempotency-key')).toBe(false);
		expect(sent[0].init.redirect).toBe('manual');
	});

	it('changes a ticket with a PUT to the ticket, which answers 200', async () => {
		const { fetchFn, sent } = fake(() => json(200));
		expect(await updateTicket(fetchFn, TICKET, value)).toEqual({ status: 'ok' });
		expect(sent[0].path).toBe(ticketPath(TICKET));
		expect(sent[0].init.method).toBe('PUT');
		expect(JSON.parse(sent[0].init.body as string)).toEqual({
			airfareCents: 128450,
			flightIds: [A, B]
		});
		expect(new Headers(sent[0].init.headers).has('idempotency-key')).toBe(false);
	});

	it('deletes a ticket with a DELETE to the ticket, which answers 204, with no body and no key', async () => {
		const { fetchFn, sent } = fake(noContent);
		expect(await deleteTicket(fetchFn, TICKET)).toEqual({ status: 'ok' });
		expect(sent[0].path).toBe(ticketPath(TICKET));
		expect(sent[0].init.method).toBe('DELETE');
		expect(sent[0].init.body).toBeUndefined();
		expect(new Headers(sent[0].init.headers).has('idempotency-key')).toBe(false);
	});

	it('sends the same Idempotency-Key, as a quoted string, on every attempt from one page', async () => {
		const { fetchFn, sent } = fake(() => json(201));
		const save = ticketAdder(fetchFn, KEY);
		await save(value);
		await save({ airfareCents: 5, flightIds: [A] });
		const keys = sent.map((request) => new Headers(request.init.headers).get('idempotency-key'));
		expect(keys).toEqual([`"${KEY}"`, `"${KEY}"`]);
	});

	it('makes a key of its own, a UUID, when it is given none', async () => {
		const { fetchFn, sent } = fake(() => json(201));
		await ticketAdder(fetchFn)(value);
		expect(new Headers(sent[0].init.headers).get('idempotency-key')).toMatch(
			/^"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}"$/
		);
	});
});

describe('a refused write', () => {
	it('gives the server’s message for the airfare and for the flights, by the form’s own names', async () => {
		const answer = () =>
			problem(400, {
				errors: {
					airfareCents: 'Enter the airfare as a whole number of cents above zero.',
					flightIds: 'A ticket needs at least one flight.',
					unknown: 'Not part of the form.'
				}
			});
		for (const run of [
			(fetchFn: TicketFetch) => createTicket(fetchFn, value),
			(fetchFn: TicketFetch) => updateTicket(fetchFn, TICKET, value)
		]) {
			expect(await run(fake(answer).fetchFn)).toEqual({
				status: 'fieldErrors',
				errors: {
					airfare: 'Enter the airfare as a whole number of cents above zero.',
					flights: 'A ticket needs at least one flight.'
				}
			});
		}
	});

	it('says the server refused the request, with its detail, when no field is named', async () => {
		const { fetchFn } = fake(() => problem(400));
		expect(await createTicket(fetchFn, value)).toEqual({
			status: 'failed',
			message: TICKET_CLIENT_MESSAGES.badRequest('Detail.')
		});
	});

	it('names the flights that are missing or on another ticket, from a 409, and says nothing was saved', async () => {
		for (const run of [
			(fetchFn: TicketFetch) => createTicket(fetchFn, value),
			(fetchFn: TicketFetch) => createTicket(fetchFn, value, KEY),
			(fetchFn: TicketFetch) => updateTicket(fetchFn, TICKET, value)
		]) {
			const { fetchFn } = fake(() => problem(409, { flightConflicts: conflicts }));
			expect(await run(fetchFn)).toEqual({
				status: 'conflict',
				conflicts,
				message: TICKET_CLIENT_MESSAGES.conflict
			});
		}
		expect(TICKET_CLIENT_MESSAGES.conflict).toContain('nothing was saved');
	});

	it('reads only the conflicts that name a flight and a reason', () => {
		expect(
			readFlightConflicts([
				{ id: A, reason: 'not-found' },
				{ id: B, reason: 'because' },
				{ reason: 'not-found' },
				'text',
				null
			])
		).toEqual([{ id: A, reason: 'not-found' }]);
		expect(readFlightConflicts(undefined)).toEqual([]);
		expect(readFlightConflicts({})).toEqual([]);
	});

	it('says an earlier attempt saved the ticket, for a 409 with no flights named, to an add with a key', async () => {
		const { fetchFn } = fake(() => problem(409));
		expect(await createTicket(fetchFn, value, KEY)).toEqual({
			status: 'failed',
			message: TICKET_CLIENT_MESSAGES.addedThenDeleted
		});
	});

	it('says an earlier attempt saved other values, for a 422 to an add with a key', async () => {
		const { fetchFn } = fake(() => problem(422));
		expect(await createTicket(fetchFn, value, KEY)).toEqual({
			status: 'failed',
			message: TICKET_CLIENT_MESSAGES.keyReused
		});
		// Without a key a 422 is not the key's.
		expect(await createTicket(fake(() => problem(422)).fetchFn, value)).toEqual({
			status: 'failed',
			message: TICKET_CLIENT_MESSAGES.unexpected(422)
		});
	});

	it('says a ticket is gone, for a 404 to a change or a delete', async () => {
		const gone = () => problem(404);
		expect(await updateTicket(fake(gone).fetchFn, TICKET, value)).toEqual({
			status: 'notFound',
			message: TICKET_CLIENT_MESSAGES.gone
		});
		expect(await deleteTicket(fake(gone).fetchFn, TICKET)).toEqual({
			status: 'notFound',
			message: TICKET_CLIENT_MESSAGES.goneOnDelete
		});
	});

	it('says the app was updated, for a 404 that names a retired API date, and not that the ticket is gone', async () => {
		const retired = () => problem(404, { type: UNSERVED_VERSION_TYPE });
		expect(await updateTicket(fake(retired).fetchFn, TICKET, value)).toEqual({
			status: 'failed',
			message: TICKET_CLIENT_MESSAGES.updated
		});
	});

	it.each([
		[() => problem(500), TICKET_CLIENT_MESSAGES.serverError],
		[() => new Response(null, { status: 413 }), TICKET_CLIENT_MESSAGES.tooLarge],
		[() => new Response(null, { status: 415 }), TICKET_CLIENT_MESSAGES.notAccepted],
		[() => new Response(null, { status: 403 }), TICKET_CLIENT_MESSAGES.refused],
		[() => json(200), TICKET_CLIENT_MESSAGES.unexpected(200)],
		[() => problem(409), TICKET_CLIENT_MESSAGES.unexpected(409)]
	])(
		'shows a message for any other answer, so that nothing fails silently (%#)',
		async (answer, message) => {
			expect(await createTicket(fake(answer).fetchFn, value)).toEqual({
				status: 'failed',
				message
			});
		}
	);

	it('says the connection failed, and for an add that saving again is safe', async () => {
		const down: TicketFetch = () => Promise.reject(new TypeError('offline'));
		expect(await createTicket(down, value, KEY)).toEqual({
			status: 'failed',
			message: TICKET_CLIENT_MESSAGES.networkOnAdd
		});
		expect(TICKET_CLIENT_MESSAGES.networkOnAdd).toContain('safely');
		expect(await updateTicket(down, TICKET, value)).toEqual({
			status: 'failed',
			message: TICKET_CLIENT_MESSAGES.network
		});
	});

	it('takes an ended sign-in, a redirect the browser did not follow, as refused', async () => {
		const redirect = new Response(null, { status: 200 });
		Object.defineProperty(redirect, 'type', { value: 'opaqueredirect' });
		expect(await deleteTicket(() => Promise.resolve(redirect), TICKET)).toEqual({
			status: 'failed',
			message: TICKET_CLIENT_MESSAGES.refused
		});
	});
});

const ok = (): Promise<TicketWriteResult> => Promise.resolve({ status: 'ok' });

describe('the form’s submit', () => {
	const parse = () => parseTicketForm('1,284.50', [B, A]);

	it('checks the form, sends the ticket and goes on to the flight list', async () => {
		let sentValue: TicketInput | undefined;
		let moved = 0;
		const busy: boolean[] = [];
		const submitter = createTicketSubmitter({
			parse,
			save: (v) => {
				sentValue = v;
				return ok();
			},
			onSaved: () => Promise.resolve(void moved++),
			onBusyChange: (b) => busy.push(b)
		});
		expect(await submitter.submit()).toEqual({ status: 'done' });
		expect(sentValue).toEqual({ airfareCents: 128450, flightIds: [A, B] });
		expect(moved).toBe(1);
		expect(busy).toEqual([true, false]);
	});

	it('sends nothing for a form the browser refuses, a blank airfare or no flight', async () => {
		let sends = 0;
		const make = (airfare: string, ids: string[]) =>
			createTicketSubmitter({
				parse: () => parseTicketForm(airfare, ids),
				save: () => {
					sends++;
					return ok();
				},
				onSaved: async () => {}
			});
		expect((await make('', [A]).submit()).status).toBe('invalid');
		expect((await make('0', [A]).submit()).status).toBe('invalid');
		expect((await make('-5', [A]).submit()).status).toBe('invalid');
		expect((await make('10', []).submit()).status).toBe('invalid');
		expect(sends).toBe(0);
	});

	it('hands back the server’s field errors and conflicts, and a message for any other failure', async () => {
		const make = (result: TicketWriteResult) =>
			createTicketSubmitter({
				parse,
				save: () => Promise.resolve(result),
				onSaved: async () => {}
			});
		expect(await make({ status: 'fieldErrors', errors: { airfare: 'No.' } }).submit()).toEqual({
			status: 'fieldErrors',
			errors: { airfare: 'No.' }
		});
		expect(await make({ status: 'conflict', conflicts, message: 'Conflict.' }).submit()).toEqual({
			status: 'conflict',
			conflicts,
			message: 'Conflict.'
		});
		expect(await make({ status: 'notFound', message: 'Gone.' }).submit()).toEqual({
			status: 'message',
			message: 'Gone.'
		});
		expect(await make({ status: 'failed', message: 'Down.' }).submit()).toEqual({
			status: 'message',
			message: 'Down.'
		});
	});

	it('says the ticket was saved when the flight list does not open', async () => {
		const submitter = createTicketSubmitter({
			parse,
			save: ok,
			onSaved: () => Promise.reject(new Error('navigation failed'))
		});
		expect(await submitter.submit()).toEqual({
			status: 'message',
			message: TICKET_CLIENT_MESSAGES.saved
		});
	});

	it('ignores a second submit while one runs, and stays busy until the page has moved on', async () => {
		let release: () => void = () => {};
		let sends = 0;
		const submitter = createTicketSubmitter({
			parse,
			save: () => {
				sends++;
				return ok();
			},
			onSaved: () =>
				new Promise<void>((resolve) => {
					release = resolve;
				})
		});
		const first = submitter.submit();
		await Promise.resolve();
		await Promise.resolve();
		expect(submitter.busy).toBe(true);
		expect(await submitter.submit()).toEqual({ status: 'ignored' });
		release();
		expect(await first).toEqual({ status: 'done' });
		expect(sends).toBe(1);
		expect(submitter.busy).toBe(false);
	});

	it('stops the native submit on every path, and shows what the outcome says', async () => {
		const shown = { errors: {} as object, message: 'old', conflicts: [{ id: 'x' }] as object[] };
		const handling = (outcome: Awaited<ReturnType<typeof handleTicketSubmit>>) => ({
			submitter: { busy: false, submit: () => Promise.resolve(outcome) },
			setErrors: (next: object) => (shown.errors = next),
			setMessage: (next: string) => (shown.message = next),
			setConflicts: (next: object[]) => (shown.conflicts = next)
		});
		let prevented = 0;
		const event = { preventDefault: () => void prevented++ };

		await handleTicketSubmit(event, handling({ status: 'invalid', errors: { airfare: 'No.' } }));
		expect(shown).toEqual({ errors: { airfare: 'No.' }, message: '', conflicts: [] });

		await handleTicketSubmit(
			event,
			handling({ status: 'conflict', conflicts, message: 'Conflict.' })
		);
		expect(shown).toEqual({ errors: {}, message: 'Conflict.', conflicts });

		await handleTicketSubmit(event, handling({ status: 'message', message: 'Down.' }));
		expect(shown).toEqual({ errors: {}, message: 'Down.', conflicts: [] });

		await handleTicketSubmit(event, handling({ status: 'done' }));
		expect(prevented).toBe(4);
	});

	it('leaves what the first submit showed alone when it ignores a second', async () => {
		const shown = { errors: { airfare: 'No.' }, message: 'Down.', conflicts: [conflicts[0]] };
		await handleTicketSubmit(
			{ preventDefault() {} },
			{
				submitter: { busy: true, submit: () => Promise.resolve({ status: 'ignored' as const }) },
				setErrors: (next) => (shown.errors = next as typeof shown.errors),
				setMessage: (next) => (shown.message = next),
				setConflicts: (next) => (shown.conflicts = next)
			}
		);
		expect(shown).toEqual({
			errors: { airfare: 'No.' },
			message: 'Down.',
			conflicts: [conflicts[0]]
		});
	});
});

describe('the delete dialog’s submit', () => {
	it('sends the delete and goes on to the flight list', async () => {
		let moved = 0;
		const submitter = createTicketDeleteSubmitter({
			remove: ok,
			onDeleted: () => Promise.resolve(void moved++)
		});
		expect(await submitter.submit()).toEqual({ status: 'done' });
		expect(moved).toBe(1);
	});

	it('shows a message for a delete that did not go through, and a ticket that is already gone', async () => {
		const make = (result: TicketWriteResult) =>
			createTicketDeleteSubmitter({
				remove: () => Promise.resolve(result),
				onDeleted: async () => {}
			});
		expect(await make({ status: 'failed', message: 'Down.' }).submit()).toEqual({
			status: 'message',
			message: 'Down.'
		});
		expect(await make({ status: 'notFound', message: 'Gone.' }).submit()).toEqual({
			status: 'message',
			message: 'Gone.'
		});
		expect(await make({ status: 'fieldErrors', errors: {} }).submit()).toEqual({
			status: 'message',
			message: TICKET_CLIENT_MESSAGES.badRequest(undefined)
		});
	});

	it('says the ticket was deleted when the flight list does not open', async () => {
		const submitter = createTicketDeleteSubmitter({
			remove: ok,
			onDeleted: () => Promise.reject(new Error('navigation failed'))
		});
		expect(await submitter.submit()).toEqual({
			status: 'message',
			message: TICKET_CLIENT_MESSAGES.deletedButStale
		});
	});

	it('ignores a second click while the delete is in flight, so that it is sent once', async () => {
		let release: (result: TicketWriteResult) => void = () => {};
		let sends = 0;
		const submitter = createTicketDeleteSubmitter({
			remove: () => {
				sends++;
				return new Promise<TicketWriteResult>((resolve) => {
					release = resolve;
				});
			},
			onDeleted: async () => {}
		});
		const first = submitter.submit();
		expect(await submitter.submit()).toEqual({ status: 'ignored' });
		release({ status: 'ok' });
		expect(await first).toEqual({ status: 'done' });
		expect(sends).toBe(1);
	});

	it('clears the last message before a delete, and shows the one a failed delete gives', async () => {
		let message = 'Old.';
		const failing = createTicketDeleteSubmitter({
			remove: () => Promise.resolve({ status: 'failed', message: 'Down.' }),
			onDeleted: async () => {}
		});
		await handleTicketDelete({ submitter: failing, setMessage: (next) => (message = next) });
		expect(message).toBe('Down.');
		const succeeding = createTicketDeleteSubmitter({ remove: ok, onDeleted: async () => {} });
		await handleTicketDelete({ submitter: succeeding, setMessage: (next) => (message = next) });
		expect(message).toBe('');
	});
});
