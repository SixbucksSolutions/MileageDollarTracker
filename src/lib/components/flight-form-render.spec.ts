import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import FlightForm from './FlightForm.svelte';
import { AIRLINE, CURRENCY } from '#lib/deployment.ts';
import { searchAirports } from '#lib/airports.ts';
import {
	emptyFlightFormValues,
	parseFlightForm,
	type FlightFormErrors,
	type FlightFormValues
} from '#lib/flight-form.ts';
import type { EditFlightRatios, FlightTicket } from '#lib/flight-reads.ts';

const save = () => Promise.resolve({ status: 'ok' as const });

function html(
	extra: {
		errors?: FlightFormErrors;
		message?: string;
		submitLabel?: string;
		currency?: string;
		values?: FlightFormValues;
		ticket?: FlightTicket | null;
		ratios?: EditFlightRatios | null;
	} = {}
): string {
	const props = { values: emptyFlightFormValues(), submitLabel: 'Add flight', save, ...extra };
	const body = render(FlightForm, { props }).body;
	// Svelte adds a scoped-style class such as `svelte-p5gpns` to each element; drop it, so that the
	// patterns below read the markup the component wrote.
	return body.replace(/ class="svelte-[a-z0-9]+"/g, '').replace(/ svelte-[a-z0-9]+"/g, '"');
}

/** The text of every label, in page order. */
function labels(body: string): string[] {
	return [...body.matchAll(/<label\b[^>]*>([^<]*)<\/label>/g)].map((match) => match[1]);
}

/** The airline input's tag: the input whose id ends in `-airline`. */
function airlineInput(body: string): string {
	return /<input\b[^>]*id="[^"]*-airline"[^>]*>/.exec(body)?.[0] ?? '';
}

