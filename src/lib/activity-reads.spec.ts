import { describe, expect, it } from 'vitest';
import { isHttpError } from '@sveltejs/kit';
import {
	ACTIVITY_NOT_FOUND,
	activityFromJson,
	activityListFromJson,
	readActivity,
	readActivityList
} from './activity-reads.ts';
import { API_MESSAGES } from './api-client.ts';
import { activityToFormValues, formatPqp, pqpToInputText } from './activity-display.ts';
import { pqpActivityItemPath, pqpActivityPath } from './api.ts';
import { PQP_ACTIVITY_NOT_FOUND } from './server/pqp-activity-id.ts';
import { pqpFromTenths } from './pqp-activity-rules.ts';

// Every row is fictional, on dates far in the future.
const ID = '3f2b8c1e-9d4a-4e7b-8a6c-0b1d2e3f4a5b';
const row = {
	id: ID,
	activityDate: '2099-01-01',
	description: 'Fictional purchase',
	pqp: 250,
	pqf: 0,
	annualRecurring: false
};

function jsonAnswer(status: number, body: unknown): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'content-type': 'application/json' }
	});
}

function problemAnswer(status: number, detail: string): Response {
	return new Response(JSON.stringify({ type: 'about:blank', status, detail }), {
		status,
		headers: { 'content-type': 'application/problem+json' }
	});
}

/** A fake `fetch` that answers every request with one answer, and keeps what it was asked. */
function fakeFetch(answer: () => Response | Promise<Response>) {
	const calls: { path: string; init: RequestInit | undefined }[] = [];
	const fetchFn = async (path: string, init?: RequestInit) => {
		calls.push({ path, init });
		return answer();
	};
	return { fetchFn, calls };
}

/** Runs a read that is expected to throw, and returns what it threw. */
async function thrown(run: () => Promise<unknown>): Promise<unknown> {
	try {
		await run();
	} catch (e) {
		return e;
	}
	throw new Error('The read did not throw.');
}

describe('the conversion of PQP to tenths', () => {
	it.each([
		[0.1, 1, '0.1'],
		[-12.5, -125, '-12.5'],
		[1250.5, 12505, '1250.5'],
		[999999.9, 9999999, '999999.9'],
		[-0.3, -3, '-0.3'],
		[250, 2500, '250']
	])('turns %d PQP into %d tenths exactly, and shows it as before', (pqp, tenths, text) => {
		const read = activityFromJson({ ...row, pqp });
		expect(read.pqpTenths).toBe(tenths);
		expect(Object.is(read.pqpTenths, -0)).toBe(false);
		// What the server's stored row drew for these tenths, which the page still draws.
		expect(pqpToInputText(read.pqpTenths)).toBe(text);
		expect(activityToFormValues(read).pqp).toBe(text);
		// The API's own conversion from tenths gives the JSON number back.
		expect(pqpFromTenths(tenths)).toBe(pqp);
	});

	it('shows the list text for the same tenths as the stored row did', () => {
		const shown = [1250.5, 250, -12.5, -1000000, 0.1].map((pqp) =>
			formatPqp(activityFromJson({ ...row, pqp }).pqpTenths)
		);
		expect(shown).toEqual(['1,250.5', '250', '-12.5', '-1,000,000', '0.1']);
	});

	it.each([12.25, 0.05, 1e-7, Number.NaN, Number.POSITIVE_INFINITY, 1e300])(
		'refuses %d, which is not a whole number of tenths',
		(pqp) => {
			expect(() => activityFromJson({ ...row, pqp })).toThrow();
		}
	);
});

