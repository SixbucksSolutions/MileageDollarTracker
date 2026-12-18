import { describe, expect, it } from 'vitest';
import { isHttpError } from '@sveltejs/kit';
import { flightPath, flightsPath, ticketPath } from './api.ts';
import {
	FLIGHT_NOT_FOUND,
	parseFlight,
	parseFlights,
	parseFlightTicket,
	readEditFlight,
	readFlights
} from './flight-reads.ts';

// Every value is fictional: made-up routes on dates far in the future.
const apiFlight = {
	id: '3f2b8c1e-9d4a-4e7b-8a6c-0b1d2e3f4a5b',
	departureDate: '2199-11-30',
	origin: 'SFO',
	destination: 'ORD',
	airline: 'UA',
	flightNumber: 4321,
	cabin: 'premium_economy',
	fareClass: 'Q',
	priceCents: 12345,
	currency: 'USD',
	pqp: 678,
	pqf: true,
	flownMiles: 910,
	estimatedPriceCents: null,
	ticketId: null
};

const TICKET_ID = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';

function json(body: unknown, status = 200): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'content-type': 'application/json' }
	});
}

function problem(status: number, detail: string): Response {
	return new Response(JSON.stringify({ type: 'about:blank', title: 'x', status, detail }), {
		status,
		headers: { 'content-type': 'application/problem+json' }
	});
}

/** A fake `fetch` that answers one response, and records the paths it was asked for. */
function fakeFetch(response: () => Response | Promise<Response>) {
	const paths: string[] = [];
	const fetchFn = async (path: string) => {
		paths.push(path);
		return response();
	};
	return { fetchFn, paths };
}

async function thrown(run: () => Promise<unknown>): Promise<unknown> {
	try {
		await run();
	} catch (e) {
		return e;
	}
	throw new Error('Nothing was thrown.');
}

async function expectHttpError(run: () => Promise<unknown>, status: number, message?: string) {
	const e = await thrown(run);
	expect(isHttpError(e)).toBe(true);
	if (!isHttpError(e)) return;
	expect(e.status).toBe(status);
	if (message !== undefined) expect(e.body.message).toBe(message);
}

describe('parseFlight', () => {
	it('reads every field the API sends, field by field', () => {
		expect(parseFlight(apiFlight)).toEqual(apiFlight);
	});

	it('reads the null of every field that can be unknown', () => {
		const unknown = {
			...apiFlight,
			flightNumber: null,
			cabin: null,
			fareClass: null,
			priceCents: null,
			flownMiles: null
		};
		expect(parseFlight(unknown)).toEqual(unknown);
	});

	it('reads an estimate for a flight with no price, and a share for a flight on a ticket (card #181)', () => {
		const estimated = { ...apiFlight, priceCents: null, estimatedPriceCents: 67800 };
		expect(parseFlight(estimated)).toEqual(estimated);
		const ticketed = { ...apiFlight, priceCents: 0, ticketId: TICKET_ID };
		expect(parseFlight(ticketed)).toEqual(ticketed);
		const noMiles = { ...apiFlight, flownMiles: 0 };
		expect(parseFlight(noMiles)).toEqual(noMiles);
	});

	it.each<[string, Record<string, unknown>]>([
		['a price and an estimate', { estimatedPriceCents: 100 }],
		['an estimate of zero', { priceCents: null, estimatedPriceCents: 0 }],
		['a negative estimate', { priceCents: null, estimatedPriceCents: -100 }],
		['a fractional estimate', { priceCents: null, estimatedPriceCents: 1.5 }],
		['an estimate as text', { priceCents: null, estimatedPriceCents: '100' }],
		['a negative price', { priceCents: -1 }],
		['a ticket and no share', { priceCents: null, ticketId: TICKET_ID }],
		[
			'a ticket and an estimate',
			{ priceCents: null, estimatedPriceCents: 100, ticketId: TICKET_ID }
		],
		['a ticket id in upper case', { ticketId: TICKET_ID.toUpperCase() }],
		['a ticket id that is not a UUID', { ticketId: 'ticket' }],
		['a ticket id as a number', { ticketId: 5 }],
		['negative flown miles', { flownMiles: -1 }]
	])('refuses a flight with %s (card #181)', (_, change) => {
		expect(() => parseFlight({ ...apiFlight, ...change })).toThrow(TypeError);
	});

	it.each(['economy', 'premium_economy', 'premium_plus', 'business', 'first'])(
		'reads the cabin %s (card #168)',
		(cabin) => {
			expect(parseFlight({ ...apiFlight, cabin })).toEqual({ ...apiFlight, cabin });
		}
	);

	it.each(['Premium Plus', 'premium plus', 'PREMIUM_PLUS'])('refuses the cabin %j', (cabin) => {
		expect(() => parseFlight({ ...apiFlight, cabin })).toThrow(TypeError);
	});

	it('ignores a key the API adds later, and keeps the ones the pages use', () => {
		expect(parseFlight({ ...apiFlight, addedLater: 1 })).toEqual(apiFlight);
	});

	it.each(Object.keys(apiFlight))('refuses a flight that lacks %s', (key) => {
		const { [key]: _left, ...rest } = apiFlight as Record<string, unknown>;
		void _left;
		expect(() => parseFlight(rest)).toThrow(TypeError);
	});

	it.each([
		['id', 5],
		['departureDate', null],
		['origin', 1],
		['destination', null],
		['airline', null],
		['flightNumber', '4321'],
		['cabin', 'steerage'],
		['cabin', 1],
		['fareClass', 1],
		['priceCents', '12345'],
		['priceCents', 1.5],
		['currency', null],
		['pqp', null],
		['pqp', '678'],
		['pqf', 'on'],
		['pqf', 1],
		['flownMiles', '910']
	])('refuses %s set to %j', (key, value) => {
		expect(() => parseFlight({ ...apiFlight, [key]: value })).toThrow(TypeError);
	});

	it.each([null, 'flight', 7, [apiFlight]])('refuses %j, which is not an object', (body) => {
		expect(() => parseFlight(body)).toThrow(TypeError);
	});
});

