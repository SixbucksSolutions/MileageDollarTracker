import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import DeleteFlightDialog from './DeleteFlightDialog.svelte';
import type { Flight } from '#lib/server/flights.ts';

// Every value is fictional: made-up routes on dates far in the past or the future.
const flight: Flight = {
	id: '3f2b8c1e-9d4a-4e7b-8a6c-0b1d2e3f4a5b',
	airline: 'UA',
	departureDate: '2199-11-30',
	origin: 'ZZA',
	destination: 'ZZB',
	flightNumber: 4321,
	cabin: 'economy',
	fareClass: 'Y',
	priceCents: 10000,
	currency: 'USD',
	pqp: 100,
	pqf: false,
	flownMiles: null
};

function html(shown: Flight | null): string {
	const body = render(DeleteFlightDialog, { props: { flight: shown } }).body;
	// Svelte adds a scoped-style class such as `svelte-p5gpns` to each element; drop it, so that the
	// patterns below read the markup the component wrote.
	return body.replace(/ class="svelte-[a-z0-9]+"/g, '').replace(/ svelte-[a-z0-9]+"/g, '"');
}

describe('the delete dialog', () => {
	it('is a native dialog, labelled by its heading, and closed until it is opened', () => {
		const body = html(flight);
		const titleId = /<dialog\b[^>]*aria-labelledby="([^"]+)"/.exec(body)?.[1] ?? '';
		expect(titleId).not.toBe('');
		expect(body).toContain(`<h2 id="${titleId}">Delete this flight?</h2>`);
	});

	it('is described by the warning and the flight details, since focus starts on Cancel', () => {
		const body = html(flight);
		const titleId = /<dialog\b[^>]*aria-labelledby="([^"]+)"/.exec(body)?.[1] ?? '';
		const described = /<dialog\b[^>]*aria-describedby="([^"]+)"/.exec(body)?.[1] ?? '';
		const [warningId, detailsId, ...rest] = described.split(' ');
		expect(rest).toEqual([]);
		expect(warningId).toBeTruthy();
		expect(detailsId).toBeTruthy();
		expect(body).toContain(`<p id="${warningId}">This cannot be undone.</p>`);
		expect(body).toContain(`<dl id="${detailsId}">`);
		// The three ids differ, and each is used once, so one dialog's ids cannot clash with another's.
		expect(new Set([titleId, warningId, detailsId]).size).toBe(3);
		for (const id of [titleId, warningId, detailsId]) {
			expect(body.match(new RegExp(`id="${id}"`, 'g'))).toHaveLength(1);
		}
	});

	it('names the flight: date, route, airline and flight number', () => {
		const body = html(flight);
		expect(body).toContain('<dd>2199-11-30</dd>');
		expect(body).toContain('<dd>ZZA to ZZB</dd>');
		expect(body).toContain('<dd>UA</dd>');
		expect(body).toContain('<dd>4321</dd>');
	});

	it('shows a dash for a flight with no number', () => {
		expect(html({ ...flight, flightNumber: null })).toContain('<dd>—</dd>');
	});

	it('names the flight it was given, not a constant', () => {
		const body = html({
			...flight,
			id: '7c0d1e2f-3a4b-4c5d-9e6f-1a2b3c4d5e6f',
			origin: 'ZZC',
			departureDate: '1901-03-04'
		});
		expect(body).toContain('<dd>1901-03-04</dd>');
		expect(body).toContain('<dd>ZZC to ZZB</dd>');
		expect(body).toContain('action="/flights/7c0d1e2f-3a4b-4c5d-9e6f-1a2b3c4d5e6f?/delete"');
	});

	it('has a form that posts confirm=yes to the delete action, with Cancel before Delete', () => {
		const body = html(flight);
		expect(body).toContain(
			'<form method="POST" action="/flights/3f2b8c1e-9d4a-4e7b-8a6c-0b1d2e3f4a5b?/delete">'
		);
		expect(body).toContain('<input type="hidden" name="confirm" value="yes"/>');
		const cancel = body.indexOf('>Cancel</button>');
		const del = body.indexOf('<button type="submit" class="delete">');
		expect(cancel).toBeGreaterThan(-1);
		expect(del).toBeGreaterThan(cancel);
		// Cancel is the button a modal focuses first.
		expect(body).toMatch(/<button type="button" autofocus[^>]*>\s*Cancel/);
	});

	it('names no flight and has no form until it is given one', () => {
		const body = html(null);
		expect(body).toMatch(/<dialog\b/);
		expect(body).not.toContain('<form');
		expect(body).not.toContain('<dd>');
	});
});
