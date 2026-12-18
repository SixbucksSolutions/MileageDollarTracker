import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createRawSnippet } from 'svelte';
import { render } from 'svelte/server';
import TicketForm from './TicketForm.svelte';
import type { ReadFlight } from '#lib/flight-reads.ts';
import { colourLiterals, withoutComments } from '#lib/styles/palette-support.ts';
import type { FlightConflict } from '#lib/ticket-client.ts';
import type { TicketFormErrors } from '#lib/ticket-form.ts';

// Every value is fictional: made-up ids, routes on dates far in the future, and made-up amounts.
const A = '00000000-0000-4000-8000-0000000000a1';
const B = '00000000-0000-4000-8000-0000000000a2';
const C = '00000000-0000-4000-8000-0000000000a3';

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
	flight(A, { departureDate: '2199-05-20', origin: 'ZZA', destination: 'ZZB', pqp: 402 }),
	flight(B, {
		departureDate: '2199-05-20',
		origin: 'ZZB',
		destination: 'ZZC',
		flightNumber: 4102,
		cabin: 'premium_economy',
		pqp: 896
	}),
	flight(C, {
		departureDate: '2199-06-03',
		origin: 'ZZC',
		destination: 'ZZA',
		flightNumber: 4103,
		cabin: 'first',
		pqp: 905
	})
];

const save = () => Promise.resolve({ status: 'ok' as const });

function html(
	extra: {
		flights?: ReadFlight[];
		airfare?: string;
		picked?: string[];
		submitLabel?: string;
		source?: string;
		errors?: TicketFormErrors;
		message?: string;
		conflicts?: FlightConflict[];
		actions?: ReturnType<typeof createRawSnippet>;
	} = {}
): string {
	const props = {
		flights,
		airfare: '',
		picked: [],
		submitLabel: 'Save ticket',
		source: 'from flights with no ticket yet',
		save,
		...extra
	};
	const body = render(TicketForm, { props }).body;
	// Svelte adds a scoped-style class such as `svelte-p5gpns` to each element; drop it, so that the
	// patterns below read the markup the component wrote.
	return body.replace(/ class="svelte-[a-z0-9]+"/g, '').replace(/ svelte-[a-z0-9]+"/g, '"');
}

/** The text of a table row's cells, in order, with the markup and the blank space taken out. */
function cells(row: string): string[] {
	return [...row.matchAll(/<(?:td|th)\b[^>]*>([\s\S]*?)<\/(?:td|th)>/g)].map((match) =>
		match[1]
			.replace(/<!---->/g, '')
			.replace(/<[^>]*>/g, '')
			.replace(/\s+/g, ' ')
			.trim()
	);
}

/** The rows of the table's body, as the text of their cells. */
function bodyRows(body: string): string[][] {
	const tbody = /<tbody>([\s\S]*?)<\/tbody>/.exec(body)?.[1] ?? '';
	return [...tbody.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map((match) => cells(match[1]));
}

/** The text of the total row. */
function totalRow(body: string): string[] {
	return cells(/<tfoot>([\s\S]*?)<\/tfoot>/.exec(body)?.[1] ?? '');
}

describe('the ticket form, as it opens for a new ticket', () => {
	const body = html();

	it('is a form that never posts natively, with its own checks', () => {
		expect(body).toMatch(/<form\b[^>]*method="post"/);
		expect(body).toContain('novalidate');
		expect(body).not.toMatch(/<form\b[^>]*\saction=/);
		expect(body.match(/<form\b/g)).toHaveLength(1);
	});

	it('asks for the base airfare in USD, with a label that says what it leaves out', () => {
		expect(body).toMatch(
			/<label\b[^>]*for="[^"]*-airfare"[^>]*><strong>Base airfare<\/strong>, without taxes or fees<\/label>/
		);
		const input = /<input\b[^>]*name="airfare"[^>]*>/.exec(body)?.[0] ?? '';
		expect(input).toContain('inputmode="decimal"');
		expect(input).not.toMatch(/value="[^"]/);
		expect(body).toMatch(/<span class="unit">USD<\/span>/);
	});

	it('lists the flights it is given, each with an unticked box named for the flight', () => {
		expect(bodyRows(body)).toEqual([
			['', '2199-05-20', 'ZZA to ZZB', 'Polaris', '402', ''],
			['', '2199-05-20', 'ZZB to ZZC', 'Economy Plus', '896', ''],
			['', '2199-06-03', 'ZZC to ZZA', 'First', '905', '']
		]);
		const boxes = [...body.matchAll(/<input\b[^>]*type="checkbox"[^>]*>/g)].map((m) => m[0]);
		expect(boxes).toHaveLength(3);
		for (const box of boxes) expect(box).not.toContain('checked');
		expect(boxes[0]).toContain(
			'aria-label="Put flight 4101 on 2199-05-20 from ZZA to ZZB on this ticket"'
		);
	});

	it('shows a total row of no flights, with no PQP share and no airfare', () => {
		expect(totalRow(body)).toEqual(['', '0 flights', '0', '']);
	});

	it('words where the flights come from, and how the airfare is split', () => {
		expect(body).toContain(
			'<strong>Flights on this ticket</strong>, from flights with no ticket yet'
		);
		expect(body).toContain('Split by PQP, with the leftover cents on the last flight.');
	});

	it('has the save button, disabled until the page’s script runs, and Cancel back to the flight list', () => {
		expect(body).toMatch(
			/<button\b[^>]*type="submit"[^>]*disabled[^>]*>\s*Save ticket\s*<\/button>/
		);
		expect(body).toMatch(/<a class="button" href="\/flights">Cancel<\/a>/);
	});

	it('shows no error and no message', () => {
		expect(body).not.toContain('role="alert"');
		expect(body).not.toContain('aria-invalid');
	});
});