describe('the flight form', () => {
	it('shows the deployment airline in a disabled input that has no name', () => {
		const input = airlineInput(html());
		expect(input).not.toBe('');
		expect(input).toContain('disabled');
		expect(input).toContain(`value="${AIRLINE}"`);
		expect(input).not.toMatch(/\sname=/);
	});

	it('has no carrier or airline field that could be submitted', () => {
		const body = html();
		expect(body).not.toContain('name="operatingCarrier"');
		expect(body).not.toContain('name="marketingCarrier"');
		expect(body).not.toContain('name="airline"');
	});

	it('labels Airline, then Flight number, directly after Destination airport', () => {
		const names = labels(html());
		const at = names.indexOf('Destination airport');
		expect(at).toBeGreaterThanOrEqual(0);
		expect(names.slice(at, at + 3)).toEqual(['Destination airport', 'Airline', 'Flight number']);
	});

	it('ticks the PQF box on an empty add form and leaves it unticked for a flight without PQF', () => {
		const pqf = (body: string) => /<input\b[^>]*name="pqf"[^>]*>/.exec(body)?.[0] ?? '';
		expect(pqf(html())).toContain('checked');
		const unticked = render(FlightForm, {
			props: { values: { ...emptyFlightFormValues(), pqf: '' }, submitLabel: 'Save', save }
		}).body;
		expect(pqf(unticked)).not.toContain('checked');
	});

	it('limits the flight number to four digits', () => {
		const input = /<input\b[^>]*name="flightNumber"[^>]*>/.exec(html())?.[0] ?? '';
		expect(input).toContain('maxlength="4"');
		expect(input).toContain('inputmode="numeric"');
	});

	it('shows the deployment currency in a disabled input that has no name', () => {
		const body = html();
		const input = /<input\b[^>]*id="[^"]*-currency"[^>]*>/.exec(body)?.[0] ?? '';
		expect(CURRENCY).toBe('USD');
		expect(input).not.toBe('');
		expect(input).toContain('disabled');
		expect(input).toContain('value="USD"');
		expect(input).not.toMatch(/\sname=/);
		expect(input).toContain('aria-describedby=');
		expect(body).toContain('Fixed for this deployment.');
	});

	it('has no field that could submit a currency', () => {
		expect(html()).not.toMatch(/name="currency"/i);
	});

	it('lets the cabin, fare class and price be left blank, with "Not known" as the blank cabin', () => {
		const body = html();
		const tag = (name: string) =>
			new RegExp(`<(?:input|select)\\b[^>]*name="${name}"[^>]*>`).exec(body)?.[0] ?? '';
		for (const name of ['cabin', 'fareClass', 'priceCents']) {
			expect(tag(name), name).not.toBe('');
			expect(tag(name), name).not.toMatch(/\srequired/);
		}
		// The fields that stay required keep the attribute.
		for (const name of ['departureDate', 'origin', 'destination', 'flightNumber', 'pqp']) {
			expect(tag(name), name).toMatch(/\srequired/);
		}
		expect(body).toMatch(/<option value=""[^>]*selected[^>]*>Not known<\/option>/);
		expect(body).not.toContain('Choose a cabin');
	});

	it('offers each cabin by its name, in order, and sends its stored value (cards #167 and #168)', () => {
		const select = /<select\b[^>]*name="cabin"[^>]*>([\s\S]*?)<\/select>/.exec(html())?.[1] ?? '';
		const options = [...select.matchAll(/<option value="([^"]*)"[^>]*>([^<]*)<\/option>/g)];
		expect(options.map((match) => [match[1], match[2]])).toEqual([
			['', 'Not known'],
			['economy', 'Economy'],
			['premium_economy', 'Economy Plus'],
			['premium_plus', 'Premium Plus'],
			['business', 'Polaris'],
			['first', 'First']
		]);
	});

	it('labels Price paid, then Currency, then PQP earned', () => {
		const names = labels(html());
		const at = names.indexOf('Price paid');
		expect(names.slice(at, at + 3)).toEqual(['Price paid', 'Currency', 'PQP earned']);
	});

	it('has no flown miles field, which the server works out from the airports (card #185)', () => {
		const body = html({
			ratios: { flownMiles: 1445, pqpPerDollarHundredths: 101, centsPerMile: 28 }
		});
		expect(body).not.toContain('name="flownMiles"');
		expect(labels(body)).not.toContain('Miles flown');
		expect(labels(body)).not.toContain('Flown miles');
	});

	it('shows the airport codes and the fare class in capitals as they are typed', () => {
		const body = html();
		const input = (name: string) =>
			new RegExp('<input\\b[^>]*name="' + name + '"[^>]*>').exec(body)?.[0] ?? '';
		for (const name of ['origin', 'destination', 'fareClass']) {
			expect(input(name)).toContain('class="code"');
		}
		// The class is drawn in capitals by this component's own style, which Svelte scopes to it.
		const source = readFileSync(new URL('./FlightForm.svelte', import.meta.url), 'utf8');
		expect(source).toMatch(/\.code\s*\{[^}]*text-transform:\s*uppercase;/);
	});

	it('gives the class to exactly Origin, Destination and Fare class', () => {
		const classed = [...html().matchAll(/<input\b[^>]*>/g)]
			.map((m) => m[0])
			.filter((tag) => tag.includes('class="code"'))
			.map((tag) => /name="([^"]+)"/.exec(tag)?.[1]);
		expect(classed).toEqual(['origin', 'destination', 'fareClass']);
	});

	describe('each field accepts only its own characters', () => {
		function input(name: string): string {
			return new RegExp('<input\\b[^>]*name="' + name + '"[^>]*>').exec(html())?.[0] ?? '';
		}

		function attribute(tag: string, name: string): string | undefined {
			return new RegExp('\\s' + name + '="([^"]*)"').exec(tag)?.[1];
		}

		const fields: [string, string, string | undefined][] = [
			['flightNumber', '[1-9][0-9]{0,3}', 'numeric'],
			['origin', '[A-Za-z]{3}', undefined],
			['destination', '[A-Za-z]{3}', undefined],
			['fareClass', '[A-Za-z]{1}', undefined],
			['priceCents', '[0-9]*(?:\\.[0-9]{1,2})?', 'decimal'],
			['pqp', '[0-9]*', 'numeric']
		];

		it.each(fields)(
			'gives %s a pattern, a title and the right inputmode',
			(name, pattern, mode) => {
				const tag = input(name);
				expect(tag).not.toBe('');
				expect(attribute(tag, 'type')).toBe('text');
				expect(attribute(tag, 'pattern')).toBe(pattern);
				expect(attribute(tag, 'title')).toMatch(/^[A-Z].*\.$/);
				expect(attribute(tag, 'inputmode')).toBe(mode);
			}
		);

		it.each(fields)('writes the pattern of %s so that it compiles under the v flag', (name) => {
			const pattern = attribute(input(name), 'pattern') ?? '';
			// A browser compiles a pattern as `^(?:pattern)$` with the `v` flag, and silently ignores one
			// that does not compile.
			expect(() => new RegExp(`^(?:${pattern})$`, 'v')).not.toThrow();
		});

		it('never makes a field type="number"', () => {
			expect(html()).not.toContain('type="number"');
		});

		it('accepts what the server accepts for a typical value', () => {
			const matches = (name: string, text: string) =>
				new RegExp(`^(?:${attribute(input(name), 'pattern')})$`, 'v').test(text);
			expect(matches('flightNumber', '1234')).toBe(true);
			expect(matches('origin', 'aaa')).toBe(true);
			expect(matches('fareClass', 'y')).toBe(true);
			expect(matches('priceCents', '123.45')).toBe(true);
			expect(matches('priceCents', '.5')).toBe(true);
			expect(matches('pqp', '0')).toBe(true);
			// The server also takes `$` and thousands commas, but card 31 (E0.02-T07-S10) allows `0-9`
			// and `.` only, so these patterns are deliberately stricter than the server for them.
			expect(matches('priceCents', '$1,234.50')).toBe(false);
			expect(matches('pqp', '1,250')).toBe(false);
		});

		it('matches the range the server takes for the flight number', () => {
			const matches = (name: string, text: string) =>
				new RegExp(`^(?:${attribute(input(name), 'pattern')})$`, 'v').test(text);
			for (const bad of ['0', '0123', '10000', '12a'])
				expect(matches('flightNumber', bad)).toBe(false);
			for (const good of ['1', '9999']) expect(matches('flightNumber', good)).toBe(true);
		});
	});
});

