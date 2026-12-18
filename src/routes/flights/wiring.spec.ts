// Source checks for how the pages and components are wired to the client in `flight-client.ts`.
//
// There is no DOM library or browser here, so these read the sources. They catch the wiring being
// removed or changed to another call, which the unit tests of `flight-client.ts` cannot see. The
// logic itself is tested in `flight-client.spec.ts`, and the 405 of a `POST` to a page is checked on
// a running server by `scripts/check-pages-405.js`.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

function source(path: string): string {
	return readFileSync(new URL(path, import.meta.url), 'utf8');
}

const addPage = source('./new/+page.svelte');
const editPage = source('./[id]/+page.svelte');
const listPage = source('./+page.svelte');
const form = source('../../lib/components/FlightForm.svelte');
const dialog = source('../../lib/components/DeleteFlightDialog.svelte');
const confirm = source('../../lib/components/DeleteFlightConfirm.svelte');

describe('the add page', () => {
	it('saves with flightAdder, through the page’s fetch, with one key made when the form opens', () => {
		// At the top level of the script, so it runs once for each time the page opens.
		expect(addPage).toMatch(/^\tconst save = flightAdder\(fetch\);$/m);
		expect(addPage).toMatch(/<FlightForm[^>]*\s\{save\}/);
		expect(addPage).not.toContain('updateFlight');
	});

	it('gives the form no action and no errors of its own', () => {
		expect(addPage).not.toMatch(/\saction=/);
		expect(addPage).not.toContain('form?.');
	});
});

describe('the edit page', () => {
	it('saves with updateFlight, for the flight in the address', () => {
		expect(editPage).toMatch(/updateFlight\(fetch, params\.id, value, data\.ticket !== null\)/);
		expect(editPage).not.toContain('createFlight');
	});

	it('gives the form no action and no errors of its own', () => {
		expect(editPage).not.toMatch(/\saction=/);
		expect(editPage).not.toContain('form?.');
	});
});

describe('the flight form', () => {
	it('hands its submit event to handleFlightSubmit, which stops the native submit', () => {
		expect(form).toContain('onsubmit={submit}');
		expect(form).toContain('handleFlightSubmit(event,');
	});

	it('sets its errors and message from the outcome', () => {
		expect(form).toMatch(/setErrors:\s*\(next\)\s*=>\s*\(errors = next\)/);
		expect(form).toMatch(/setMessage:\s*\(next\)\s*=>\s*\(message = next\)/);
	});

	it('goes on to the list with fresh data, and reads the busy flag from the submitter', () => {
		expect(form).toContain("goto(resolve('/flights'), { invalidateAll: true })");
		expect(form).toContain('onBusyChange: (value) => (busy = value)');
	});

	it('disables the submit button while busy, and puts focus back on it after a message', () => {
		expect(form).toMatch(/<button[^>]*type="submit"[^>]*disabled=\{busy \|\| !ready\}/);
		expect(form).toContain('submitButton?.focus()');
	});
});

describe('the delete dialog', () => {
	it('deletes through the API, with the page’s fetch, and refreshes the list', () => {
		expect(dialog).toContain('deleteFlight(fetch, flightId)');
		expect(dialog).toContain('await invalidateAll()');
		expect(dialog).toContain('handleDeleteClick({');
	});

	it('sets its message from the outcome', () => {
		expect(dialog).toMatch(/setMessage:\s*\(next\)\s*=>\s*\(message = next\)/);
	});

	it('disables Delete and Cancel while busy, and puts focus back on Delete after a message', () => {
		expect(dialog).toContain('disabled={busy}');
		expect(dialog).toMatch(/<DeleteFlightConfirm[^>]*\{busy\}/);
		expect(confirm).toContain('disabled={busy}');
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

	it('keeps the order of open: set the flight, flush, then show the dialog', () => {
		const set = dialog.indexOf('opened = next;');
		const flush = dialog.indexOf('flushSync();');
		const show = dialog.indexOf('dialog.showModal();', flush);
		expect(set).toBeGreaterThan(-1);
		expect(flush).toBeGreaterThan(set);
		expect(show).toBeGreaterThan(flush);
	});

	it('tells the list when a delete has gone through', () => {
		expect(dialog).toContain('ondeleted?.()');
		expect(listPage).toContain('ondeleted={deleted}');
	});
});

describe('the import page', () => {
	const importPage = source('./import/+page.svelte');

	it('reads the file in the browser with the parser, and shows a refused file’s message', () => {
		expect(importPage).toContain('await file.text()');
		expect(importPage).toContain('parseActivityCsv(text)');
		expect(importPage).toContain('fileMessage = parsed.message');
		expect(importPage).toContain('buildImportPreview(parsed.rows, data.saved, data.savedActivity)');
	});

	it('saves with saveImport, through the page’s fetch, and has no form to post', () => {
		expect(importPage).toContain('saveImport(fetch, items)');
		expect(importPage).toMatch(
			/submitter\.submit\(\{\s*flights: preview\.newFlights,\s*updates: preview\.changedFlights,\s*activity: preview\.newActivity\s*\}\)/
		);
		expect(importPage).not.toContain('<form');
		expect(importPage).not.toMatch(/\saction=/);
	});

	it('goes on to the list with fresh data, and reads the busy flag from the submitter', () => {
		expect(importPage).toContain("goto(resolve('/flights'), { invalidateAll: true })");
		expect(importPage).toContain('onBusyChange: (value) => (busy = value)');
	});

	it('disables Save while busy, and shows it only when there are new or changed flights or activity', () => {
		expect(importPage).toMatch(/<button[^>]*disabled=\{busy \|\| !ready\}[^>]*onclick=\{save\}/);
		expect(importPage).toMatch(/\{:else if newCount > 0\}\s*<p>\s*<button/);
		expect(importPage).toContain(
			'preview.newFlights.length + preview.changedFlights.length + preview.newActivity.length'
		);
	});

	it('is linked from the flight list', () => {
		expect(listPage).toContain("resolve('/flights/import')");
	});

	it('refuses a file that is too large before it reads it', () => {
		const check = importPage.indexOf('fileSizeMessage(file.size)');
		const read = importPage.indexOf('await file.text()');
		expect(check).toBeGreaterThan(-1);
		expect(read).toBeGreaterThan(check);
		expect(importPage.slice(check, read)).toContain('return;');
	});

	it('keeps the preview as raw state, because it is only ever replaced', () => {
		expect(importPage).toContain('let preview = $state.raw<ImportPreview | null>(null);');
	});

	it('reads out the counts in a status line that is always on the page', () => {
		expect(importPage).toContain('summary = previewSummary(preview)');
		expect(importPage).toMatch(/^<p class="visually-hidden" role="status">\{summary\}<\/p>$/m);
	});

	it('stops offering Save once the flights are saved, even if the list did not open', () => {
		expect(importPage).toMatch(/outcome\.status === 'saved'\) \{\s*saved = true;/);
		expect(importPage).toMatch(/\{#if saved\}[\s\S]*?\{:else if preview\.tooMany\}/);
	});
});

describe('the flight list', () => {
	it('moves focus to its heading and announces "Flight deleted." after a delete', () => {
		expect(listPage).toContain('<h1 tabindex="-1" bind:this={heading}>');
		expect(listPage).toContain("announcement = 'Flight deleted.'");
		expect(listPage).toContain('heading?.focus()');
		expect(listPage).toMatch(/role="status"/);
	});
});
