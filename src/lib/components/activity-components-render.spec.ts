import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import ActivityForm from './ActivityForm.svelte';
import DeleteActivityDialog from './DeleteActivityDialog.svelte';
import {
	emptyActivityFormValues,
	type ActivityFormErrors,
	type ActivityFormValues
} from '#lib/activity-form.ts';
import type { PqpActivity } from '#lib/server/pqp-activity.ts';

const save = () => Promise.resolve({ status: 'ok' as const });

/** Drops the scoped-style class Svelte adds to each element, so that patterns read the markup. */
function plain(body: string): string {
	return body.replace(/ class="svelte-[a-z0-9]+"/g, '').replace(/ svelte-[a-z0-9]+"/g, '"');
}

function formHtml(
	extra: {
		errors?: ActivityFormErrors;
		message?: string;
		values?: ActivityFormValues;
		submitLabel?: string;
	} = {}
): string {
	const props = {
		values: emptyActivityFormValues(),
		submitLabel: 'Add PQP activity',
		save,
		...extra
	};
	return plain(render(ActivityForm, { props }).body);
}

function labels(body: string): string[] {
	// A checkbox sits inside its label, so each label's tags and Svelte's markers are dropped.
	return [...body.matchAll(/<label\b[^>]*>([\s\S]*?)<\/label>/g)].map((match) =>
		match[1].replace(/<[^>]*>/g, '').trim()
	);
}

function input(body: string, name: string): string {
	return new RegExp(`<input\\b[^>]*name="${name}"[^>]*>`).exec(body)?.[0] ?? '';
}

describe('the activity form', () => {
	it('has the date, description, PQP, PQF and mark fields, in that order, and no flight field', () => {
		const body = formHtml();
		expect(labels(body)).toEqual([
			'Activity date',
			'Description',
			'PQP',
			'Counted as a Premier qualifying flight (PQF)',
			'Annual recurring'
		]);
		for (const name of ['origin', 'destination', 'flightNumber', 'cabin', 'priceCents']) {
			expect(body).not.toContain(`name="${name}"`);
		}
	});

	it('posts by method, so that a native submit would be answered with 405, and has no action', () => {
		const body = formHtml();
		expect(body).toMatch(/<form method="post"/);
		expect(body).not.toMatch(/<form[^>]*\saction=/);
	});

	it('requires the date, description and PQP, and gives the date a date input', () => {
		const body = formHtml();
		expect(input(body, 'activityDate')).toContain('type="date"');
		for (const name of ['activityDate', 'description', 'pqp']) {
			expect(input(body, name)).toContain('required');
		}
		expect(input(body, 'pqf')).toContain('type="checkbox"');
		expect(input(body, 'pqf')).not.toContain('required');
	});

	it('shows the values it was given, and a checked box for a PQF', () => {
		const body = formHtml({
			values: {
				activityDate: '2099-01-01',
				description: 'Fictional seat purchase',
				pqp: '-12.5',
				pqf: 'on',
				annualRecurring: ''
			}
		});
		expect(input(body, 'activityDate')).toContain('value="2099-01-01"');
		expect(input(body, 'description')).toContain('value="Fictional seat purchase"');
		expect(input(body, 'pqp')).toContain('value="-12.5"');
		expect(input(body, 'pqf')).toContain('checked');
		expect(input(formHtml(), 'pqf')).not.toContain('checked');
	});

	it('has one control for the annual recurring mark, a checkbox that shows the saved value', () => {
		const body = formHtml();
		expect(body.match(/name="annualRecurring"/g)).toHaveLength(1);
		expect(body).not.toContain('type="hidden"');
		const box = input(body, 'annualRecurring');
		expect(box).toContain('type="checkbox"');
		expect(box).not.toContain('required');
		// It is off for a new row, and on for a saved row that is marked.
		expect(box).not.toContain('checked');
		const marked = formHtml({ values: { ...emptyActivityFormValues(), annualRecurring: 'on' } });
		expect(marked.match(/name="annualRecurring"/g)).toHaveLength(1);
		expect(input(marked, 'annualRecurring')).toContain('checked');
		expect(input(marked, 'pqf')).not.toContain('checked');
	});

	it('ties the mark’s help, and the server’s refusal of it, to its checkbox', () => {
		const error = 'Enter true or false: true only for PQP that comes once a year.';
		for (const errors of [{}, { annualRecurring: error }] as ActivityFormErrors[]) {
			const body = formHtml({ errors });
			const box = input(body, 'annualRecurring');
			const described = (/aria-describedby="([^"]*)"/.exec(box)?.[1] ?? '').split(' ');
			const notes = described.map(
				(id) => new RegExp(`<small id="${id}"[^>]*>([^<]*)</small>`).exec(body)?.[1]
			);
			expect(notes).toEqual([
				'Comes once a year, such as starter PQP. It counts in full, and is left out of the monthly rate.',
				...Object.values(errors)
			]);
			expect(box.includes('aria-invalid="true"')).toBe('annualRecurring' in errors);
		}
	});

	it('keeps the submit button disabled until the page’s JavaScript runs', () => {
		expect(formHtml()).toMatch(/<button[^>]*type="submit"[^>]*disabled/);
	});

	it('shows each error beside its field and marks the field invalid, with an alert on top', () => {
		const body = formHtml({ errors: { pqp: 'Enter a PQP other than 0.' } });
		expect(input(body, 'pqp')).toContain('aria-invalid="true"');
		expect(input(body, 'description')).not.toContain('aria-invalid');
		expect(body).toMatch(
			/<small id="[^"]*-pqp-error" class="error">Enter a PQP other than 0\.<\/small>/
		);
		expect(body).toContain('role="alert">Fix the fields marked below');
		expect(formHtml()).not.toContain('role="alert"');
	});

	it('shows a message that blames no field in an alert', () => {
		expect(formHtml({ message: 'The server had a problem.' })).toContain(
			'<p class="error" role="alert">The server had a problem.</p>'
		);
	});
});