describe('the flight form writes through the API', () => {
	function formTag(body: string): string {
		return /<form\b[^>]*>/.exec(body)?.[0] ?? '';
	}

	it('has method post and no action, so a native submit gets a 405 and never a GET with the flight in the address', () => {
		const tag = formTag(html());
		expect(tag).not.toBe('');
		expect(tag).toMatch(/\smethod="post"/);
		expect(tag).not.toMatch(/\saction=/);
		expect(html()).not.toContain('?/');
	});

	it('has one form, no hidden confirm field and no file input', () => {
		const body = html();
		expect(body.match(/<form\b/g)).toHaveLength(1);
		expect(body).not.toContain('type="hidden"');
		expect(body).not.toContain('type="file"');
	});

	it('no longer says it posts without JavaScript', () => {
		const source = readFileSync(new URL('./FlightForm.svelte', import.meta.url), 'utf8');
		expect(source).not.toContain('posts without JavaScript');
		expect(source).not.toContain('plain HTML form');
		expect(source).toContain('JavaScript is required');
	});

	it('disables the submit button until the page’s JavaScript has run', () => {
		expect(html()).toMatch(/<button type="submit" disabled[^>]*>(?:<!---->)?Add flight/);
	});

	it('shows no alert until something is wrong', () => {
		expect(html()).not.toContain('role="alert"');
	});

	it('shows a message that belongs to no field in an alert after the submit button', () => {
		const body = html({ message: 'The server had a problem. Try again in a moment.' });
		const button = body.indexOf('<button type="submit"');
		const alert = body.indexOf('<p class="error" role="alert">The server had a problem.');
		expect(button).toBeGreaterThan(-1);
		expect(alert).toBeGreaterThan(button);
	});

	it('shows each field’s error beside its field, and marks the field invalid', () => {
		const body = html({ errors: { origin: 'Enter a three-letter airport code, such as ORD.' } });
		const input = /<input\b[^>]*name="origin"[^>]*>/.exec(body)?.[0] ?? '';
		expect(input).toContain('aria-invalid="true"');
		const describedBy = /aria-describedby="([^"]+)"/.exec(input)?.[1] ?? '';
		const errorId = describedBy.split(' ').find((id) => id.endsWith('-origin-error'));
		expect(errorId).toBeTruthy();
		expect(body).toContain(
			`<small id="${errorId}" class="error">Enter a three-letter airport code, such as ORD.</small>`
		);
		expect(body).toContain('Fix the fields marked below, then submit again.');
		// A field with no error is not marked.
		expect(/<input\b[^>]*name="destination"[^>]*>/.exec(body)?.[0]).not.toContain('aria-invalid');
	});
});