describe('parseFlightTicket', () => {
	const ticket = {
		id: TICKET_ID,
		airfareCents: 128450,
		flights: [
			{ id: apiFlight.id, shareCents: 39782 },
			{ id: '7c0d1e2f-3a4b-4c5d-9e6f-1a2b3c4d5e6f', shareCents: 88668 }
		]
	};

	it('reads the airfare and the number of flights, and words them as the pages do', () => {
		expect(parseFlightTicket(ticket)).toEqual({
			id: TICKET_ID,
			airfareCents: 128450,
			flights: 2,
			label: '$1,284.50, 2 flights'
		});
		expect(
			parseFlightTicket({ ...ticket, flights: [{ id: apiFlight.id, shareCents: 128450 }] }).label
		).toBe('$1,284.50, 1 flight');
	});

	it.each<[string, unknown]>([
		['a ticket that is not an object', []],
		['no id', { ...ticket, id: undefined }],
		['an id that is not a UUID', { ...ticket, id: 'abc' }],
		['a zero airfare', { ...ticket, airfareCents: 0 }],
		['an airfare of text', { ...ticket, airfareCents: '128450' }],
		['no flights', { ...ticket, flights: [] }],
		['flights that are not a list', { ...ticket, flights: 2 }],
		['a flight with no share', { ...ticket, flights: [{ id: apiFlight.id }] }],
		['a negative share', { ...ticket, flights: [{ id: apiFlight.id, shareCents: -1 }] }]
	])('refuses %s', (_name, body) => {
		expect(() => parseFlightTicket(body)).toThrow(TypeError);
	});
});

describe('parseFlights', () => {
	it('keeps the API’s order and reads an empty list', () => {
		const second = { ...apiFlight, id: '7c0d1e2f-3a4b-4c5d-9e6f-1a2b3c4d5e6f' };
		expect(parseFlights([apiFlight, second]).map((f) => f.id)).toEqual([apiFlight.id, second.id]);
		expect(parseFlights([])).toEqual([]);
	});

	it('refuses a body that is not an array, or has a bad flight', () => {
		expect(() => parseFlights({ flights: [] })).toThrow(TypeError);
		expect(() => parseFlights([apiFlight, { ...apiFlight, pqf: 'no' }])).toThrow(TypeError);
	});
});

describe('readFlights', () => {
	it('reads the flight collection with one GET and returns the list as sent', async () => {
		const { fetchFn, paths } = fakeFetch(() => json([apiFlight]));
		expect(await readFlights(fetchFn)).toEqual([apiFlight]);
		expect(paths).toEqual([flightsPath()]);
	});

	it('gives the error page a 502 for a list of the wrong shape', async () => {
		const { fetchFn } = fakeFetch(() => json({ flights: [] }));
		await expectHttpError(() => readFlights(fetchFn), 502);
	});

	it('gives the error page a message for a failure, and does not catch it', async () => {
		await expectHttpError(() => readFlights(fakeFetch(() => problem(500, 'x')).fetchFn), 500);
		await expectHttpError(() => readFlights(fakeFetch(() => problem(404, 'x')).fetchFn), 404);
		const failing = () => Promise.reject(new TypeError('fetch failed'));
		await expectHttpError(() => readFlights(failing), 503);
	});
});