describe('the table', () => {
	const body = html();

	it('right-aligns the PQP and the share, which are compared down their columns, with the num class', () => {
		const head = /<thead>([\s\S]*?)<\/thead>/.exec(body)?.[1] ?? '';
		expect(head).toMatch(/<th scope="col" class="num">PQP<\/th>/);
		expect(head).toMatch(/<th scope="col" class="num">Share<\/th>/);
		const row = /<tbody>[\s\S]*?<tr>([\s\S]*?)<\/tr>/.exec(body)?.[1] ?? '';
		expect(row.match(/<td class="num">/g)).toHaveLength(2);
		const foot = /<tfoot>([\s\S]*?)<\/tfoot>/.exec(body)?.[1] ?? '';
		expect(foot.match(/<td class="num">/g)).toHaveLength(2);
	});

	it('keeps a date, a route and a cabin out of the number columns', () => {
		const row = /<tbody>[\s\S]*?<tr>([\s\S]*?)<\/tr>/.exec(body)?.[1] ?? '';
		expect(row).toMatch(/<th scope="row">2199-05-20<\/th>/);
		expect(row).toMatch(/<td class="mid route">/);
		expect(row).toMatch(/<td>Polaris<\/td>/);
	});

	it('names the checkbox column for a screen reader, which has no visible heading', () => {
		expect(body).toMatch(
			/<th scope="col"><span class="visually-hidden">On this ticket<\/span><\/th>/
		);
	});

	it('is a group named by the line above it', () => {
		const labelId = /<p id="([^"]+-flights-label)"/.exec(body)?.[1] ?? '';
		expect(labelId).not.toBe('');
		expect(body).toContain(`role="group" aria-labelledby="${labelId}"`);
	});
});

describe('the share preview', () => {
	const picked = html({ airfare: '1284.50', picked: [A, B] });

	it('shows each ticked flight’s share, and none beside a flight that is not ticked', () => {
		const rows = bodyRows(picked);
		// The split by PQP, 402 and 896: each share is rounded down to the cent and the last flight takes the leftover cent.
		expect(rows.map((row) => row[5])).toEqual(['$397.81', '$886.69', '']);
		expect(rows[0][1]).toBe('2199-05-20');
	});

	it('ends in a total row whose share is the airfare, with the flights and PQP it adds up', () => {
		expect(totalRow(picked)).toEqual(['', '2 flights', '1,298', '$1,284.50']);
	});

	it('ticks the boxes of the flights it is given, and no other', () => {
		const boxes = [...picked.matchAll(/<input\b[^>]*type="checkbox"[^>]*>/g)].map((m) => m[0]);
		expect(boxes.map((box) => box.includes('checked'))).toEqual([true, true, false]);
	});

	it('shows the typed airfare in the field', () => {
		expect(/<input\b[^>]*name="airfare"[^>]*>/.exec(picked)?.[0]).toContain('value="1284.50"');
	});

	it('says "1 flight" for one, and shows the whole airfare as its share', () => {
		const one = html({ airfare: '100', picked: [C] });
		expect(totalRow(one)).toEqual(['', '1 flight', '905', '$100.00']);
		expect(bodyRows(one).map((row) => row[5])).toEqual(['', '', '$100.00']);
	});

	it('shows no share and no total for an airfare that is not an amount, and still counts the flights', () => {
		for (const airfare of ['', '0', 'abc']) {
			const body = html({ airfare, picked: [A, B] });
			expect(bodyRows(body).map((row) => row[5])).toEqual(['', '', '']);
			expect(totalRow(body)).toEqual(['', '2 flights', '1,298', '']);
		}
	});

	it('reads the picks and the airfare out in a status line', () => {
		expect(picked).toMatch(
			/<p class="visually-hidden" role="status">2 flights picked, airfare \$1,284\.50\.<\/p>/
		);
		expect(html()).toMatch(/role="status">0 flights picked\.<\/p>/);
	});

	it('shows a ticket page’s own flights ticked, with shares that add up to its airfare', () => {
		const own = html({ airfare: '876.54', picked: [A, B], submitLabel: 'Save changes' });
		const shares = bodyRows(own)
			.map((row) => row[5])
			.filter((share) => share !== '');
		const cents = shares.map((share) => Math.round(Number(share.replace(/[$,]/g, '')) * 100));
		expect(cents.reduce((sum, each) => sum + each, 0)).toBe(87654);
		expect(own).toContain('Save changes');
	});
});