describe('the flight form’s airport fields', () => {
	const tag = (body: string, name: string) =>
		new RegExp('<input\\b[^>]*name="' + name + '"[^>]*>').exec(body)?.[0] ?? '';

	it.each([
		['origin', 'Origin airport'],
		['destination', 'Destination airport']
	])('renders %s as an airport input, a combobox named by its label', (name, label) => {
		const body = html();
		const input = tag(body, name);
		expect(input).toMatch(/\srole="combobox"/);
		expect(input).toMatch(/\saria-autocomplete="list"/);
		expect(input).toMatch(/\srequired/);
		const id = /\sid="([^"]+)"/.exec(input)?.[1] ?? '';
		expect(id).toMatch(new RegExp(`-${name}$`));
		expect(body).toContain(`<label for="${id}">${label}</label>`);
		// The listbox the combobox controls is in the page.
		expect(input).toContain(`aria-controls="${id}-listbox"`);
		expect(body).toContain(`id="${id}-listbox"`);
	});

	it('shows what was typed in each field when a save has failed', () => {
		const props = {
			values: { ...emptyFlightFormValues(), origin: 'sf', destination: 'LAX' },
			submitLabel: 'Add flight',
			save,
			errors: { origin: 'Enter a three-letter airport code, such as ORD.' }
		};
		const body = render(FlightForm, { props }).body;
		expect(tag(body, 'origin')).toContain('value="sf"');
		expect(tag(body, 'destination')).toContain('value="LAX"');
	});

	it('wires an error to its field with the id the form’s notes use', () => {
		const body = html({ errors: { destination: 'That is not an airport the table has.' } });
		const input = tag(body, 'destination');
		expect(input).toContain('aria-invalid="true"');
		const errorId = /aria-describedby="([^"]+)"/.exec(input)?.[1]?.split(' ').pop() ?? '';
		expect(errorId).toMatch(/-destination-error$/);
		expect(body).toContain(
			`<small id="${errorId}" class="error">That is not an airport the table has.</small>`
		);
		expect(tag(body, 'origin')).not.toContain('aria-invalid');
	});

	it('an SF search offers SFO, and the form accepts its code', () => {
		// A suggestion fills its input with the code, and the form's data holds it under the input's name.
		const airport = searchAirports('SF').find((match) => match.code === 'SFO');
		expect(airport).toBeDefined();
		const data = new FormData();
		data.set('departureDate', '2099-01-01');
		data.set('flightNumber', '9999');
		data.set('origin', airport?.code ?? '');
		data.set('destination', 'ORD');
		data.set('pqp', '0');
		const result = parseFlightForm(data);
		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.origin).toBe('SFO');
			expect(result.value.destination).toBe('ORD');
		}
	});
});

describe('the Cancel link beside the submit button', () => {
	/** The tag of the link whose text is Cancel, and the position of the tag in the markup. */
	function cancel(body: string): { tag: string; at: number } {
		const match = /<a\b[^>]*>\s*Cancel\s*<\/a>/.exec(body);
		return { tag: match?.[0] ?? '', at: match?.index ?? -1 };
	}

	it('is a link to /flights, drawn as the secondary button', () => {
		const { tag } = cancel(html());
		expect(tag).toMatch(/\shref="\/flights"/);
		expect(tag).toMatch(/\sclass="button"/);
		expect(tag).not.toMatch(/primary/);
		expect(tag).not.toMatch(/type=/);
	});

	it('comes after the submit button, which stays the only primary one', () => {
		const body = html();
		const submit = body.search(/<button\b[^>]*type="submit"/);
		expect(submit).toBeGreaterThan(-1);
		expect(cancel(body).at).toBeGreaterThan(submit);
		expect(body.match(/class="[^"]*\bprimary\b/g)).toHaveLength(1);
		expect(body.match(/type="submit"/g)).toHaveLength(1);
	});

	it('is on the form as the edit page renders it, with its label and its stored currency', () => {
		const body = html({ submitLabel: 'Save changes', currency: 'EUR' });
		expect(body).toContain('Save changes');
		expect(cancel(body).tag).toMatch(/href="\/flights"/);
	});
});