describe('reading a row', () => {
	it('reads every field, with the PQF as a boolean', () => {
		expect(activityFromJson({ ...row, pqf: 1 })).toEqual({
			id: ID,
			activityDate: '2099-01-01',
			description: 'Fictional purchase',
			pqpTenths: 2500,
			pqf: true,
			annualRecurring: false
		});
		expect(activityFromJson(row).pqf).toBe(false);
		expect(activityFromJson({ ...row, annualRecurring: true }).annualRecurring).toBe(true);
	});

	it.each([
		['a missing id', { ...row, id: undefined }],
		['a numeric date', { ...row, activityDate: 20990101 }],
		['a missing description', { ...row, description: undefined }],
		['a PQP as text', { ...row, pqp: '250' }],
		['a missing PQP', { ...row, pqp: undefined }],
		['a PQF of 2', { ...row, pqf: 2 }],
		['a PQF as a boolean', { ...row, pqf: true }],
		['a missing PQF', { ...row, pqf: undefined }],
		['a mark of 1', { ...row, annualRecurring: 1 }],
		['a missing mark', { ...row, annualRecurring: undefined }],
		['null', null],
		['an array', [row]],
		['text', 'row']
	])('refuses %s', (_name, body) => {
		expect(() => activityFromJson(body)).toThrow();
	});

	it('refuses a list that is not an array', () => {
		expect(() => activityListFromJson({ rows: [row] })).toThrow();
		expect(activityListFromJson([])).toEqual([]);
	});
});

describe('readActivityList', () => {
	it('sends a GET to the collection and keeps the API’s order', async () => {
		const newer = {
			...row,
			id: 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d',
			activityDate: '2099-06-01'
		};
		const { fetchFn, calls } = fakeFetch(() => jsonAnswer(200, [newer, row]));
		const rows = await readActivityList(fetchFn);
		expect(rows.map((r) => r.id)).toEqual([newer.id, ID]);
		expect(calls).toHaveLength(1);
		expect(calls[0].path).toBe(pqpActivityPath());
		expect(calls[0].init?.method).toBe('GET');
		expect(calls[0].init?.redirect).toBe('manual');
	});

	it('gives an empty list for an empty answer', async () => {
		const { fetchFn } = fakeFetch(() => jsonAnswer(200, []));
		expect(await readActivityList(fetchFn)).toEqual([]);
	});

	it('answers 502 for a body that is not rows, and shows the error page’s message', async () => {
		const { fetchFn } = fakeFetch(() => jsonAnswer(200, { rows: [] }));
		const e = await thrown(() => readActivityList(fetchFn));
		expect(isHttpError(e) && e.status).toBe(502);
		expect(isHttpError(e) && e.body.message).toBe(API_MESSAGES.unexpected(200));
	});

	it('throws the read’s error for a 500, and for a network failure', async () => {
		const failing = fakeFetch(() => problemAnswer(500, 'x'));
		const e = await thrown(() => readActivityList(failing.fetchFn));
		expect(isHttpError(e) && e.status).toBe(500);
		const e2 = await thrown(() =>
			readActivityList(() => {
				throw new TypeError('network');
			})
		);
		expect(isHttpError(e2) && e2.status).toBe(503);
	});
});

describe('readActivity', () => {
	it('sends a GET to the row’s path and reads it', async () => {
		const { fetchFn, calls } = fakeFetch(() => jsonAnswer(200, row));
		expect(await readActivity(fetchFn, ID)).toMatchObject({ id: ID, pqpTenths: 2500 });
		expect(calls[0].path).toBe(pqpActivityItemPath(ID));
	});

	it('words a missing row as the server’s load did, with a 404', async () => {
		const { fetchFn } = fakeFetch(() => problemAnswer(404, ACTIVITY_NOT_FOUND));
		const e = await thrown(() => readActivity(fetchFn, ID));
		expect(isHttpError(e) && e.status).toBe(404);
		expect(isHttpError(e) && e.body.message).toBe('PQP activity not found.');
	});

	it('uses the same words as the API’s own 404', () => {
		expect(ACTIVITY_NOT_FOUND).toBe(PQP_ACTIVITY_NOT_FOUND);
	});

	it('percent-encodes an id that is not a UUID, so that it stays one path segment', async () => {
		const { fetchFn, calls } = fakeFetch(() => problemAnswer(404, ACTIVITY_NOT_FOUND));
		await thrown(() => readActivity(fetchFn, '../x?y'));
		expect(calls[0].path).toBe(pqpActivityItemPath('../x?y'));
		expect(calls[0].path).not.toContain('?');
	});
});