describe('a refused save', () => {
	it('marks the airfare, names the problem beside it, and moves attention with an alert', () => {
		const body = html({ errors: { airfare: 'Enter an airfare above zero.' } });
		expect(body).toContain('role="alert">Fix the fields marked below, then save again.</p>');
		const input = /<input\b[^>]*name="airfare"[^>]*>/.exec(body)?.[0] ?? '';
		expect(input).toContain('aria-invalid="true"');
		const error =
			/<small id="([^"]+-airfare-error)" class="error">Enter an airfare above zero\.<\/small>/.exec(
				body
			);
		expect(error).not.toBeNull();
		expect(input).toContain(error?.[1] ?? '');
	});

	it('marks the flights when none is ticked, with the message above the table', () => {
		const body = html({ airfare: '10', errors: { flights: 'Pick at least one flight.' } });
		expect(body).toMatch(
			/<small id="[^"]+-flights-error" class="error">Pick at least one flight\.<\/small>/
		);
		const boxes = [...body.matchAll(/<input\b[^>]*type="checkbox"[^>]*>/g)].map((m) => m[0]);
		expect(boxes.map((box) => box.includes('aria-invalid="true"'))).toEqual([true, false, false]);
		expect(boxes[0]).toContain('aria-describedby=');
	});

	it('keeps what the person typed and ticked', () => {
		const body = html({
			airfare: '55.5',
			picked: [C],
			errors: { airfare: 'No.' },
			message: 'The server had a problem. Try again in a moment.'
		});
		expect(/<input\b[^>]*name="airfare"[^>]*>/.exec(body)?.[0]).toContain('value="55.5"');
		expect(totalRow(body)).toEqual(['', '1 flight', '905', '$55.50']);
	});

	it('shows a message that belongs to neither field in an alert by the save button', () => {
		const body = html({ message: 'The server had a problem. Try again in a moment.' });
		expect(body).toContain(
			'<p class="error" role="alert">The server had a problem. Try again in a moment.</p>'
		);
		expect(body.indexOf('Cancel')).toBeLessThan(body.indexOf('The server had a problem.'));
	});

	it('names the flights that stopped a save, and marks their boxes', () => {
		const body = html({
			picked: [A, B],
			airfare: '10',
			message: 'Nothing was saved.',
			conflicts: [
				{ id: A, reason: 'on-another-ticket' },
				{ id: B, reason: 'not-found' },
				{ id: '00000000-0000-4000-8000-0000000000ff', reason: 'not-found' }
			]
		});
		const items = [...body.matchAll(/<li>([^<]*)<\/li>/g)].map((m) => m[1]);
		expect(items).toEqual([
			'Flight 4101 on 2199-05-20 from ZZA to ZZB is on another ticket now.',
			'Flight 4102 on 2199-05-20 from ZZB to ZZC is no longer saved.',
			'A flight is no longer saved.'
		]);
		const boxes = [...body.matchAll(/<input\b[^>]*type="checkbox"[^>]*>/g)].map((m) => m[0]);
		expect(boxes.map((box) => box.includes('aria-invalid="true"'))).toEqual([true, true, false]);
	});
});

describe('the other states', () => {
	it('says there is no flight to pick, and links to adding one, in place of the table', () => {
		const body = html({ flights: [] });
		expect(body).toContain('There are no flights without a ticket.');
		expect(body).toContain('<a href="/flights/new">Add a flight</a> first.');
		expect(body).not.toContain('<table');
	});

	it('draws the page’s own buttons beside Save and Cancel', () => {
		const actions = createRawSnippet(() => ({
			render: () => '<button type="button">Delete ticket</button>'
		}));
		const body = html({ actions });
		const row = /<div class="actions">([\s\S]*?)<\/div>/.exec(body)?.[1] ?? '';
		expect(
			[...row.matchAll(/>\s*([A-Z][A-Za-z ]+?)\s*<\/(?:button|a)>/g)].map((m) => m[1])
		).toEqual(['Save ticket', 'Cancel', 'Delete ticket']);
	});
});

describe('its styles', () => {
	const svelte = readFileSync(new URL('./TicketForm.svelte', import.meta.url), 'utf8');
	const style = withoutComments(/<style>([\s\S]*?)<\/style>/.exec(svelte)?.[1] ?? '');

	it('hold no colour literal, so that every colour comes from a variable', () => {
		expect(style).not.toBe('');
		expect(colourLiterals(style)).toEqual([]);
	});

	it('mark an error by a bar and a sign as well as its colour', () => {
		expect(style).toMatch(/\.error\s*\{[^}]*border-inline-start:\s*4px solid var\(--mdt-error\)/);
		expect(style).toMatch(/\.error::before\s*\{[^}]*content:/);
	});

	it('set no tabular figures themselves, which the table’s num class gives the number columns', () => {
		expect(style).not.toMatch(/tabular-nums|tnum/i);
	});
});