// Card #185. A fictional ticket, on a date far in the future, with made-up figures.
const TICKET: FlightTicket = {
	id: '5b1f3a7c-2d4e-4f60-8a1b-9c0d1e2f3a4b',
	airfareCents: 128450,
	flights: 2,
	label: '$1,284.50, 2 flights'
};

describe('the price of a flight on a ticket', () => {
	const values: FlightFormValues = { ...emptyFlightFormValues(), priceCents: '397.82' };

	/** The price field's tag: the input whose id ends in `-priceCents`. */
	const priceInput = (body: string) =>
		/<input\b[^>]*id="[^"]*-priceCents"[^>]*>/.exec(body)?.[0] ?? '';

	it('shows the share in a disabled field with no name, so that the form sends nothing for it', () => {
		const input = priceInput(html({ values, ticket: TICKET }));
		expect(input).toContain('disabled');
		expect(input).toContain('value="397.82"');
		expect(input).not.toMatch(/\sname=/);
		expect(html({ values, ticket: TICKET })).not.toContain('name="priceCents"');
	});

	it('says Set by its ticket, with a link to the ticket and its airfare and flights', () => {
		const body = html({ values, ticket: TICKET });
		expect(body).toContain('Set by its ticket: ');
		expect(body).toMatch(
			new RegExp(`<a href="[^"]*/tickets/${TICKET.id}">\\$1,284\\.50, 2 flights</a>`)
		);
		// The input names the note, so that a screen reader reads it with the field.
		expect(priceInput(body)).toMatch(/aria-describedby="[^"]*-priceCents-ticket"/);
	});

	it('draws the note for a computer’s width only', () => {
		const note = /<small\b[^>]*-priceCents-ticket[^>]*>/.exec(
			html({ values, ticket: TICKET })
		)?.[0];
		expect(note).toContain('computer');
		const source = readFileSync(new URL('./FlightForm.svelte', import.meta.url), 'utf8');
		expect(source).toMatch(/@media \(width < 64rem\) \{\s*\.computer \{\s*display: none;/);
	});

	it('is an ordinary field for a flight on no ticket, and for an estimate, which is not filled in', () => {
		for (const body of [html(), html({ values: emptyFlightFormValues(), ticket: null })]) {
			const input = priceInput(body);
			expect(input).toContain('name="priceCents"');
			expect(input).not.toContain('disabled');
			expect(input).toMatch(/value=""|<input(?![^>]*value=)/);
			expect(body).not.toContain('Set by its ticket');
		}
	});
});

describe('the ratios of a saved flight', () => {
	const ratios: EditFlightRatios = {
		flownMiles: 1445,
		pqpPerDollarHundredths: 101,
		centsPerMile: 28
	};

	it('shows Miles flown, PQP per $ and $ per mile, for a computer’s width', () => {
		const body = html({ ratios });
		expect(body).toContain('Ratios');
		const terms = [
			...body
				.replace(/<!--[\s\S]*?-->/g, '')
				.matchAll(/<dt>([^<]*)<\/dt>\s*<dd><span class="figure">([^<]*)<\/span>/g)
		];
		expect(terms.map((match) => [match[1], match[2]])).toEqual([
			['Miles flown', '1,445'],
			['PQP per $', '1.01'],
			['$ per mile', '$0.28']
		]);
		expect(/<section\b[^>]*>/.exec(body)?.[0]).toContain('computer');
	});

	it('leaves out each ratio that has nothing behind it, with no dash or zero in its place', () => {
		const body = html({ ratios: { ...ratios, pqpPerDollarHundredths: null } });
		expect(body).toContain('Miles flown');
		expect(body).toContain('$ per mile');
		expect(body).not.toContain('PQP per $');
		expect(body).not.toContain('—');
	});

	it('leaves the block out when no ratio has anything behind it, and on the add page', () => {
		const none = { flownMiles: null, pqpPerDollarHundredths: null, centsPerMile: null };
		expect(html({ ratios: none })).not.toContain('Ratios');
		expect(html()).not.toContain('Ratios');
	});
});
