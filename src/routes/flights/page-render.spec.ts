import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import Page from './+page.svelte';
import type { ReadFlight as Flight } from '#lib/flight-reads.ts';

// Every value is fictional: made-up routes on dates far in the past or the future.
const flight: Flight = {
	id: '3f2b8c1e-9d4a-4e7b-8a6c-0b1d2e3f4a5b',
	airline: 'UA',
	departureDate: '2199-11-30',
	origin: 'ZZA',
	destination: 'ZZB',
	flightNumber: 1234,
	cabin: 'economy',
	fareClass: 'Y',
	priceCents: 10000,
	currency: 'USD',
	pqp: 100,
	pqf: false,
	flownMiles: null,
	estimatedPriceCents: null,
	ticketId: null
};

function html(flights: Flight[]): string {
	const props = {
		data: {
			flights,
			schema: { ok: true as const, version: 4 },
			backup: { status: 'none' as const }
		},
		params: {},
		form: null
	};
	const body = render(Page, { props }).body;
	// Svelte adds a scoped-style class such as `svelte-p5gpns` to each element; drop it, so that the
	// patterns below read the markup the page wrote.
	return body.replace(/ class="svelte-[a-z0-9]+"/g, '').replace(/ svelte-[a-z0-9]+(?=[" ])/g, '');
}

/** The cells of the header row, in order. */
function headers(body: string): string[] {
	const thead = /<thead>([\s\S]*?)<\/thead>/.exec(body)?.[1] ?? '';
	return [...thead.matchAll(/<th scope="col"[^>]*>([^<]*)<\/th>/g)].map((match) => match[1]);
}

/** One cell as the page wrote it: its opening tag's attributes and the raw HTML inside it. */
interface Cell {
	attributes: string;
	html: string;
}

/**
 * The body rows, each a map from a column's header text to that row's cell in the column. A cell
 * that spans rows, such as a year's, is in each row it spans, so a column is found by its header
 * and never by its position in a row's markup.
 */
function rows(body: string): Map<string, Cell>[] {
	const names = headers(body);
	const result: Map<string, Cell>[] = [];
	for (const tbody of body.matchAll(/<tbody\b[^>]*>([\s\S]*?)<\/tbody>/g)) {
		// The cells of an earlier row that still span down, by column, with the rows they have left.
		const spanning: { cell: Cell; left: number }[] = [];
		for (const tr of tbody[1].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)) {
			const row = new Map<string, Cell>();
			let column = 0;
			const skipSpanned = () => {
				while (spanning[column]?.left > 0) {
					row.set(names[column], spanning[column].cell);
					spanning[column].left--;
					column++;
				}
			};
			for (const match of tr[1].matchAll(/<(t[hd])\b([^>]*)>([\s\S]*?)<\/\1>/g)) {
				skipSpanned();
				const cell = { attributes: match[2], html: match[3].trim() };
				const span = Number(/rowspan="(\d+)"/.exec(match[2])?.[1] ?? '1');
				spanning[column] = { cell, left: span - 1 };
				row.set(names[column], cell);
				column++;
			}
			skipSpanned();
			expect(column, 'a row has as many cells as the header').toBe(names.length);
			result.push(row);
		}
	}
	return result;
}

/**
 * The text of a cell as a reader hears it, with its markup removed: a price cell's hidden span, whose
 * drawn parts are hidden from a screen reader, or else the whole cell's text.
 */
function text(cell: Cell | undefined): string {
	const read = /<span class="visually-hidden">([^<]*)<\/span>/.exec(cell?.html ?? '');
	if (read !== null) return read[1];
	return (cell?.html ?? '')
		.replace(/<!--[\s\S]*?-->/g, '')
		.replace(/<[^>]*>/g, '')
		.trim();
}

/** The text of the first row's cell under the header `name`. */
function first(body: string, name: string): string {
	return text(rows(body)[0].get(name));
}

/** The first row's Actions cell, as raw HTML. */
function actionsCell(body: string): string {
	return rows(body)[0].get('Actions')?.html ?? '';
}

describe('the flight list', () => {
	it('has a Year column first, one Airline column, then a Flight column, and no carrier columns', () => {
		const columns = headers(html([flight]));
		expect(columns.slice(0, 5)).toEqual(['Year', 'Date', 'Route', 'Airline', 'Flight']);
		expect(columns.join(' ')).not.toMatch(/carrier/i);
	});

	it('heads the distance column Miles Flown (card #126)', () => {
		const columns = headers(html([flight]));
		expect(columns).toContain('Miles Flown');
		expect(columns).not.toContain('Flown miles');
	});

	it('ends with one Actions column', () => {
		const columns = headers(html([flight]));
		expect(columns.at(-1)).toBe('Actions');
		expect(columns.filter((name) => name === 'Actions')).toHaveLength(1);
	});

	it('shows the airline, and the flight number without a thousands comma', () => {
		const body = html([flight]);
		expect(first(body, 'Airline')).toBe('UA');
		expect(first(body, 'Flight')).toBe('1234');
	});

	it('shows a dash for a flight with no number', () => {
		expect(first(html([{ ...flight, flightNumber: null }]), 'Flight')).toBe('—');
	});

	it('shows a known cabin, fare class and price', () => {
		const body = html([flight]);
		expect(['Cabin', 'Fare class', 'Price'].map((name) => first(body, name))).toEqual([
			'Economy',
			'Y',
			'$100.00'
		]);
	});

	it('names each cabin as every page does (cards #167 and #168)', () => {
		const cabins = ['economy', 'premium_economy', 'premium_plus', 'business', 'first'] as const;
		const body = html(
			cabins.map((cabin, n) => ({ ...flight, id: `${n}${flight.id.slice(1)}`, cabin }))
		);
		expect(rows(body).map((row) => text(row.get('Cabin')))).toEqual([
			'Economy',
			'Economy Plus',
			'Premium Plus',
			'Polaris',
			'First'
		]);
	});

	it('shows an unknown cabin, fare class and price as blank cells', () => {
		const body = html([{ ...flight, cabin: null, fareClass: null, priceCents: null }]);
		expect(['Cabin', 'Fare class', 'Price'].map((name) => first(body, name))).toEqual(['', '', '']);
		expect(first(body, 'PQP')).toBe('100');
		// A blank price's hidden span is empty too, so the cell is read as empty.
		expect(rows(body)[0].get('Price')?.html).toContain('<span class="visually-hidden"></span>');
	});

	it('shows the airline as stored, not a constant', () => {
		expect(first(html([{ ...flight, airline: 'ZQ' }]), 'Airline')).toBe('ZQ');
	});

	it('shows the date as plain text in the row header, not as a link', () => {
		const body = html([flight]);
		expect(first(body, 'Date')).toBe('2199-11-30');
		expect(body).toMatch(/<th scope="row" class="mid">2199-11-30<\/th>/);
		expect(body).not.toMatch(/<a[^>]*>\s*2199-11-30/);
	});

	it('gives each row an Edit link to its own flight, named for the flight, with a hidden glyph', () => {
		const body = html([
			flight,
			{
				...flight,
				id: '7c0d1e2f-3a4b-4c5d-9e6f-1a2b3c4d5e6f',
				departureDate: '1901-03-04',
				flightNumber: null
			},
			{ ...flight, id: 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d', flightNumber: 4322 }
		]);
		const links = [...body.matchAll(/<a\b[^>]*class="action"[^>]*>/g)]
			.map((match) => match[0])
			.filter((link) => link.includes('title="Edit"'));
		expect(links).toHaveLength(3);
		expect(links[0]).toContain('href="/flights/3f2b8c1e-9d4a-4e7b-8a6c-0b1d2e3f4a5b"');
		expect(links[0]).toContain('title="Edit"');
		expect(links[0]).toContain('aria-label="Edit flight 1234 on 2199-11-30 from ZZA to ZZB"');
		// A flight with no number keeps the wording without one.
		expect(links[1]).toContain('href="/flights/7c0d1e2f-3a4b-4c5d-9e6f-1a2b3c4d5e6f"');
		expect(links[1]).toContain('aria-label="Edit the flight on 1901-03-04 from ZZA to ZZB"');
		// Two flights on the same date and route have different names, by their numbers.
		expect(links[2]).toContain('href="/flights/a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d"');
		expect(links[2]).toContain('aria-label="Edit flight 4322 on 2199-11-30 from ZZA to ZZB"');
		const actions = actionsCell(body);
		expect(actions).toMatch(/<svg[^>]*aria-hidden="true"[^>]*focusable="false"/);
		expect(actions).toContain('stroke="currentColor"');
	});

	it('gives each row a Delete button after the Edit link, named for the flight, with no href', () => {
		const body = html([
			flight,
			{
				...flight,
				id: '7c0d1e2f-3a4b-4c5d-9e6f-1a2b3c4d5e6f',
				departureDate: '1901-03-04',
				flightNumber: null
			},
			{ ...flight, id: 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d', flightNumber: 4322 }
		]);
		const buttons = [...body.matchAll(/<button\b[^>]*class="action"[^>]*>/g)].map((m) => m[0]);
		expect(buttons).toHaveLength(3);
		for (const button of buttons) {
			expect(button).toContain('type="button"');
			expect(button).toContain('title="Delete"');
			expect(button).not.toContain('href');
		}
		expect(buttons[0]).toContain('aria-label="Delete flight 1234 on 2199-11-30 from ZZA to ZZB"');
		// A flight with no number keeps the wording without one.
		expect(buttons[1]).toContain('aria-label="Delete the flight on 1901-03-04 from ZZA to ZZB"');
		expect(buttons[2]).toContain('aria-label="Delete flight 4322 on 2199-11-30 from ZZA to ZZB"');
		// The Edit link comes first in each row's cell, and only Edit is a link.
		const cell = actionsCell(body);
		expect(cell.indexOf('title="Edit"')).toBeLessThan(cell.indexOf('title="Delete"'));
		const links = [...body.matchAll(/<a\b[^>]*class="action"[^>]*>/g)].map((m) => m[0]);
		expect(links).toHaveLength(3);
		for (const link of links) expect(link).toContain('title="Edit"');
	});

	it('shows each year once, in a body of its own that spans the year’s rows (card #126)', () => {
		const flights = [
			{ ...flight, id: 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d', departureDate: '2199-12-31' },
			{ ...flight, departureDate: '2199-01-02' },
			{ ...flight, id: '7c0d1e2f-3a4b-4c5d-9e6f-1a2b3c4d5e6f', departureDate: '2198-06-15' }
		];
		const body = html(flights);
		const bodies = [...body.matchAll(/<tbody\b[^>]*>([\s\S]*?)<\/tbody>/g)].map((m) => m[1]);
		expect(bodies).toHaveLength(2);
		const years = [
			...body.matchAll(/<th scope="rowgroup" rowspan="(\d+)"[^>]*>\s*(\d+)\s*<\/th>/g)
		];
		expect(years.map((m) => [m[2], m[1]])).toEqual([
			['2199', '2'],
			['2198', '1']
		]);
		// The year spans its rows, the date keeps its year and stays each row's header, and the
		// newest-first order is kept.
		const all = rows(body);
		expect(all.map((row) => text(row.get('Year')))).toEqual(['2199', '2199', '2198']);
		expect(all.map((row) => text(row.get('Date')))).toEqual([
			'2199-12-31',
			'2199-01-02',
			'2198-06-15'
		]);
		expect(all.map((row) => row.get('Date')?.attributes)).toEqual(
			Array(3).fill(' scope="row" class="mid"')
		);
	});

	it('writes a route as "AAA to BBB" in three spans with no space between them (card #126)', () => {
		const route = rows(html([flight]))[0].get('Route');
		expect(route?.html.replace(/<!--[\s\S]*?-->/g, '')).toBe(
			'<span class="from">ZZA</span><span class="to"> to </span><span class="dest">ZZB</span>'
		);
		expect(text(route)).toBe('ZZA to ZZB');
	});

	it('draws a price in three hidden parts, and holds it whole for a reader and a copy', () => {
		const flights = [
			{ ...flight, priceCents: 1234567 },
			{ ...flight, id: '7c0d1e2f-3a4b-4c5d-9e6f-1a2b3c4d5e6f', priceCents: 123450, currency: 'EUR' }
		];
		const body = html(flights);
		const [usd, eur] = rows(body).map((row) => row.get('Price')?.html ?? '');
		/** The drawn parts, hidden from a screen reader, and the hidden span's text. */
		const parts = (cell: string) => ({
			drawn: [
				.../^<span class="parts" aria-hidden="true">(.*)<\/span><span/
					.exec(cell)![1]
					.matchAll(/<span class="(\w+)">([^<]*)<\/span>/g)
			].map((m) => [m[1], m[2]]),
			read: /<span class="visually-hidden">([^<]*)<\/span>$/.exec(cell)?.[1]
		});
		expect(parts(usd)).toEqual({
			drawn: [
				['before', '$'],
				['figures', '12,345.67'],
				['after', '']
			],
			read: '$12,345.67'
		});
		expect(parts(eur)).toEqual({
			drawn: [
				['before', ''],
				['figures', '1,234.50'],
				['after', ' EUR']
			],
			read: '1,234.50 EUR'
		});
		// No accessible name of its own: the hidden span is what a reader hears.
		for (const row of rows(body)) expect(row.get('Price')?.attributes).not.toContain('aria-label');
		// A mark's box is drawn only when the list has such a mark.
		expect(body).toMatch(/<table style="--mark-before: 1; --mark-after: 1;">/);
		expect(html([flight])).toMatch(/<table style="--mark-before: 1; --mark-after: 0;">/);
	});

	// Card #185. Every figure is made up. 402 PQP on a $397.82 share and 896 on an $886.68 share are
	// two flights of one ticket of $1,284.50.
	const TICKET_ID = '5b1f3a7c-2d4e-4f60-8a1b-9c0d1e2f3a4b';
	const SECOND = '7c0d1e2f-3a4b-4c5d-9e6f-1a2b3c4d5e6f';
	const THIRD = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d';
	const costs: Flight[] = [
		{ ...flight, priceCents: 28840, pqp: 301, flownMiles: 648 },
		{
			...flight,
			id: SECOND,
			priceCents: null,
			estimatedPriceCents: 65500,
			pqp: 655,
			flownMiles: 648
		},
		{ ...flight, id: THIRD, priceCents: 39782, pqp: 402, flownMiles: 1445, ticketId: TICKET_ID },
		{
			...flight,
			id: '0e1f2a3b-4c5d-4e6f-8a7b-8c9d0e1f2a3b',
			priceCents: 88668,
			pqp: 896,
			flownMiles: 2677,
			ticketId: TICKET_ID
		}
	];

	it('has the columns PQP per $, $ per mile and Ticket after Miles Flown, before Actions', () => {
		const columns = headers(html(costs));
		expect(columns.slice(columns.indexOf('Miles Flown'))).toEqual([
			'Miles Flown',
			'PQP per $',
			'$ per mile',
			'Ticket',
			'Actions'
		]);
	});

	it('shows PQP per dollar and dollars per mile, and leaves an estimate’s PQP per dollar empty', () => {
		const body = html(costs);
		const all = rows(body);
		expect(all.map((row) => text(row.get('PQP per $')))).toEqual(['1.04', '', '1.01', '1.01']);
		expect(all.map((row) => text(row.get('$ per mile')))).toEqual([
			'$0.45',
			'$1.02',
			'$0.28',
			'$0.34'
		]);
		// An empty cell holds nothing: no dash, zero or placeholder (Terry, 2026-12-15).
		expect(all[1].get('PQP per $')?.html).toBe('');
	});

	it('leaves a ratio empty where nothing is behind it', () => {
		const body = html([
			{ ...flight, priceCents: null, estimatedPriceCents: null, flownMiles: null },
			{ ...flight, id: SECOND, priceCents: 0, flownMiles: 100 }
		]);
		for (const row of rows(body)) {
			expect(text(row.get('PQP per $'))).toBe('');
			expect(text(row.get('$ per mile'))).toBe('');
		}
	});

	it('shows an estimated price with est., drawn in the mark after the figures', () => {
		const body = html(costs);
		const price = rows(body)[1].get('Price')!;
		expect(text(price)).toBe('$655.00 est.');
		expect(price.html).toContain('<span class="after est">');
		expect(rows(body)[0].get('Price')!.html).toContain('<span class="after">');
		expect(body).toMatch(/--mark-after: 1;/);
	});

	it('shows Miles Flown as the miles the API worked out', () => {
		expect(rows(html(costs)).map((row) => text(row.get('Miles Flown')))).toEqual([
			'648',
			'648',
			'1,445',
			'2,677'
		]);
	});

	it('links a flight on a ticket to it, reading its number of flights alone (card #188)', () => {
		const all = rows(html(costs));
		expect(text(all[0].get('Ticket'))).toBe('');
		expect(text(all[1].get('Ticket'))).toBe('');
		expect(all[0].get('Ticket')?.html).not.toContain('<a');
		for (const row of all.slice(2)) {
			const cell = row.get('Ticket')!.html.replace(/<!--[\s\S]*?-->/g, '');
			expect(cell).toMatch(new RegExp(`^<a href="/tickets/${TICKET_ID}">2 flights</a>$`));
		}
	});

	it('works the tickets out from the list itself, so a flight alone on its ticket says 1 flight', () => {
		const body = html([{ ...costs[2] }]);
		expect(text(rows(body)[0].get('Ticket'))).toBe('1 flight');
	});

	it('has a New ticket button that links to /tickets/new, drawn from a computer’s width up', () => {
		const body = html([flight]);
		expect(body).toMatch(/<a class="button computer" href="\/tickets\/new">New ticket<\/a>/);
		const source = readFileSync(new URL('./+page.svelte', import.meta.url), 'utf8');
		expect(source).toMatch(/@media \(width < 64rem\) \{\s*\.computer \{\s*display: none;/);
	});

	it('draws every new column and the Ticket cell for a computer’s width only', () => {
		const body = html(costs);
		const thead = /<thead>([\s\S]*?)<\/thead>/.exec(body)?.[1] ?? '';
		for (const name of ['PQP per \\$', '\\$ per mile', 'Ticket']) {
			expect(thead).toMatch(
				new RegExp(`<th scope="col" class="[^"]*\\bcomputer\\b[^"]*">${name}</th>`)
			);
		}
		for (const row of rows(body)) {
			for (const name of ['PQP per $', '$ per mile', 'Ticket']) {
				expect(row.get(name)?.attributes, name).toContain('computer');
			}
		}
		// The Ticket column alone has a narrower padding (card #188), by its class on header and cells.
		expect(thead).toMatch(/<th scope="col" class="computer ticket">Ticket<\/th>/);
		for (const row of rows(body)) expect(row.get('Ticket')?.attributes).toContain('ticket');
		for (const name of ['PQP per \\$', '\\$ per mile']) {
			expect(thead).not.toMatch(new RegExp(`class="[^"]*\\bticket\\b[^"]*">${name}</th>`));
		}
	});

	it('leaves Price, PQP and Miles Flown drawn at every width', () => {
		for (const row of rows(html(costs))) {
			for (const name of ['Price', 'PQP', 'Miles Flown']) {
				expect(row.get(name)?.attributes ?? '', name).not.toContain('computer');
			}
		}
	});

	it('writes PQP and miles with thousands commas (card #126)', () => {
		const body = html([{ ...flight, pqp: 12345, flownMiles: 12345 }]);
		expect(first(body, 'PQP')).toBe('12,345');
		expect(first(body, 'Miles Flown')).toBe('12,345');
	});

	it('links to no delete page', () => {
		const body = html([flight, { ...flight, id: '7c0d1e2f-3a4b-4c5d-9e6f-1a2b3c4d5e6f' }]);
		expect(body).not.toMatch(/href="[^"]*\/delete/);
		expect(body).not.toContain('<form');
	});

	it('hides the Delete glyph from screen readers and draws it in the text colour', () => {
		const glyphs = [...actionsCell(html([flight])).matchAll(/<svg\b[^>]*>/g)].map(
			(match) => match[0]
		);
		expect(glyphs).toHaveLength(2);
		for (const glyph of glyphs) {
			expect(glyph).toContain('aria-hidden="true"');
			expect(glyph).toContain('focusable="false"');
			expect(glyph).toContain('stroke="currentColor"');
		}
	});

	it('has a dialog that is closed and names no flight until a Delete button opens it', () => {
		const body = html([flight]);
		expect(body).toMatch(/<dialog\b/);
		expect(body).not.toMatch(/<dialog\b[^>]*\bopen\b/);
		expect(body).not.toContain('Delete this flight?');
	});

	it('shows no table, no dialog and no action links when there are no flights', () => {
		const body = html([]);
		expect(body).not.toContain('<table');
		expect(body).not.toContain('<dialog');
		expect(body).not.toContain('class="action"');
	});
});

describe('the flight list on a narrow window', () => {
	const source = readFileSync(new URL('./+page.svelte', import.meta.url), 'utf8');
	const style = /<style>([\s\S]*?)<\/style>/.exec(source)?.[1] ?? '';
	// The table's cells are drawn by the shared ListTable (card #129).
	const tableSource = readFileSync(
		new URL('../../lib/components/ListTable.svelte', import.meta.url),
		'utf8'
	);
	const tableStyle = /<style>([\s\S]*?)<\/style>/.exec(tableSource)?.[1] ?? '';

	/** The declarations of the first rule whose selector list is exactly `selectors`. */
	function rule(selectors: string, from = style): string {
		const rules = [...from.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
		const found = rules.find(
			(match) =>
				match[1]
					.replace(/\/\*[\s\S]*?\*\//g, '')
					.split(',')
					.map((part) => part.trim())
					.join(',') === selectors
		);
		return found?.[2] ?? '';
	}

	it('keeps every heading and cell on one line', () => {
		expect(rule('table :global(:is(th,td))', tableStyle)).toMatch(/white-space:\s*nowrap\s*;/);
	});

	it('does not override the no-wrap rule for any other th or td selector', () => {
		expect(style).not.toMatch(/white-space:(?!\s*nowrap)/);
		expect(tableStyle).not.toMatch(/white-space:(?!\s*nowrap)/);
		for (const sheet of [style, tableStyle]) {
			expect(sheet).not.toMatch(/text-wrap-mode:\s*wrap|text-wrap:\s*wrap/);
		}
	});

	it('puts the table in a sideways-scrolling container', () => {
		const body = html([flight]);
		expect(body).toMatch(
			/<div class="scroller" role="region" aria-labelledby="flights-caption" tabindex="0"><table\b[^>]*>/
		);
		// The table is ListTable's, whose end Svelte marks with an empty comment.
		expect(body).toMatch(/<\/table>(?:<!---->)?<\/div>/);
		expect(body).toContain('<caption id="flights-caption">');
		expect(rule('.scroller')).toMatch(/overflow-x:\s*auto\s*;/);
		expect(rule('.scroller')).toMatch(/max-width:\s*100%\s*;/);
	});

	it('shows a visible focus ring on the container', () => {
		expect(rule('.scroller:focus-visible')).toMatch(/outline:\s*3px solid var\(--mdt-focus\)/);
	});

	it('puts the Edit and Delete glyphs in one cell, as inline items with no break', () => {
		const actions = actionsCell(html([flight]));
		expect(actions).toMatch(/^<a class="action"[\s\S]*<\/a>\s*<button[\s\S]*<\/button>$/);
		expect(actions).not.toMatch(/<br|<div|<p[ >]|<ul/);
		expect(rule('.action')).toMatch(/display:\s*inline-flex/);
	});

	it('does not put the empty-list message in the scrolling container', () => {
		const body = html([]);
		expect(body).toContain('No flights yet.');
		expect(body).not.toContain('scroller');
	});
});
