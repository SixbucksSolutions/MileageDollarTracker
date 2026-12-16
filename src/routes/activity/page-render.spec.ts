import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import Page from './+page.svelte';
import type { ActivityRow } from '#lib/activity-reads.ts';

// Every value is fictional: made-up rows on dates far in the past or the future.
const row: ActivityRow = {
	id: '3f2b8c1e-9d4a-4e7b-8a6c-0b1d2e3f4a5b',
	activityDate: '2099-01-01',
	description: 'Fictional seat purchase',
	pqpTenths: 125,
	pqf: false,
	annualRecurring: false
};

function html(activity: ActivityRow[]): string {
	const props = {
		data: {
			activity,
			schema: { ok: true as const, version: 6 },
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

function headers(body: string): string[] {
	const thead = /<thead>([\s\S]*?)<\/thead>/.exec(body)?.[1] ?? '';
	return [...thead.matchAll(/<th scope="col"[^>]*>([^<]*)<\/th>/g)].map((match) => match[1]);
}

/**
 * The cells of every body row, in every year's body, as the raw HTML between each cell's tags. A
 * year's cell, which spans its rows (card #129), is left out, so that each row's cells start at
 * its date.
 */
function rows(body: string): string[][] {
	return [...body.matchAll(/<tbody>([\s\S]*?)<\/tbody>/g)].flatMap((tbody) =>
		[...tbody[1].matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map((tr) =>
			[...tr[1].matchAll(/<t[hd]([^>]*)>([\s\S]*?)<\/t[hd]>/g)]
				.filter((cell) => !cell[1].includes('scope="rowgroup"'))
				.map((cell) => cell[2].trim())
		)
	);
}

/** Each year's cell: its year, its rowspan and the number of rows in its body. */
function years(body: string): { year: string; rowspan: number; rows: number }[] {
	return [...body.matchAll(/<tbody>([\s\S]*?)<\/tbody>/g)].map((tbody) => {
		const cells = [
			...tbody[1].matchAll(/<th scope="rowgroup" rowspan="(\d+)" class="mid year">([^<]*)<\/th>/g)
		];
		expect(cells, 'one year cell in each body').toHaveLength(1);
		// Svelte's markers are comments, which are left out here.
		const firstRow = /<tr>([\s\S]*?)<\/tr>/.exec(tbody[1])?.[1].replace(/<!--[\s\S]*?-->/g, '');
		expect(firstRow?.startsWith(cells[0][0]), 'the year cell opens the first row').toBe(true);
		return {
			year: cells[0][2].trim(),
			rowspan: Number(cells[0][1]),
			rows: [...tbody[1].matchAll(/<tr>/g)].length
		};
	});
}

describe('the activity list', () => {
	it('has the year, date, description, PQP, PQF, annual and actions columns (cards #129, #153)', () => {
		expect(headers(html([row]))).toEqual([
			'Year',
			'Date',
			'Description',
			'PQP',
			'PQF',
			'Annual',
			'Actions'
		]);
	});

	it('shows each year once, in a cell that spans its rows, newest first (card #129)', () => {
		const body = html([
			{ ...row, id: 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d', activityDate: '2099-06-01' },
			row,
			{ ...row, id: 'b1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d', activityDate: '2098-12-31' }
		]);
		expect(years(body)).toEqual([
			{ year: '2099', rowspan: 2, rows: 2 },
			{ year: '2098', rowspan: 1, rows: 1 }
		]);
		// The date keeps its full ISO 8601 form, in the order the load gave.
		expect(rows(body).map((cells) => cells[0])).toEqual(['2099-06-01', '2099-01-01', '2098-12-31']);
	});

	it('shows each row’s date as the row header, then its description, PQP and PQF', () => {
		const body = html([row]);
		expect(body).toMatch(/<th scope="row" class="mid">2099-01-01<\/th>/);
		expect(rows(body)[0].slice(0, 4)).toEqual([
			'2099-01-01',
			'Fictional seat purchase',
			'12.5',
			'No'
		]);
	});

	it('shows PQP with thousands separators, a decimal place only when it has one, and a sign', () => {
		const body = html([
			{ ...row, id: 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d', pqpTenths: 12505 },
			{ ...row, id: 'b1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d', pqpTenths: 2500 },
			{ ...row, id: 'c1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d', pqpTenths: -125 },
			{ ...row, id: 'd1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d', pqpTenths: -12000000 }
		]);
		// A negative value has the minus sign U+2212 in this number column (card #130).
		expect(rows(body).map((cells) => cells[2])).toEqual([
			'1,250.5',
			'250',
			'\u221212.5',
			'\u22121,200,000'
		]);
	});

	it('shows the PQF as Yes or No, as the flight list does', () => {
		const body = html([row, { ...row, id: 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d', pqf: true }]);
		expect(rows(body).map((cells) => cells[3])).toEqual(['No', 'Yes']);
	});

	it('shows the annual recurring mark as Yes or No, after the PQF and not from it', () => {
		const body = html([
			{ ...row, pqf: true },
			{ ...row, id: 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d', annualRecurring: true }
		]);
		expect(rows(body).map((cells) => cells.slice(3, 5))).toEqual([
			['Yes', 'No'],
			['No', 'Yes']
		]);
	});

	it('shows the rows in the order the load gave them', () => {
		const body = html([
			{ ...row, id: 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d', activityDate: '2099-06-01' },
			row
		]);
		expect(rows(body).map((cells) => cells[0])).toEqual(['2099-06-01', '2099-01-01']);
	});

	it('escapes a description, so that markup in one is text', () => {
		const body = html([{ ...row, description: '<b>Fictional</b> & more' }]);
		expect(body).toContain('&lt;b>Fictional&lt;/b> &amp; more');
		expect(body).not.toContain('<b>Fictional');
	});

	it('gives each row an Edit link to its own row, named for it, with a hidden glyph', () => {
		const other = {
			...row,
			id: '7c0d1e2f-3a4b-4c5d-9e6f-1a2b3c4d5e6f',
			description: 'Fictional two'
		};
		const body = html([row, other]);
		const links = [...body.matchAll(/<a\b[^>]*class="action"[^>]*>/g)].map((match) => match[0]);
		expect(links).toHaveLength(2);
		expect(links[0]).toContain('href="/activity/3f2b8c1e-9d4a-4e7b-8a6c-0b1d2e3f4a5b"');
		expect(links[0]).toContain('title="Edit"');
		expect(links[0]).toContain(
			'aria-label="Edit PQP activity Fictional seat purchase on 2099-01-01"'
		);
		expect(links[1]).toContain('href="/activity/7c0d1e2f-3a4b-4c5d-9e6f-1a2b3c4d5e6f"');
		expect(links[1]).toContain('aria-label="Edit PQP activity Fictional two on 2099-01-01"');
		const actions = rows(body)[0].at(-1) ?? '';
		for (const glyph of actions.match(/<svg\b[^>]*>/g) ?? []) {
			expect(glyph).toContain('aria-hidden="true"');
			expect(glyph).toContain('stroke="currentColor"');
		}
	});

	it('gives each row a Delete button after the Edit link, with no href and its own name', () => {
		const body = html([row]);
		const buttons = [...body.matchAll(/<button\b[^>]*class="action"[^>]*>/g)].map((m) => m[0]);
		expect(buttons).toHaveLength(1);
		expect(buttons[0]).toContain('type="button"');
		expect(buttons[0]).toContain('title="Delete"');
		expect(buttons[0]).not.toContain('href');
		expect(buttons[0]).toContain(
			'aria-label="Delete PQP activity Fictional seat purchase on 2099-01-01"'
		);
		const actions = rows(body)[0].at(-1) ?? '';
		expect(actions.indexOf('title="Edit"')).toBeLessThan(actions.indexOf('title="Delete"'));
	});

	it('links to no delete page and has no form', () => {
		const body = html([row]);
		expect(body).not.toMatch(/href="[^"]*\/delete/);
		expect(body).not.toContain('<form');
	});

	it('links to the add page', () => {
		expect(html([row])).toContain('href="/activity/new"');
		expect(html([])).toContain('href="/activity/new"');
	});

	it('has a dialog that is closed and names no row until a Delete button opens it', () => {
		const body = html([row]);
		expect(body).toMatch(/<dialog\b/);
		expect(body).not.toMatch(/<dialog\b[^>]*\bopen\b/);
		expect(body).not.toContain('Delete this PQP activity?');
	});

	it('shows no table, no dialog and no action links when there are no rows', () => {
		const body = html([]);
		expect(body).toContain('No PQP activity yet.');
		expect(body).not.toContain('<table');
		expect(body).not.toContain('<dialog');
		expect(body).not.toContain('class="action"');
	});
});

describe('the activity list on a narrow window', () => {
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

	it('keeps every heading and cell on one line, in a sideways-scrolling container', () => {
		expect(rule('table :global(:is(th,td))', tableStyle)).toMatch(/white-space:\s*nowrap\s*;/);
		const body = html([row]);
		expect(body).toMatch(
			/<div class="scroller" role="region" aria-labelledby="activity-caption" tabindex="0"><table>/
		);
		expect(body).toContain('<caption id="activity-caption">');
		expect(rule('.scroller')).toMatch(/overflow-x:\s*auto\s*;/);
		expect(rule('.scroller')).toMatch(/max-width:\s*100%\s*;/);
	});

	it('does not put the empty-list message in the scrolling container', () => {
		expect(html([])).not.toContain('scroller');
	});
});
