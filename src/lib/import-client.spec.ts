import { describe, expect, it } from 'vitest';
import { API_VERSION, UNSERVED_VERSION_TYPE } from './api.ts';
import { CLIENT_MESSAGES, type FlightFetch } from './flight-client.ts';
import { IMPORT_MESSAGES, MAX_IMPORT_ITEMS, parseImportJson } from './flight-import.ts';
import { MESSAGES } from './flight-rules.ts';
import {
	createImportSubmitter,
	IMPORT_CLIENT_MESSAGES,
	MAX_NAMED_LINES,
	saveImport,
	updateJson,
	type ImportItems,
	type ImportResult
} from './import-client.ts';
import type { ChangedFlight, PreviewActivity, PreviewFlight } from './import-preview.ts';
import { PQP_ACTIVITY_MESSAGES } from './pqp-activity-rules.ts';

// Every value is fictional: real airport codes, which the API requires, with made-up flight numbers
// on dates in 2099, and made-up activity descriptions.

/** A new flight of the preview, on the given line of the file. */
function entry(line: number, flightNumber: number): PreviewFlight {
	return {
		line,
		carrier: 'UA',
		express: null,
		flight: {
			departureDate: '2099-01-01',
			origin: 'SFO',
			destination: 'ORD',
			flightNumber,
			cabin: null,
			fareClass: null,
			priceCents: null,
			pqp: 500,
			pqf: true,
			flownMiles: null
		}
	};
}

const flights = [entry(2, 9999), entry(5, 9998), entry(9, 9997)];

/** The flights alone, as Save sends a file with no new activity. */
const items: ImportItems = { flights, updates: [], activity: [] };

/** A new activity row of the preview, on the given line of the file. */
function activityEntry(
	line: number,
	pqpTenths: number,
	partnerCarrier: string | null = null,
	savedCopies = 0
): PreviewActivity {
	return {
		line,
		partnerCarrier,
		savedCopies,
		activity: {
			activityDate: '2099-01-04',
			description: partnerCarrier ? `${partnerCarrier} 9990 NRT - CDG` : 'Fictional seat purchase',
			pqpTenths,
			pqf: partnerCarrier !== null,
			annualRecurring: false
		}
	};
}

/** Flights and activity rows together. */
const mixed: ImportItems = {
	flights: [entry(2, 9999)],
	updates: [],
	activity: [activityEntry(3, 605, null, 1), activityEntry(4, 1200, 'Q9')]
};

function jsonAnswer(status: number, body: unknown = { flights: [] }): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'content-type': 'application/json' }
	});
}

function problem(status: number, extra: Record<string, unknown> = {}): Response {
	return new Response(
		JSON.stringify({ type: 'about:blank', title: 'Error', status, detail: 'Detail.', ...extra }),
		{ status, headers: { 'content-type': 'application/problem+json' } }
	);
}

