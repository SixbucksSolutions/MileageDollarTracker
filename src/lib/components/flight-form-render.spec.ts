import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import FlightForm from './FlightForm.svelte';
import { AIRLINE, CURRENCY } from '#lib/deployment.ts';
import { emptyFlightFormValues } from '#lib/flight-form.ts';

function html(): string {
	const props = { values: emptyFlightFormValues(), submitLabel: 'Add flight' };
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

	it('labels Price paid, then Currency, then PQP earned', () => {
		const names = labels(html());
		const at = names.indexOf('Price paid');
		expect(names.slice(at, at + 3)).toEqual(['Price paid', 'Currency', 'PQP earned']);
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
			['pqp', '[0-9]*', 'numeric'],
			['flownMiles', '[1-9][0-9]*', 'numeric']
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
			expect(matches('flownMiles', '1500')).toBe(true);
			// The server also takes `$` and thousands commas, but card 31 (E0.02-T07-S10) allows `0-9`
			// and `.` only, so these patterns are deliberately stricter than the server for them.
			expect(matches('priceCents', '$1,234.50')).toBe(false);
			expect(matches('pqp', '1,250')).toBe(false);
		});

		it('matches the range the server takes for the flight number and the flown miles', () => {
			const matches = (name: string, text: string) =>
				new RegExp(`^(?:${attribute(input(name), 'pattern')})$`, 'v').test(text);
			for (const bad of ['0', '0123', '10000', '12a'])
				expect(matches('flightNumber', bad)).toBe(false);
			for (const good of ['1', '9999']) expect(matches('flightNumber', good)).toBe(true);
			for (const bad of ['0', '012']) expect(matches('flownMiles', bad)).toBe(false);
			for (const good of ['1', '123456']) expect(matches('flownMiles', good)).toBe(true);
		});
	});
});
