import { isHttpError } from '@sveltejs/kit';
import { describe, expect, it } from 'vitest';
import { flightPath, flightsPath, ticketPath } from './api.ts';
import type { ReadFlight } from './flight-reads.ts';
import {
	TICKET_NOT_FOUND,
	parseTicket,
	pickableFlights,
	readEditTicket,
	readNewTicket
} from './ticket-reads.ts';

// Every value is fictional: made-up ids, routes on dates far in the future, and made-up amounts.
const TICKET = '00000000-0000-4000-8000-0000000000e1';
const OTHER_TICKET = '00000000-0000-4000-8000-0000000000e2';
const FREE = '00000000-0000-4000-8000-0000000000f1';
const OWN = '00000000-0000-4000-8000-0000000000f2';
const TAKEN = '00000000-0000-4000-8000-0000000000f3';

function flightJson(id: string, ticketId: string | null, extra: Record<string, unknown> = {}) {
	return {
		id,
		departureDate: '2199-05-20',
		origin: 'ORD',
		destination: 'DEN',
		airline: 'UA',
		flightNumber: 4101,
		cabin: 'business',
		fareClass: 'J',
		priceCents: ticketId === null ? null : 1000,
		currency: 'USD',
		pqp: 300,
		pqf: true,
		flownMiles: 888,
		estimatedPriceCents: ticketId === null ? 30000 : null,
		ticketId,
		...extra
	};
}

const FLIGHTS = [flightJson(FREE, null), flightJson(OWN, TICKET), flightJson(TAKEN, OTHER_TICKET)];
const TICKET_JSON = {
	id: TICKET,
	airfareCents: 128450,
	flights: [{ id: OWN, shareCents: 128450 }]
};

/** A `fetch` that answers each path with its JSON and records what was asked. */
function fakeFetch(answers: Record<string, unknown>) {
	const asked: string[] = [];
	const fetchFn = (path: string): Promise<Response> => {
		asked.push(path);
		const answer = answers[path];
		if (answer instanceof Response) return Promise.resolve(answer);
		if (answer === undefined) return Promise.resolve(new Response('', { status: 404 }));
		return Promise.resolve(
			new Response(JSON.stringify(answer), {
				status: 200,
				headers: { 'content-type': 'application/json' }
			})
		);
	};
	return { fetchFn, asked };
}

async function thrown(run: () => Promise<unknown>): Promise<unknown> {
	try {
		await run();
	} catch (e) {
		return e;
	}
	throw new Error('Nothing was thrown.');
}

describe('parseTicket', () => {
	it('reads a ticket and each flight’s share', () => {
		expect(parseTicket({ ...TICKET_JSON, added: 'later' })).toEqual(TICKET_JSON);
	});

	it.each([
		['not an object', []],
		['an id that is not a UUID', { ...TICKET_JSON, id: '7' }],
		['an airfare of zero', { ...TICKET_JSON, airfareCents: 0 }],
		['an airfare that is not whole', { ...TICKET_JSON, airfareCents: 1.5 }],
		['flights that are not a list', { ...TICKET_JSON, flights: null }],
		['a flight with no id', { ...TICKET_JSON, flights: [{ shareCents: 1 }] }],
		['a share below zero', { ...TICKET_JSON, flights: [{ id: OWN, shareCents: -1 }] }]
	])('refuses %s', (_name, body) => {
		expect(() => parseTicket(body)).toThrow(TypeError);
	});
});

describe('pickableFlights', () => {
	const flights = FLIGHTS.map((flight) => flight as unknown as ReadFlight);

	it('offers the flights with no ticket for a new ticket, and none that is on a ticket', () => {
		expect(pickableFlights(flights, null).map((flight) => flight.id)).toEqual([FREE]);
	});

	it('offers a ticket’s own flights as well, and none that is on another ticket', () => {
		expect(pickableFlights(flights, TICKET).map((flight) => flight.id)).toEqual([FREE, OWN]);
	});
});

describe('readNewTicket', () => {
	it('reads the flight list and keeps the flights that have no ticket', async () => {
		const { fetchFn, asked } = fakeFetch({ [flightsPath()]: FLIGHTS });
		const data = await readNewTicket(fetchFn);
		expect(data.flights.map((flight) => flight.id)).toEqual([FREE]);
		expect(asked).toEqual([flightsPath()]);
	});

	it('lets a failure of the read reach the error page', async () => {
		const { fetchFn } = fakeFetch({ [flightsPath()]: new Response('', { status: 500 }) });
		const e = await thrown(() => readNewTicket(fetchFn));
		expect(isHttpError(e) && e.status).toBe(500);
	});
});

describe('readEditTicket', () => {
	it('reads the ticket and the flights, and offers its own flights and the free ones', async () => {
		const { fetchFn, asked } = fakeFetch({
			[ticketPath(TICKET)]: TICKET_JSON,
			[flightsPath()]: FLIGHTS
		});
		const data = await readEditTicket(fetchFn, TICKET);
		expect(data.ticket).toEqual(TICKET_JSON);
		expect(data.flights.map((flight) => flight.id)).toEqual([FREE, OWN]);
		expect(asked.sort()).toEqual([flightsPath(), ticketPath(TICKET)].sort());
		expect(asked).not.toContain(flightPath(OWN));
	});

	it('answers 404, "Ticket not found.", to a ticket that is not saved', async () => {
		const { fetchFn } = fakeFetch({ [flightsPath()]: FLIGHTS });
		const e = await thrown(() => readEditTicket(fetchFn, TICKET));
		expect(isHttpError(e) && e.status).toBe(404);
		expect(isHttpError(e) && e.body.message).toBe(TICKET_NOT_FOUND);
	});

	it.each(['1', '..', '', ' ', TICKET.toUpperCase(), `${TICKET}\n`, TICKET.replaceAll('-', '')])(
		'answers 404 to the id %j without sending it',
		async (id) => {
			const { fetchFn, asked } = fakeFetch({});
			const e = await thrown(() => readEditTicket(fetchFn, id));
			expect(isHttpError(e) && e.status).toBe(404);
			expect(isHttpError(e) && e.body.message).toBe(TICKET_NOT_FOUND);
			expect(asked).toEqual([]);
		}
	);

	it('refuses a ticket whose answer is of another shape, with a 502', async () => {
		const { fetchFn } = fakeFetch({
			[ticketPath(TICKET)]: { id: TICKET, airfareCents: 'a lot', flights: [] },
			[flightsPath()]: FLIGHTS
		});
		const e = await thrown(() => readEditTicket(fetchFn, TICKET));
		expect(isHttpError(e) && e.status).toBe(502);
	});
});
