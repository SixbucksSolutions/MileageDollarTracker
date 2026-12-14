import { isHttpError } from '@sveltejs/kit';
import { describe, expect, it } from 'vitest';
import { flightsPath, pqpActivityPath } from './api.ts';
import type { ApiFetch } from './api-client.ts';
import { readImportKeys, savedActivityOldestFirstOf, savedFlightsOf } from './import-reads.ts';

// Every value is fictional: made-up flights and activity on dates far in the future.

/** A flight as `GET .../flights` sends it. */
function flightJson(id: string, departureDate: string, pqp: number, pqf: boolean) {
	return {
		id,
		departureDate,
		origin: 'SFO',
		destination: 'ORD',
		airline: 'UA',
		flightNumber: 9999,
		cabin: null,
		fareClass: null,
		priceCents: null,
		currency: 'USD',
		pqp,
		pqf,
		flownMiles: null
	};
}

/** An activity row as `GET .../pqp-activity` sends it. */
function activityJson(id: string, activityDate: string, pqp: number) {
	return { id, activityDate, description: 'A fictional seat purchase', pqp, pqf: 0 };
}

const FLIGHTS = [
	flightJson('f3', '2099-01-02', 500, true),
	flightJson('f2', '2099-01-01', 250, false),
	{ ...flightJson('f1', '2099-01-01', 500, true), flightNumber: null }
];

const ACTIVITY = [
	activityJson('a3', '2099-01-02', 60.5),
	activityJson('a2', '2099-01-01', -12.3),
	activityJson('a1', '2099-01-01', 2.3)
];

function json(body: unknown, status = 200): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'content-type': 'application/json' }
	});
}

/** A fake `fetch` that answers the two lists with the given bodies, and records what it was asked. */
function fakeFetch(flights: unknown, activity: unknown, calls: [string, RequestInit][] = []) {
	const fetchFn: ApiFetch = (input, init = {}) => {
		calls.push([input, init]);
		if (input === flightsPath()) return Promise.resolve(json(flights));
		if (input === pqpActivityPath()) return Promise.resolve(json(activity));
		return Promise.resolve(new Response('', { status: 404 }));
	};
	return fetchFn;
}

/** The status of SvelteKit's `error` that a read threw. */
async function statusOf(read: Promise<unknown>): Promise<number> {
	try {
		await read;
	} catch (thrown) {
		if (isHttpError(thrown)) return thrown.status;
		throw thrown;
	}
	throw new Error('The read did not fail.');
}

describe('savedFlightsOf', () => {
	it('keeps the API’s order and only the key, the PQP and the PQF of each flight', () => {
		expect(savedFlightsOf(FLIGHTS)).toEqual([
			{
				id: 'f3',
				departureDate: '2099-01-02',
				flightNumber: 9999,
				origin: 'SFO',
				destination: 'ORD',
				pqp: 500,
				pqf: true
			},
			{
				id: 'f2',
				departureDate: '2099-01-01',
				flightNumber: 9999,
				origin: 'SFO',
				destination: 'ORD',
				pqp: 250,
				pqf: false
			},
			{
				id: 'f1',
				departureDate: '2099-01-01',
				flightNumber: null,
				origin: 'SFO',
				destination: 'ORD',
				pqp: 500,
				pqf: true
			}
		]);
	});

	it('gives no flights for an empty list', () => {
		expect(savedFlightsOf([])).toEqual([]);
	});

	it.each([
		['an object', { flights: FLIGHTS }],
		['a list holding null', [null]],
		['a flight without an id', [{ ...FLIGHTS[0], id: undefined }]],
		['a flight number that is a string', [{ ...FLIGHTS[0], flightNumber: '9999' }]],
		['a PQP that is a string', [{ ...FLIGHTS[0], pqp: '500' }]],
		['a PQF that is a number', [{ ...FLIGHTS[0], pqf: 1 }]]
	])('refuses %s, so that no flight is dropped unseen', (_, body) => {
		expect(() => savedFlightsOf(body)).toThrow();
	});
});

describe('savedActivityOldestFirstOf', () => {
	it('reverses the API’s newest-first list and gives each row’s PQP in tenths', () => {
		expect(savedActivityOldestFirstOf(ACTIVITY)).toEqual([
			{
				id: 'a1',
				activityDate: '2099-01-01',
				description: 'A fictional seat purchase',
				pqpTenths: 23
			},
			{
				id: 'a2',
				activityDate: '2099-01-01',
				description: 'A fictional seat purchase',
				pqpTenths: -123
			},
			{
				id: 'a3',
				activityDate: '2099-01-02',
				description: 'A fictional seat purchase',
				pqpTenths: 605
			}
		]);
	});

	it('gives back the stored tenths of every PQP from -2,000 to 2,000, through the JSON', () => {
		for (let tenths = -20000; tenths <= 20000; tenths += 1) {
			const sent: unknown = JSON.parse(
				JSON.stringify([activityJson('a', '2099-01-01', tenths / 10)])
			);
			expect(savedActivityOldestFirstOf(sent)[0].pqpTenths).toBe(tenths);
		}
	});

	it.each([
		['an object', { activity: ACTIVITY }],
		['a list holding a string', ['a1']],
		['a row without a description', [{ ...ACTIVITY[0], description: undefined }]],
		['a PQP that is a string', [{ ...ACTIVITY[0], pqp: '60.5' }]],
		['a PQP that is null', [{ ...ACTIVITY[0], pqp: null }]]
	])('refuses %s, so that no row is dropped unseen', (_, body) => {
		expect(() => savedActivityOldestFirstOf(body)).toThrow();
	});
});

describe('readImportKeys', () => {
	it('reads both lists with a GET that follows no redirect, at the served API date', async () => {
		const calls: [string, RequestInit][] = [];
		const read = await readImportKeys(fakeFetch(FLIGHTS, ACTIVITY, calls));
		expect(read).toEqual({
			saved: savedFlightsOf(FLIGHTS),
			savedActivity: savedActivityOldestFirstOf(ACTIVITY)
		});
		expect(calls.map(([path]) => path).sort()).toEqual([flightsPath(), pqpActivityPath()].sort());
		for (const [, init] of calls) {
			expect(init).toMatchObject({ method: 'GET', redirect: 'manual' });
		}
	});

	it('fails with a 502 when a list does not have the API’s shape', async () => {
		expect(await statusOf(readImportKeys(fakeFetch([{ id: 'f1' }], ACTIVITY)))).toBe(502);
		expect(await statusOf(readImportKeys(fakeFetch(FLIGHTS, [{ id: 'a1' }])))).toBe(502);
	});

	it('fails with the answer’s status when a read fails', async () => {
		const failing: ApiFetch = (input) =>
			Promise.resolve(
				input === pqpActivityPath()
					? new Response('{}', {
							status: 500,
							headers: { 'content-type': 'application/problem+json' }
						})
					: json(FLIGHTS)
			);
		expect(await statusOf(readImportKeys(failing))).toBe(500);
	});
});
