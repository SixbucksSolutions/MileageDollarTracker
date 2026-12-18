import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import type { ReadFlight } from '#lib/flight-reads.ts';
import NewPage from './new/+page.svelte';
import TicketPage from './[id]/+page.svelte';

// Every value is fictional: made-up ids, routes on dates far in the future, and made-up amounts.
const A = '00000000-0000-4000-8000-0000000000a1';
const B = '00000000-0000-4000-8000-0000000000a2';
const C = '00000000-0000-4000-8000-0000000000a3';
const TICKET = '00000000-0000-4000-8000-0000000000e1';

function flight(id: string, over: Partial<ReadFlight>): ReadFlight {
	return {
		id,
		departureDate: '2199-05-20',
		origin: 'ZZA',
		destination: 'ZZB',
		airline: 'UA',
		flightNumber: 4101,
		cabin: 'business',
		fareClass: 'J',
		priceCents: null,
		currency: 'USD',
		pqp: 402,
		pqf: true,
		flownMiles: 100,
		estimatedPriceCents: 40200,
		ticketId: null,
		...over
	};
}

const flights = [
	flight(A, { pqp: 402 }),
	flight(B, { origin: 'ZZB', destination: 'ZZC', flightNumber: 4102, pqp: 896 }),
	flight(C, { departureDate: '2199-06-03', origin: 'ZZC', destination: 'ZZA', pqp: 905 })
];

const shell = { schema: { ok: true as const, version: 11 }, backup: { status: 'none' as const } };

function newPage(list: ReadFlight[] = flights): string {
	return render(NewPage, {
		props: { data: { ...shell, flights: list }, params: {} }
	}).body;
}

function ticketPage(): string {
	const ticket = {
		id: TICKET,
		airfareCents: 128450,
		flights: [
			{ id: A, shareCents: 39781 },
			{ id: B, shareCents: 88669 }
		]
	};
	const props = {
		data: { ...shell, ticket, flights },
		params: { id: TICKET }
	};
	return render(TicketPage, { props }).body;
}

describe('the new ticket page', () => {
	const body = newPage();

	it('has the heading the contrast check looks for, and a link back to the flights', () => {
		expect(body).toContain('<h1>New ticket</h1>');
		expect(body).toContain('<a href="/flights">Back to flights</a>');
	});

	it('shows an empty form that saves a ticket, and offers the flights it was given', () => {
		expect(body).toMatch(/<form\b[^>]*method="post"/);
		expect(body).not.toMatch(/<form\b[^>]*\saction=/);
		expect(body).toMatch(/Save ticket\s*<\/button>/);
		expect(body).toContain('from flights with no ticket yet');
		expect(body.match(/type="checkbox"/g)).toHaveLength(3);
		expect(body).not.toMatch(/type="checkbox"[^>]*checked/);
		expect(body).toContain('0 flights');
	});

	it('offers no delete, since there is no ticket yet', () => {
		expect(body).not.toMatch(/delete/i);
		expect(body).not.toContain('<dialog');
	});

	it('says there is nothing to pick when no flight is without a ticket', () => {
		expect(newPage([])).toContain('There are no flights without a ticket.');
	});
});

describe('the ticket page', () => {
	const body = ticketPage();

	it('has the heading the contrast check looks for, and a link back to the flights', () => {
		expect(body).toContain('<h1>Edit ticket</h1>');
		expect(body).toContain('<a href="/flights">Back to flights</a>');
	});

	it('shows the ticket’s airfare, its flights ticked with their shares, and the other flights not', () => {
		expect(/<input\b[^>]*name="airfare"[^>]*>/.exec(body)?.[0]).toContain('value="1284.50"');
		const boxes = [...body.matchAll(/<input\b[^>]*type="checkbox"[^>]*>/g)].map((m) => m[0]);
		expect(boxes.map((box) => box.includes('checked'))).toEqual([true, true, false]);
		expect(body).toContain('$397.81');
		expect(body).toContain('$886.69');
		expect(body).toContain('2 flights');
		expect(body).toContain('$1,284.50');
		expect(body).toContain('its own and those with no ticket yet');
	});

	it('saves changes, can be cancelled, and offers a Delete ticket button', () => {
		expect(body).toMatch(/Save changes\s*<\/button>/);
		expect(body).toMatch(/<a class="button" href="\/flights">Cancel<\/a>/);
		expect(body).toMatch(/<button type="button">\s*Delete ticket\s*<\/button>/);
	});

	it('holds the delete dialog, closed, which names the ticket', () => {
		expect(body).toContain('<h2');
		expect(body).toContain('Delete this ticket?');
		expect(body).not.toMatch(/<dialog\b[^>]*\sopen/);
		expect(body.match(/<form\b/g)).toHaveLength(1);
	});
});
