// Source checks for how the ticket pages and components are wired to the client in `ticket-client.ts`.
//
// There is no DOM library or browser here, so these read the sources. They catch the wiring being
// removed or changed to another call, which the unit tests of `ticket-client.ts` cannot see. The logic
// itself is tested in `ticket-client.spec.ts`, and the 405 of a `POST` to a page is checked on a running
// server by `scripts/check-pages-405.js`.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

function source(path: string): string {
	return readFileSync(new URL(path, import.meta.url), 'utf8');
}

const newPage = source('./new/+page.svelte');
const ticketPage = source('./[id]/+page.svelte');
const form = source('../../lib/components/TicketForm.svelte');
const dialog = source('../../lib/components/DeleteTicketDialog.svelte');

describe('the new ticket page', () => {
	it('saves with ticketAdder, through the page’s fetch, with one key made when the page opens', () => {
		// At the top level of the script, so it runs once for each time the page opens.
		expect(newPage).toMatch(/^\tconst save = ticketAdder\(fetch\);$/m);
		expect(newPage).toMatch(/<TicketForm[^>]*\s\{save\}/);
		expect(newPage).not.toContain('updateTicket');
	});

	it('gives the form no action and no errors of its own', () => {
		expect(newPage).not.toMatch(/\saction=/);
		expect(newPage).not.toContain('form?.');
	});
});

describe('the ticket page', () => {
	it('saves with updateTicket, for the ticket in the address', () => {
		expect(ticketPage).toContain('updateTicket(fetch, params.id, value)');
		expect(ticketPage).not.toContain('createTicket');
		expect(ticketPage).not.toContain('ticketAdder');
	});

	it('opens the delete dialog from a button, which is the only way to delete', () => {
		expect(ticketPage).toMatch(/onclick=\{\(event\) => dialog\?\.open\(event\.currentTarget\)\}/);
		expect(ticketPage).toContain('<DeleteTicketDialog');
		expect(ticketPage).not.toContain('deleteTicket');
	});

	it('gives the form no action and no errors of its own', () => {
		expect(ticketPage).not.toMatch(/\saction=/);
		expect(ticketPage).not.toContain('form?.');
	});
});

describe('the ticket form', () => {
	it('hands its submit event to handleTicketSubmit, which stops the native submit', () => {
		expect(form).toContain('onsubmit={submit}');
		expect(form).toContain('handleTicketSubmit(event,');
	});

	it('checks the airfare and the ticked flights with parseTicketForm, and previews with ticketPreview', () => {
		expect(form).toMatch(/parse: \(\) =>\s*parseTicketForm\(/);
		expect(form).toContain('ticketPreview(airfare, flights, picked)');
	});

	it('sets its errors, message and conflicts from the outcome', () => {
		expect(form).toMatch(/setErrors:\s*\(next\)\s*=>\s*\(errors = next\)/);
		expect(form).toMatch(/setMessage:\s*\(next\)\s*=>\s*\(message = next\)/);
		expect(form).toMatch(/setConflicts:\s*\(next\)\s*=>\s*\(conflicts = next\)/);
	});

	it('goes on to the flight list with fresh data, and reads the busy flag from the submitter', () => {
		expect(form).toContain("goto(resolve('/flights'), { invalidateAll: true })");
		expect(form).toContain('onBusyChange: (value) => (busy = value)');
	});

	it('disables the save button while busy, and puts focus back on it after a message', () => {
		expect(form).toMatch(/<button[^>]*type="submit"[^>]*disabled=\{busy \|\| !ready\}/);
		expect(form).toContain('submitButton?.focus()');
	});

	it('keeps the airfare field to digits and a point, and runs no browser check of its own', () => {
		expect(form).toContain("use:allowCharacters={'decimal'}");
		expect(form).toMatch(/<form method="post" novalidate/);
	});
});

describe('the delete dialog', () => {
	it('deletes through the API, with the page’s fetch, and goes on to the flight list with fresh data', () => {
		expect(dialog).toContain('deleteTicket(fetch, ticket.id)');
		expect(dialog).toContain("goto(resolve('/flights'), { invalidateAll: true })");
		expect(dialog).toContain('handleTicketDelete({');
	});

	it('sets its message from the outcome', () => {
		expect(dialog).toMatch(/setMessage:\s*\(next\)\s*=>\s*\(message = next\)/);
	});

	it('disables Delete and Cancel while busy, and puts focus back on Delete after a message', () => {
		expect(dialog).toMatch(/<DeleteButton[^>]*disabled=\{busy\}/);
		expect(dialog).toMatch(/<button[^>]*disabled=\{busy\}/);
		expect(dialog).toContain("querySelector<HTMLElement>('button.delete')?.focus()");
	});

	it('shows the dialog again if it is closed during a request, and does not open then', () => {
		expect(dialog).toMatch(/if \(busy && !deleted\) \{[^}]*dialog\.showModal\(\)/);
		expect(dialog).toMatch(/typeof dialog\.showModal !== 'function' \|\| busy\) return/);
		expect(dialog).toContain('if (busy) event.preventDefault()');
	});

	it('clears `deleted` in open, so that a later close during a request is undone', () => {
		const open = /export function open\([^)]*\): void \{([\s\S]*?)\n\t\}/.exec(dialog)?.[1] ?? '';
		expect(open).toContain('deleted = false;');
	});
});
