import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import Page from './+page.svelte';

// Every value is fictional: made-up routes on dates far in the past or the future.
const values = {
	departureDate: '2199-11-30',
	origin: 'ZZA',
	destination: 'ZZB',
	flightNumber: '4321',
	cabin: 'economy',
	fareClass: 'Y',
	priceCents: '123.45',
	pqp: '678',
	pqf: '',
	flownMiles: '910'
};

function html(): string {
	const props = {
		data: { values, schema: { ok: true as const, version: 4 } },
		params: { id: '3f2b8c1e-9d4a-4e7b-8a6c-0b1d2e3f4a5b' },
		// There are no form actions, so a page has no action result.
		form: undefined
	};
	return render(Page, { props }).body;
}

describe('the edit page', () => {
	it('shows the edit form and the link back to the flights', () => {
		const body = html();
		expect(body).toContain('<h1>Edit flight</h1>');
		// The form writes through the API, so it has no action to post to.
		expect(body).not.toMatch(/<form\b[^>]*\s(?:action|method)=/);
		expect(body).not.toContain('?/update');
		expect(body).toContain('Save changes');
		expect(body).toContain('href="/flights"');
		expect(body).toContain('Back to flights');
	});

	it('offers no delete: no form, no action, no checkbox, no button, no link', () => {
		const body = html();
		expect(body).not.toMatch(/delete/i);
		expect(body).not.toContain('?/delete');
		expect(body).not.toContain('name="confirm"');
		expect(body).not.toMatch(/<h2/);
		expect(body.match(/<form\b/g)).toHaveLength(1);
	});

	it('shows the saved values in the form', () => {
		const body = html();
		expect(body).toContain('value="ZZA"');
		expect(body).toContain('value="123.45"');
		expect(body).toContain('value="4321"');
	});
});