/** An answer with its `type`, `redirected` or both set, as a browser sets them. */
function answerWith(
	response: Response,
	props: { type?: string; redirected?: boolean }
): () => Promise<Response> {
	for (const [name, value] of Object.entries(props)) {
		Object.defineProperty(response, name, { value });
	}
	return () => Promise.resolve(response);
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

function deferred<T = void>() {
	let resolve!: (v: T) => void;
	const promise = new Promise<T>((r) => (resolve = r));
	return { promise, resolve };
}

describe('saveImport', () => {
	it('sends one POST of JSON to the bulk import, with every flight and nothing else', async () => {
		const { fn, calls } = fakeFetch(jsonAnswer(201));
		await saveImport(fn, items);

		expect(calls).toHaveLength(1);
		expect(calls[0].input).toBe(`/api/${API_VERSION}/flights/imports`);
		expect(calls[0].init?.method).toBe('POST');
		expect(calls[0].init?.headers).toEqual({
			'content-type': 'application/json',
			accept: 'application/json'
		});
		expect(calls[0].init?.redirect).toBe('manual');
		expect(JSON.parse(calls[0].init?.body as string)).toEqual({
			flights: flights.map((item) => item.flight),
			updates: [],
			activity: []
		});
	});

	it('sends no annual recurring mark, whatever the row holds, so the API saves it unmarked', async () => {
		const { fn, calls } = fakeFetch(jsonAnswer(201));
		const marked = activityEntry(3, 605);
		marked.activity.annualRecurring = true;
		await saveImport(fn, { flights: [], updates: [], activity: [marked] });
		const body = JSON.parse(calls[0].init?.body as string) as { activity: object[] };
		expect(Object.keys(body.activity[0])).toEqual([
			'activityDate',
			'description',
			'pqp',
			'pqf',
			'savedCopies'
		]);
	});

	it('sends the activity rows beside the flights, with PQP in PQP, PQF as 0 or 1 and savedCopies', async () => {
		const { fn, calls } = fakeFetch(jsonAnswer(201));
		expect(await saveImport(fn, mixed)).toEqual({ status: 'ok' });
		const body: unknown = JSON.parse(calls[0].init?.body as string);
		expect(body).toEqual({
			flights: [mixed.flights[0].flight],
			updates: [],
			activity: [
				{
					activityDate: '2099-01-04',
					description: 'Fictional seat purchase',
					pqp: 60.5,
					pqf: 0,
					savedCopies: 1
				},
				{
					activityDate: '2099-01-04',
					description: 'Q9 9990 NRT - CDG',
					pqp: 120,
					pqf: 1,
					savedCopies: 0
				}
			]
		});
		// The server reads what Save sends.
		expect(parseImportJson(body)).toMatchObject({
			ok: true,
			activity: [{ savedCopies: 1 }, { savedCopies: 0 }]
		});
	});

	it('names refused activity rows by their lines on a 400, after the flights', async () => {
		const { fn } = fakeFetch(
			problem(400, {
				detail: IMPORT_MESSAGES.invalidItems,
				invalid: [{ index: 0, detail: 'Bad.', errors: { origin: MESSAGES.unknownAirport } }],
				invalidActivity: [
					{ index: 1, detail: 'Bad.', errors: { pqp: PQP_ACTIVITY_MESSAGES.pqpZero } },
					{ index: 5, detail: 'Send the PQP activity as a JSON object.', errors: {} }
				]
			})
		);
		expect(await saveImport(fn, mixed)).toEqual({
			status: 'failed',
			message: IMPORT_CLIENT_MESSAGES.invalid(
				`Line 2: Origin: ${MESSAGES.unknownAirport} Line 4: PQP: ${PQP_ACTIVITY_MESSAGES.pqpZero} A PQP activity row: Send the PQP activity as a JSON object.`
			)
		});
	});

	it('names duplicate activity rows by their lines on a 409, saying what each repeats', async () => {
		const { fn } = fakeFetch(
			problem(409, {
				detail: IMPORT_MESSAGES.duplicateItems,
				duplicates: [],
				activityDuplicates: [
					{ index: 0, savedId: '3f2b8c1e-9d4a-4e7b-8a6c-0b1d2e3f4a5b' },
					{ index: 1, duplicateOf: 0 },
					{ index: 1, duplicateOf: 9 }
				]
			})
		);
		expect(await saveImport(fn, mixed)).toEqual({
			status: 'failed',
			message: IMPORT_CLIENT_MESSAGES.duplicates(
				'Line 3 is already saved. Line 4 repeats line 3. Line 4 repeats another PQP activity row of the file.'
			)
		});
	});

	it('is ok on a 201 of JSON', async () => {
		const { fn } = fakeFetch(jsonAnswer(201));
		expect(await saveImport(fn, items)).toEqual({ status: 'ok' });
	});

	it('is not ok on a 201 that is not JSON, such as a login page', async () => {
		const { fn } = fakeFetch(new Response('<html></html>', { status: 201 }));
		expect(await saveImport(fn, items)).toEqual({
			status: 'failed',
			message: CLIENT_MESSAGES.unexpected(201)
		});
	});

	it('is not ok on a 201 that followed a redirect', async () => {
		const { fn } = fakeFetch(answerWith(jsonAnswer(201), { redirected: true }));
		expect(await saveImport(fn, items)).toEqual({
			status: 'failed',
			message: CLIENT_MESSAGES.unexpected(201)
		});
	});

	it('says the sign-in has ended on a redirect to a login', async () => {
		const { fn } = fakeFetch(
			answerWith(new Response(null, { status: 200 }), { type: 'opaqueredirect' })
		);
		expect(await saveImport(fn, items)).toEqual({
			status: 'failed',
			message: CLIENT_MESSAGES.refused
		});
	});

	it('names the refused flights by their lines on a 400, with each field’s message', async () => {
		const { fn } = fakeFetch(
			problem(400, {
				detail: IMPORT_MESSAGES.invalidFlights,
				invalid: [
					{
						index: 0,
						detail: 'The flight is not valid.',
						errors: { origin: MESSAGES.unknownAirport }
					},
					{
						index: 2,
						detail: 'The flight is not valid.',
						errors: { pqp: MESSAGES.pqp, destination: MESSAGES.sameAirport }
					}
				]
			})
		);
		expect(await saveImport(fn, items)).toEqual({
			status: 'failed',
			message: IMPORT_CLIENT_MESSAGES.invalid(
				`Line 2: Origin: ${MESSAGES.unknownAirport} Line 9: PQP: ${MESSAGES.pqp} Destination: ${MESSAGES.sameAirport}`
			)
		});
	});

	it('uses a refused flight’s detail when it names no field, and copes with a bad index', async () => {
		const { fn } = fakeFetch(
			problem(400, {
				invalid: [
					{ index: 1, detail: 'Send the flight as a JSON object.', errors: {} },
					{ index: 7, errors: { surprise: 'Hm.' } },
					'not an entry'
				]
			})
		);
		expect(await saveImport(fn, items)).toEqual({
			status: 'failed',
			message: IMPORT_CLIENT_MESSAGES.invalid(
				'Line 5: Send the flight as a JSON object. A flight: surprise: Hm.'
			)
		});
	});

	it('shows the server’s detail on a 400 that lists no flight', async () => {
		const { fn } = fakeFetch(problem(400, { detail: 'The import is not valid.', errors: {} }));
		expect(await saveImport(fn, items)).toEqual({
			status: 'failed',
			message: CLIENT_MESSAGES.badRequest('The import is not valid.')
		});
	});

	it('fails with a message on a 400 that is not problem JSON', async () => {
		const { fn } = fakeFetch(new Response('Bad.', { status: 400 }));
		expect(await saveImport(fn, items)).toEqual({
			status: 'failed',
			message: CLIENT_MESSAGES.badRequest(undefined)
		});
	});

	it('fails with a message when problem JSON is not JSON', async () => {
		const { fn } = fakeFetch(
			new Response('{oops', {
				status: 409,
				headers: { 'content-type': 'application/problem+json' }
			})
		);
		expect(await saveImport(fn, items)).toEqual({
			status: 'failed',
			message: CLIENT_MESSAGES.badRequest(undefined)
		});
	});

	it('names the duplicates by their lines on a 409, saying what each repeats', async () => {
		const { fn } = fakeFetch(
			problem(409, {
				detail: IMPORT_MESSAGES.duplicates,
				duplicates: [
					{ index: 0, savedId: '3f2b8c1e-9d4a-4e7b-8a6c-0b1d2e3f4a5b' },
					{ index: 2, duplicateOf: 1 },
					{ index: 1, duplicateOf: 42 }
				]
			})
		);
		expect(await saveImport(fn, items)).toEqual({
			status: 'failed',
			message: IMPORT_CLIENT_MESSAGES.duplicates(
				'Line 2 is already saved. Line 9 repeats line 5. Line 5 repeats another flight of the file.'
			)
		});
	});

	it('shows the detail on a 409 that lists no duplicate', async () => {
		const { fn } = fakeFetch(problem(409, { detail: 'Conflict.' }));
		expect(await saveImport(fn, items)).toEqual({
			status: 'failed',
			message: CLIENT_MESSAGES.badRequest('Conflict.')
		});
	});

	it('names at most a set number of lines, and counts the rest', async () => {
		const many = Array.from({ length: MAX_NAMED_LINES + 3 }, (_, index) =>
			entry(index + 2, index + 1)
		);
		const { fn } = fakeFetch(
			problem(409, {
				duplicates: many.map((_, index) => ({ index, savedId: `saved-${index}` }))
			})
		);
		const result = await saveImport(fn, { flights: many, updates: [], activity: [] });
		if (result.status !== 'failed') throw new Error('The save was not refused.');
		expect(result.message).toContain(`Line ${MAX_NAMED_LINES + 1} is already saved.`);
		expect(result.message).not.toContain(`Line ${MAX_NAMED_LINES + 2} is already saved.`);
		expect(result.message).toContain('And 3 more.');
	});

	it('says the import is too large on a 413', async () => {
		const { fn } = fakeFetch(problem(413));
		const result = await saveImport(fn, items);
		expect(result).toEqual({ status: 'failed', message: IMPORT_CLIENT_MESSAGES.tooLarge });
		expect(IMPORT_CLIENT_MESSAGES.tooLarge).toContain(String(MAX_IMPORT_ITEMS));
	});

	it('says the flights may be saved, and how to check, when the network fails', async () => {
		const { fn } = fakeFetch(new TypeError('Failed to fetch'));
		expect(await saveImport(fn, items)).toEqual({
			status: 'failed',
			message: IMPORT_CLIENT_MESSAGES.network
		});
		expect(IMPORT_CLIENT_MESSAGES.network).toContain('shows as a duplicate');
	});

	it.each([
		[401, CLIENT_MESSAGES.refused],
		[403, CLIENT_MESSAGES.refused],
		[404, CLIENT_MESSAGES.notServed],
		[415, CLIENT_MESSAGES.notAccepted],
		[500, CLIENT_MESSAGES.serverError],
		[503, CLIENT_MESSAGES.serverError],
		[200, CLIENT_MESSAGES.unexpected(200)],
		[418, CLIENT_MESSAGES.unexpected(418)]
	])('fails with a message on a %i', async (status, message) => {
		const { fn } = fakeFetch(problem(status));
		expect(await saveImport(fn, items)).toEqual({ status: 'failed', message });
	});
});

describe('saveImport on a 404', () => {
	it('says the app was updated when the API version is not served', async () => {
		const { fn } = fakeFetch(problem(404, { type: UNSERVED_VERSION_TYPE }));
		expect(await saveImport(fn, items)).toEqual({
			status: 'failed',
			message: CLIENT_MESSAGES.updated
		});
	});

	it('keeps the wrong-address message for any other 404', async () => {
		const { fn } = fakeFetch(problem(404));
		expect(await saveImport(fn, items)).toEqual({
			status: 'failed',
			message: CLIENT_MESSAGES.notServed
		});
	});
});

describe('createImportSubmitter', () => {
	it('sends the flights and goes on to the list', async () => {
		const sent: ImportItems[] = [];
		let opened = 0;
		const submitter = createImportSubmitter({
			save: (items) => {
				sent.push(items);
				return Promise.resolve({ status: 'ok' });
			},
			onSaved: () => {
				opened += 1;
				return Promise.resolve();
			}
		});
		expect(await submitter.submit(items)).toEqual({ status: 'done' });
		expect(sent).toEqual([items]);
		expect(opened).toBe(1);
	});

	it('sends nothing when there is nothing to save', async () => {
		let calls = 0;
		const submitter = createImportSubmitter({
			save: () => {
				calls += 1;
				return Promise.resolve({ status: 'ok' });
			},
			onSaved: () => Promise.resolve()
		});
		expect(await submitter.submit({ flights: [], updates: [], activity: [] })).toEqual({
			status: 'ignored'
		});
		expect(calls).toBe(0);
	});

	it('sends activity alone, so that a file whose flights are all saved can save its activity', async () => {
		const sent: ImportItems[] = [];
		const submitter = createImportSubmitter({
			save: (value) => {
				sent.push(value);
				return Promise.resolve({ status: 'ok' });
			},
			onSaved: () => Promise.resolve()
		});
		const activityOnly = { flights: [], updates: [], activity: mixed.activity };
		expect(await submitter.submit(activityOnly)).toEqual({ status: 'done' });
		expect(sent).toEqual([activityOnly]);
	});

	it('shows the message of a save that failed, and does not go on to the list', async () => {
		let opened = 0;
		const submitter = createImportSubmitter({
			save: () => Promise.resolve({ status: 'failed', message: 'Refused.' }),
			onSaved: () => {
				opened += 1;
				return Promise.resolve();
			}
		});
		expect(await submitter.submit(items)).toEqual({ status: 'message', message: 'Refused.' });
		expect(opened).toBe(0);
	});

	it('says the flights were saved when the list does not open, and never sends them again', async () => {
		let calls = 0;
		const submitter = createImportSubmitter({
			save: () => {
				calls += 1;
				return Promise.resolve({ status: 'ok' });
			},
			onSaved: () => Promise.reject(new Error('No navigation.'))
		});
		expect(submitter.saved).toBe(false);
		expect(await submitter.submit(items)).toEqual({
			status: 'saved',
			message: IMPORT_CLIENT_MESSAGES.saved
		});
		expect(submitter.saved).toBe(true);
		expect(submitter.busy).toBe(false);
		expect(await submitter.submit(items)).toEqual({ status: 'ignored' });
		expect(calls).toBe(1);
	});

	it('stays unsaved after a failure, so that Save MAY be tried again', async () => {
		const submitter = createImportSubmitter({
			save: () => Promise.resolve({ status: 'failed', message: 'Refused.' }),
			onSaved: () => Promise.resolve()
		});
		await submitter.submit(items);
		expect(submitter.saved).toBe(false);
	});

	it('ignores a second Save while one is in flight, until the list has opened', async () => {
		const answer = deferred<ImportResult>();
		const navigation = deferred();
		const busy: boolean[] = [];
		let calls = 0;
		const submitter = createImportSubmitter({
			save: () => {
				calls += 1;
				return answer.promise;
			},
			onSaved: () => navigation.promise,
			onBusyChange: (value) => busy.push(value)
		});

		const first = submitter.submit(items);
		expect(submitter.busy).toBe(true);
		expect(await submitter.submit(items)).toEqual({ status: 'ignored' });

		answer.resolve({ status: 'ok' });
		await Promise.resolve();
		await Promise.resolve();
		// The answer is in, but the list has not opened, so a click still does nothing.
		expect(submitter.busy).toBe(true);
		expect(await submitter.submit(items)).toEqual({ status: 'ignored' });

		navigation.resolve();
		expect(await first).toEqual({ status: 'done' });
		expect(submitter.busy).toBe(false);
		expect(calls).toBe(1);
		expect(busy).toEqual([true, false]);
	});

	it('clears the flag after a failure, so that Save can be tried again', async () => {
		const submitter = createImportSubmitter({
			save: () => Promise.resolve({ status: 'failed', message: 'Refused.' }),
			onSaved: () => Promise.resolve()
		});
		await submitter.submit(items);
		expect(submitter.busy).toBe(false);
		expect(await submitter.submit(items)).toEqual({ status: 'message', message: 'Refused.' });
	});
});

describe('corrections of saved flights (card #66)', () => {
	const SAVED_ID = '3f2b8c1e-9d4a-4e7b-8a6c-0b1d2e3f4a5b';

	/** A changed flight of the preview, on the given line, whose saved flight had 450 and no PQF. */
	function changedEntry(line: number, flightNumber: number, savedId = SAVED_ID): ChangedFlight {
		return { ...entry(line, flightNumber), savedId, savedPqp: 450, savedPqf: false };
	}

	const withUpdates: ImportItems = {
		flights: [entry(2, 9999)],
		updates: [changedEntry(3, 9998)],
		activity: [activityEntry(4, 605)]
	};

	it('sends each changed flight as an update, with the saved values as the previous ones', async () => {
		const { fn, calls } = fakeFetch(jsonAnswer(201));
		expect(await saveImport(fn, withUpdates)).toEqual({ status: 'ok' });
		const body: unknown = JSON.parse(calls[0].init?.body as string);
		expect(body).toMatchObject({
			flights: [withUpdates.flights[0].flight],
			updates: [{ id: SAVED_ID, pqp: 500, pqf: true, previousPqp: 450, previousPqf: false }]
		});
		expect(updateJson(withUpdates.updates[0])).toEqual({
			id: SAVED_ID,
			pqp: 500,
			pqf: true,
			previousPqp: 450,
			previousPqf: false
		});
		// The server reads exactly what is sent.
		expect(parseImportJson(body)).toMatchObject({
			ok: true,
			updates: [{ id: SAVED_ID, pqp: 500, pqf: true, previousPqp: 450, previousPqf: false }]
		});
	});

	it('names a stale update by its line on a 409, with the message for a changed flight', async () => {
		const { fn } = fakeFetch(
			problem(409, {
				duplicates: [{ index: 0, savedId: 'saved-0' }],
				activityDuplicates: [],
				updateConflicts: [
					{ index: 0, id: SAVED_ID },
					{ index: 7, id: SAVED_ID }
				]
			})
		);
		expect(await saveImport(fn, withUpdates)).toEqual({
			status: 'failed',
			message: IMPORT_CLIENT_MESSAGES.changed(
				'Line 2 is already saved. Line 3: the PQP or PQF of the saved flight it corrects changed, or the flight was deleted, after the preview was made. A correction: the PQP or PQF of the saved flight it corrects changed, or the flight was deleted, after the preview was made.'
			)
		});
	});

	it('names an invalid update by its line on a 400', async () => {
		const { fn } = fakeFetch(
			problem(400, {
				invalid: [],
				invalidActivity: [],
				invalidUpdates: [
					{
						index: 0,
						detail: IMPORT_MESSAGES.invalidUpdate,
						errors: { pqp: MESSAGES.pqp, previousPqf: 'Send this field as true or false.' }
					}
				]
			})
		);
		expect(await saveImport(fn, withUpdates)).toEqual({
			status: 'failed',
			message: IMPORT_CLIENT_MESSAGES.invalid(
				`Line 3: PQP: ${MESSAGES.pqp} Saved PQF: Send this field as true or false.`
			)
		});
	});

	it('sends corrections alone, so that a file whose flights are all saved can correct them', async () => {
		const sent: ImportItems[] = [];
		const submitter = createImportSubmitter({
			save: (value) => {
				sent.push(value);
				return Promise.resolve({ status: 'ok' });
			},
			onSaved: () => Promise.resolve()
		});
		const updatesOnly = { flights: [], updates: withUpdates.updates, activity: [] };
		expect(await submitter.submit(updatesOnly)).toEqual({ status: 'done' });
		expect(sent).toEqual([updatesOnly]);
	});
});