const row: PqpActivity = {
	id: '3f2b8c1e-9d4a-4e7b-8a6c-0b1d2e3f4a5b',
	activityDate: '2099-01-01',
	description: 'Fictional seat purchase',
	pqpTenths: -12505,
	pqf: true,
	annualRecurring: false
};

function dialogHtml(shown: PqpActivity | null): string {
	return plain(render(DeleteActivityDialog, { props: { activity: shown } }).body);
}

describe('the activity delete dialog', () => {
	it('is a native dialog, labelled by its heading and described by the warning and the details', () => {
		const body = dialogHtml(row);
		const titleId = /<dialog\b[^>]*aria-labelledby="([^"]+)"/.exec(body)?.[1] ?? '';
		const described = /<dialog\b[^>]*aria-describedby="([^"]+)"/.exec(body)?.[1] ?? '';
		const [warningId, detailsId, ...rest] = described.split(' ');
		expect(rest).toEqual([]);
		expect(body).toContain(`<h2 id="${titleId}">Delete this PQP activity?</h2>`);
		expect(body).toContain(`<p id="${warningId}">This cannot be undone.</p>`);
		expect(body).toContain(`<dl id="${detailsId}">`);
		expect(new Set([titleId, warningId, detailsId]).size).toBe(3);
		expect(body).not.toMatch(/<dialog\b[^>]*\bopen\b/);
	});

	it('names the row: date, description, PQP and PQF', () => {
		const body = dialogHtml(row);
		expect(body).toContain('<dd>2099-01-01</dd>');
		expect(body).toContain('<dd>Fictional seat purchase</dd>');
		expect(body).toContain('<dd>-1,250.5</dd>');
		expect(body).toContain('<dd>Yes</dd>');
	});

	it('has a Cancel button and a Delete button, and no message until a delete fails', () => {
		const body = dialogHtml(row);
		expect(body).toMatch(/<button type="button" autofocus[^>]*>\s*Cancel\s*<\/button>/);
		expect(body).toMatch(
			/<button type="button" class="delete"[^>]*>(?:<!---->)?Delete(?:<!---->)?<\/button>/
		);
		expect(body).not.toContain('role="alert"');
	});

	it('names no row, and shows no contents, when it was given none', () => {
		const body = dialogHtml(null);
		expect(body).toMatch(/<dialog\b/);
		expect(body).not.toContain('Delete this PQP activity?');
		expect(body).not.toContain('<dl');
	});
});

describe('the Cancel link beside the submit button', () => {
	/** The tag of the link whose text is Cancel, and the position of the tag in the markup. */
	function cancel(body: string): { tag: string; at: number } {
		const match = /<a\b[^>]*>\s*Cancel\s*<\/a>/.exec(body);
		return { tag: match?.[0] ?? '', at: match?.index ?? -1 };
	}

	it('is a link to /activity, drawn as the secondary button', () => {
		const { tag } = cancel(formHtml());
		expect(tag).toMatch(/\shref="\/activity"/);
		expect(tag).toMatch(/\sclass="button"/);
		expect(tag).not.toMatch(/primary/);
		expect(tag).not.toMatch(/type=/);
	});

	it('comes after the submit button, which stays the only primary one', () => {
		const body = formHtml();
		const submit = body.search(/<button\b[^>]*type="submit"/);
		expect(submit).toBeGreaterThan(-1);
		expect(cancel(body).at).toBeGreaterThan(submit);
		expect(body.match(/class="[^"]*\bprimary\b/g)).toHaveLength(1);
		expect(body.match(/type="submit"/g)).toHaveLength(1);
	});

	it('is on the form as the edit page renders it, with its label', () => {
		const body = formHtml({ submitLabel: 'Save changes' });
		expect(body).toContain('Save changes');
		expect(cancel(body).tag).toMatch(/href="\/activity"/);
	});
});