describe('readEditFlight', () => {
	it('reads one flight and returns the form’s text and the flight’s currency', async () => {
		const { fetchFn, paths } = fakeFetch(() => json({ ...apiFlight, currency: 'EUR' }));
		expect(await readEditFlight(fetchFn, apiFlight.id)).toEqual({
			values: {
				departureDate: '2199-11-30',
				origin: 'SFO',
				destination: 'ORD',
				flightNumber: '4321',
				cabin: 'premium_economy',
				fareClass: 'Q',
				priceCents: '123.45',
				pqp: '678',
				pqf: 'on'
			},
			currency: 'EUR',
			ticket: null,
			// 678 PQP over $123.45 is 5.49 PQP per dollar, and $123.45 over 910 miles is 14 cents a mile.
			ratios: { flownMiles: 910, pqpPerDollarHundredths: 549, centsPerMile: 14 }
		});
		expect(paths).toEqual([flightPath(apiFlight.id)]);
	});

	it('shows a flight with nothing known as empty text, and an unticked PQF', async () => {
		const bare = {
			...apiFlight,
			flightNumber: null,
			cabin: null,
			fareClass: null,
			priceCents: null,
			flownMiles: null,
			pqf: false
		};
		const data = await readEditFlight(fakeFetch(() => json(bare)).fetchFn, apiFlight.id);
		expect(data.values).toEqual({
			departureDate: '2199-11-30',
			origin: 'SFO',
			destination: 'ORD',
			flightNumber: '',
			cabin: '',
			fareClass: '',
			priceCents: '',
			pqp: '678',
			pqf: ''
		});
		// With no price and no miles there is nothing behind a ratio, so each is left out (card #185).
		expect(data.ratios).toEqual({
			flownMiles: null,
			pqpPerDollarHundredths: null,
			centsPerMile: null
		});
	});

	it('never puts an estimate in the form’s price, and gives a $ per mile with no PQP per $ (card #185)', async () => {
		const estimated = { ...apiFlight, priceCents: null, estimatedPriceCents: 67800 };
		const data = await readEditFlight(fakeFetch(() => json(estimated)).fetchFn, apiFlight.id);
		expect(data.values.priceCents).toBe('');
		expect(data.ticket).toBeNull();
		// $678.00 over 910 miles is 74.5 cents a mile, rounded up.
		expect(data.ratios).toEqual({
			flownMiles: 910,
			pqpPerDollarHundredths: null,
			centsPerMile: 75
		});
	});

	it('reads the ticket of a flight on one with one more read, and shows the share as its price (card #185)', async () => {
		const ticketed = { ...apiFlight, priceCents: 39782, ticketId: TICKET_ID };
		const ticket = {
			id: TICKET_ID,
			airfareCents: 128450,
			flights: [
				{ id: apiFlight.id, shareCents: 39782 },
				{ id: '7c0d1e2f-3a4b-4c5d-9e6f-1a2b3c4d5e6f', shareCents: 88668 }
			]
		};
		const paths: string[] = [];
		const fetchFn = (path: string) => {
			paths.push(path);
			return Promise.resolve(json(path === ticketPath(TICKET_ID) ? ticket : ticketed));
		};
		const data = await readEditFlight(fetchFn, apiFlight.id);
		expect(paths).toEqual([flightPath(apiFlight.id), ticketPath(TICKET_ID)]);
		expect(data.ticket).toEqual({
			id: TICKET_ID,
			airfareCents: 128450,
			flights: 2,
			label: '$1,284.50, 2 flights'
		});
		expect(data.values.priceCents).toBe('397.82');
	});

	it('does not catch a failed read of the ticket, and words a missing ticket', async () => {
		const ticketed = { ...apiFlight, priceCents: 39782, ticketId: TICKET_ID };
		const answer = (ticket: () => Response) => (path: string) =>
			Promise.resolve(path === ticketPath(TICKET_ID) ? ticket() : json(ticketed));
		await expectHttpError(
			() =>
				readEditFlight(
					answer(() => problem(404, 'x')),
					apiFlight.id
				),
			404,
			'Ticket not found.'
		);
		await expectHttpError(
			() =>
				readEditFlight(
					answer(() => problem(500, 'x')),
					apiFlight.id
				),
			500
		);
		await expectHttpError(
			() =>
				readEditFlight(
					answer(() => json({ id: 1 })),
					apiFlight.id
				),
			502
		);
	});

	it('answers "Flight not found." to the API’s 404', async () => {
		const { fetchFn } = fakeFetch(() => problem(404, 'Flight not found.'));
		await expectHttpError(() => readEditFlight(fetchFn, apiFlight.id), 404, FLIGHT_NOT_FOUND);
		expect(FLIGHT_NOT_FOUND).toBe('Flight not found.');
	});

	const badIds = [
		'1',
		'5',
		'0',
		'-1',
		'abc',
		'..',
		'.',
		'',
		' ',
		apiFlight.id.toUpperCase(),
		`${apiFlight.id}\n`,
		`{${apiFlight.id}}`,
		apiFlight.id.replaceAll('-', ''),
		'3f2b8c1e-9d4a-3e7b-8a6c-0b1d2e3f4a5b'
	];

	it.each(badIds)('answers 404 to the id %j without asking the API', async (id) => {
		const { fetchFn, paths } = fakeFetch(() => json(apiFlight));
		await expectHttpError(() => readEditFlight(fetchFn, id), 404, FLIGHT_NOT_FOUND);
		expect(paths).toEqual([]);
	});

	it('does not catch what the read throws', async () => {
		await expectHttpError(
			() => readEditFlight(fakeFetch(() => problem(500, 'x')).fetchFn, apiFlight.id),
			500
		);
		await expectHttpError(
			() => readEditFlight(fakeFetch(() => json({ id: apiFlight.id })).fetchFn, apiFlight.id),
			502
		);
	});
});
