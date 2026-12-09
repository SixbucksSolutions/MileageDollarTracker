import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import FlightForm from './FlightForm.svelte';
import { AIRLINE } from '#lib/deployment.ts';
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
});
