import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import Page from './+page.svelte';
import type { Flight } from '#lib/server/flights.ts';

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
	flownMiles: null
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
	return body.replace(/ class="svelte-[a-z0-9]+"/g, '').replace(/ svelte-[a-z0-9]+"/g, '"');
}

/** The cells of the header row, in order. */
function headers(body: string): string[] {
	const thead = /<thead>([\s\S]*?)<\/thead>/.exec(body)?.[1] ?? '';
	return [...thead.matchAll(/<th scope="col">([^<]*)<\/th>/g)].map((match) => match[1]);
}

/** The first body row's cells, as the raw HTML between each cell's tags. */
function firstRow(body: string): string[] {
	const row = /<tbody>(?:<!--.*?-->|\s)*<tr>([\s\S]*?)<\/tr>/.exec(body)?.[1] ?? '';
	return [...row.matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/g)].map((match) => match[1].trim());
}

describe('the flight list', () => {
	it('has one Airline column, then a Flight column, and no carrier columns', () => {
		const columns = headers(html([flight]));
		expect(columns.slice(0, 4)).toEqual(['Date', 'Route', 'Airline', 'Flight']);
		expect(columns.join(' ')).not.toMatch(/carrier/i);
	});

	it('ends with one Actions column', () => {
		const columns = headers(html([flight]));
		expect(columns.at(-1)).toBe('Actions');
		expect(columns.filter((name) => name === 'Actions')).toHaveLength(1);
	});

	it('shows the airline, and the flight number without a thousands comma', () => {
		const cells = firstRow(html([flight]));
		expect(cells[2]).toBe('UA');
		expect(cells[3]).toBe('1234');
	});

	it('shows a dash for a flight with no number', () => {
		const cells = firstRow(html([{ ...flight, flightNumber: null }]));
		expect(cells[3]).toBe('—');
	});

	it('shows a known cabin, fare class and price', () => {
		const cells = firstRow(html([flight]));
		expect(cells.slice(4, 7)).toEqual(['Economy', 'Y', '$100.00']);
	});

	it('shows an unknown cabin, fare class and price as blank cells', () => {
		const cells = firstRow(html([{ ...flight, cabin: null, fareClass: null, priceCents: null }]));
		expect(headers(html([flight])).slice(4, 7)).toEqual(['Cabin', 'Fare class', 'Price']);
		expect(cells.slice(4, 7)).toEqual(['', '', '']);
		expect(cells[7]).toBe('100');
	});

	it('shows the airline as stored, not a constant', () => {
		expect(firstRow(html([{ ...flight, airline: 'ZQ' }]))[2]).toBe('ZQ');
	});

	it('shows the date as plain text in the row header, not as a link', () => {
		const body = html([flight]);
		expect(firstRow(body)[0]).toBe('2199-11-30');
		expect(body).toMatch(/<th scope="row">2199-11-30<\/th>/);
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
		const actionsCell = firstRow(body).at(-1) ?? '';
		expect(actionsCell).toMatch(/<svg[^>]*aria-hidden="true"[^>]*focusable="false"/);
		expect(actionsCell).toContain('stroke="currentColor"');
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
		const cell = firstRow(body).at(-1) ?? '';
		expect(cell.indexOf('title="Edit"')).toBeLessThan(cell.indexOf('title="Delete"'));
		const links = [...body.matchAll(/<a\b[^>]*class="action"[^>]*>/g)].map((m) => m[0]);
		expect(links).toHaveLength(3);
		for (const link of links) expect(link).toContain('title="Edit"');
	});

	it('links to no delete page', () => {
		const body = html([flight, { ...flight, id: '7c0d1e2f-3a4b-4c5d-9e6f-1a2b3c4d5e6f' }]);
		expect(body).not.toMatch(/href="[^"]*\/delete/);
		expect(body).not.toContain('<form');
	});

	it('hides the Delete glyph from screen readers and draws it in the text colour', () => {
		const actionsCell = firstRow(html([flight])).at(-1) ?? '';
		const glyphs = [...actionsCell.matchAll(/<svg\b[^>]*>/g)].map((match) => match[0]);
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

	/** The declarations of the first rule whose selector list is exactly `selectors`. */
	function rule(selectors: string): string {
		const rules = [...style.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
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
		expect(rule('th,td')).toMatch(/white-space:\s*nowrap\s*;/);
	});

	it('does not override the no-wrap rule for any other th or td selector', () => {
		expect(style.replace(rule('th,td'), '')).not.toMatch(/white-space:(?!\s*nowrap)/);
		expect(style).not.toMatch(/text-wrap-mode:\s*wrap|text-wrap:\s*wrap/);
	});

	it('puts the table in a sideways-scrolling container', () => {
		const body = html([flight]);
		expect(body).toMatch(
			/<div class="scroller" role="region" aria-labelledby="flights-caption" tabindex="0"><table>/
		);
		expect(body).toMatch(/<\/table><\/div>/);
		expect(body).toContain('<caption id="flights-caption">');
		expect(rule('.scroller')).toMatch(/overflow-x:\s*auto\s*;/);
		expect(rule('.scroller')).toMatch(/max-width:\s*100%\s*;/);
	});

	it('shows a visible focus ring on the container', () => {
		expect(rule('.scroller:focus-visible')).toMatch(/outline:\s*3px solid var\(--mdt-focus\)/);
	});

	it('puts the Edit and Delete glyphs in one cell, as inline items with no break', () => {
		const actions = firstRow(html([flight])).at(-1) ?? '';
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
