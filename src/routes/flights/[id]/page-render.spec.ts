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
	pqf: ''
};

function html(overrides: Partial<typeof values> = {}, currency = 'USD'): string {
	const props = {
		data: {
			values: { ...values, ...overrides },
			currency,
			ticket: null,
			ratios: { flownMiles: 910, pqpPerDollarHundredths: 100, centsPerMile: 14 },
			schema: { ok: true as const, version: 5 },
			backup: { status: 'none' as const }
		},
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
		expect(body).not.toMatch(/<form\b[^>]*\saction=/);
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
		// The one heading is the ratios block's (card #185).
		expect([...body.matchAll(/<h2\b[^>]*>([^<]*)/g)].map((match) => match[1])).toEqual(['Ratios']);
		expect(body.match(/<form\b/g)).toHaveLength(1);
	});

	it('shows the saved values in the form', () => {
		const body = html();
		expect(body).toContain('value="ZZA"');
		expect(body).toContain('value="123.45"');
		expect(body).toContain('value="4321"');
	});

	it.each([
		['premium_economy', 'Economy Plus'],
		['premium_plus', 'Premium Plus'],
		['business', 'Polaris']
	])('shows a flight saved as %s in the cabin %s (cards #167 and #168)', (cabin, name) => {
		const body = html({ cabin });
		const chosen = [...body.matchAll(/<option\b([^>]*)>([^<]*)<\/option>/g)].filter((match) =>
			/\sselected/.test(match[1])
		);
		expect(chosen.map((match) => match[2])).toEqual([name]);
		expect(chosen[0][1]).toContain(`value="${cabin}"`);
	});

	it('shows an unknown cabin, fare class and price as blank fields', () => {
		const body = html({ cabin: '', fareClass: '', priceCents: '' });
		/** The opening tag of the element whose name is `name`. */
		const field = (name: string) =>
			new RegExp(`<(?:input|select)\\b[^>]*name="${name}"[^>]*>`).exec(body)?.[0] ?? '';
		expect(field('fareClass')).toMatch(/value=""/);
		expect(field('priceCents')).toMatch(/value=""/);
		expect(body).not.toContain('value="Y"');
		expect(body).not.toContain('value="123.45"');
		// The cabin's empty choice, "Not known", is the selected one.
		expect(body).toMatch(/<option value=""[^>]*selected[^>]*>Not known<\/option>/);
		expect(body).not.toMatch(/<option value="economy"[^>]*selected/);
		// Every other field keeps its saved value.
		expect(body).toContain('value="ZZA"');
		expect(body).toContain('value="4321"');
	});

	/** The disabled Currency input's opening tag. */
	const currencyInput = (body: string) =>
		/<input\b[^>]*id="[^"]*-currency"[^>]*>/.exec(body)?.[0] ?? '';

	it('shows the flight’s own stored currency, for a fictional row saved in another one', () => {
		const input = currencyInput(html({}, 'EUR'));
		expect(input).toContain('value="EUR"');
		expect(input).toContain('disabled');
		expect(input).not.toMatch(/\sname=/);
	});

	it('shows USD for a flight stored in USD', () => {
		expect(currencyInput(html())).toContain('value="USD"');
	});
});
