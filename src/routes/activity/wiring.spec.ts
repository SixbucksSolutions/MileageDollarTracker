// Source checks for how the activity pages and components are wired to the client in
// `activity-client.ts`, as `flights/wiring.spec.ts` does for the flight pages.
//
// There is no DOM library or browser here, so these read the sources. They catch the wiring being
// removed or changed to another call, which the unit tests of `activity-client.ts` cannot see. The
// logic itself is tested in `activity-client.spec.ts`, and the 405 of a `POST` to a page is checked
// on a running server by `scripts/check-pages-405.js`.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

function source(path: string): string {
	return readFileSync(new URL(path, import.meta.url), 'utf8');
}

const addPage = source('./new/+page.svelte');
const editPage = source('./[id]/+page.svelte');
const listPage = source('./+page.svelte');
const form = source('../../lib/components/ActivityForm.svelte');
const dialog = source('../../lib/components/DeleteActivityDialog.svelte');

describe('the add page', () => {
	it('saves with activityAdder, through the page’s fetch, with one key made when the form opens', () => {
		// At the top level of the script, so it runs once for each time the page opens.
		expect(addPage).toMatch(/^\tconst save = activityAdder\(fetch\);$/m);
		expect(addPage).toMatch(/<ActivityForm[^>]*\s\{save\}/);
		expect(addPage).not.toContain('updateActivity');
	});

	it('gives the form no action and no errors of its own', () => {
		expect(addPage).not.toMatch(/\saction=/);
		expect(addPage).not.toContain('form?.');
	});
});

describe('the edit page', () => {
	it('saves with updateActivity, for the row in the address', () => {
		expect(editPage).toContain('updateActivity(fetch, params.id, value)');
		expect(editPage).not.toContain('createActivity');
	});

	it('gives the form no action and no errors of its own, and offers no delete', () => {
		expect(editPage).not.toMatch(/\saction=/);
		expect(editPage).not.toContain('form?.');
		expect(editPage).not.toContain('deleteActivity');
	});
});

describe('the activity form', () => {
	it('hands its submit event to handleActivitySubmit, which stops the native submit', () => {
		expect(form).toContain('onsubmit={submit}');
		expect(form).toContain('handleActivitySubmit(event,');
	});

	it('sets its errors and message from the outcome', () => {
		expect(form).toMatch(/setErrors:\s*\(next\)\s*=>\s*\(errors = next\)/);
		expect(form).toMatch(/setMessage:\s*\(next\)\s*=>\s*\(message = next\)/);
	});

	it('checks the form with parseActivityForm, the same rules as the API', () => {
		expect(form).toContain('parse: parseActivityForm');
	});

	it('goes on to the list with fresh data, and reads the busy flag from the submitter', () => {
		expect(form).toContain("goto(resolve('/activity'), { invalidateAll: true })");
		expect(form).toContain('onBusyChange: (value) => (busy = value)');
	});

	it('disables the submit button while busy, and puts focus back on it after a message', () => {
		expect(form).toMatch(/<button[^>]*type="submit"[^>]*disabled=\{busy \|\| !ready\}/);
		expect(form).toContain('submitButton?.focus()');
	});
});

describe('the delete dialog', () => {
	it('deletes through the API, with the page’s fetch, and refreshes the list', () => {
		expect(dialog).toContain('deleteActivity(fetch, activityId)');
		expect(dialog).toContain('await invalidateAll()');
		expect(dialog).toContain('handleActivityDeleteClick({');
	});

	it('sets its message from the outcome', () => {
		expect(dialog).toMatch(/setMessage:\s*\(next\)\s*=>\s*\(message = next\)/);
	});

	it('disables Delete and Cancel while busy, and puts focus back on Delete after a message', () => {
		expect(dialog).toMatch(/<DeleteButton onclick=\{remove\} disabled=\{busy\}>/);
		expect(dialog).toMatch(/disabled=\{busy\}[\s\S]*?>\s*Cancel\s*<\/button>/);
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

	it('keeps the order of open: set the row, flush, then show the dialog', () => {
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

describe('the activity list', () => {
	it('moves focus to its heading and announces "PQP activity deleted." after a delete', () => {
		expect(listPage).toContain('<h1 tabindex="-1" bind:this={heading}>');
		expect(listPage).toContain("announcement = 'PQP activity deleted.'");
		expect(listPage).toContain('heading?.focus()');
		expect(listPage).toMatch(/role="status"/);
	});

	it('does not import the airport table or the flight rules', () => {
		for (const file of [listPage, addPage, editPage, form, dialog]) {
			expect(file).not.toMatch(/airports(-data)?\.ts|flight-rules|flight-form/);
		}
	});
});
