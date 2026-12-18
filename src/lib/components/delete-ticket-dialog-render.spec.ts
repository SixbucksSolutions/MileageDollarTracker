import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import DeleteTicketDialog from './DeleteTicketDialog.svelte';
import { colourLiterals, withoutComments } from '#lib/styles/palette-support.ts';

// Every value is fictional: a made-up id and a made-up airfare.
const ticket = { id: '00000000-0000-4000-8000-0000000000e1', airfareCents: 128450, flights: 2 };

function html(shown = ticket): string {
	const body = render(DeleteTicketDialog, { props: { ticket: shown } }).body;
	// Svelte adds a scoped-style class such as `svelte-p5gpns` to each element; drop it, so that the
	// patterns below read the markup the component wrote.
	return body.replace(/ class="svelte-[a-z0-9]+"/g, '').replace(/ svelte-[a-z0-9]+"/g, '"');
}

describe('the ticket delete dialog', () => {
	it('is a native dialog, labelled by its heading, and closed until it is opened', () => {
		const body = html();
		const titleId = /<dialog\b[^>]*aria-labelledby="([^"]+)"/.exec(body)?.[1] ?? '';
		expect(titleId).not.toBe('');
		expect(body).toContain(`<h2 id="${titleId}">Delete this ticket?</h2>`);
		expect(body).not.toMatch(/<dialog\b[^>]*\sopen/);
	});

	it('is described by the warning and the ticket’s details, since focus starts on Cancel', () => {
		const body = html();
		const described = /<dialog\b[^>]*aria-describedby="([^"]+)"/.exec(body)?.[1] ?? '';
		const [warningId, detailsId, ...rest] = described.split(' ');
		expect(rest).toEqual([]);
		expect(body).toMatch(new RegExp(`<p id="${warningId}">\\s*This cannot be undone\\.`));
		expect(body).toContain(`<dl id="${detailsId}">`);
		expect(new Set([warningId, detailsId]).size).toBe(2);
	});

	it('says what a delete does to the flights', () => {
		expect(html()).toContain(
			'Its flights are taken off it, so each has no price and shows an estimate'
		);
	});

	it('names the ticket: its airfare and how many flights it holds', () => {
		const body = html();
		expect(body).toContain('<dd>$1,284.50</dd>');
		expect(body).toContain('<dd>2</dd>');
		const other = html({ ...ticket, airfareCents: 5, flights: 1 });
		expect(other).toContain('<dd>$0.05</dd>');
		expect(other).toContain('<dd>1</dd>');
	});

	it('has no form and no action, since the delete goes through the API', () => {
		const body = html();
		expect(body).not.toContain('<form');
		expect(body).not.toContain('action=');
		expect(body).not.toContain('?/delete');
	});

	it('has Cancel before a Delete button that is a plain button and is not disabled', () => {
		const body = html();
		const cancel = body.indexOf('>Cancel</button>');
		const del = body.search(/<button type="button" class="delete">(?:<!---->)?Delete/);
		expect(cancel).toBeGreaterThan(-1);
		expect(del).toBeGreaterThan(cancel);
		expect(body).not.toMatch(/<button[^>]*disabled/);
	});

	it('shows no alert until a delete fails', () => {
		expect(html()).not.toContain('role="alert"');
	});

	it('holds no colour literal in its styles', () => {
		const svelte = readFileSync(new URL('./DeleteTicketDialog.svelte', import.meta.url), 'utf8');
		const style = withoutComments(/<style>([\s\S]*?)<\/style>/.exec(svelte)?.[1] ?? '');
		expect(style).not.toBe('');
		expect(colourLiterals(style)).toEqual([]);
	});
});
