import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import DeleteFlightDialog from './DeleteFlightDialog.svelte';
import type { Flight } from '#lib/server/flights.ts';
import { contrast, readPalette, resolve, withoutComments } from '#lib/styles/palette-support.ts';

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
	flownMiles: null,
	ticketId: null,
	price: null
};

const css = readFileSync(new URL('./DeleteButton.svelte', import.meta.url), 'utf8').split(
	'<style>'
)[1];

/** The declarations of the rule whose selector is exactly `selector`, by property. */
function rule(selector: string): Record<string, string> {
	const escaped = selector.replace(/[.:()-]/g, '\\$&');
	const body =
		new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(withoutComments(css))?.[1] ?? '';
	return Object.fromEntries(
		[...body.matchAll(/([a-z-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()])
	);
}

describe('the contrast formula', () => {
	it('gives 21:1 for black on white and 1:1 for a colour on itself', () => {
		expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
		expect(contrast('#8b0000', '#8b0000')).toBe(1);
	});
});

// The ratios in both schemes, with the focus ring and the error colour, are checked by
// list-colours.spec.ts. This spec pins which variables the button uses and what states it has.
describe('the Delete button colours', () => {
	it('has no rule besides rest, hover and disabled, so no other state escapes the 7:1 check', () => {
		const selectors = [...withoutComments(css).matchAll(/([^{}]+)\{/g)].map((m) => m[1].trim());
		expect(selectors).toEqual(['.delete', '.delete:hover:not(:disabled)', '.delete:disabled']);
	});

	const base = rule('.delete');
	const hover = rule('.delete:hover:not(:disabled)');

	it('is the destructive pair of the palette with bold text and an error-coloured border', () => {
		expect(base.background).toBe('var(--mdt-danger)');
		expect(base.color).toBe('var(--mdt-on-danger)');
		expect(base['border-color']).toBe('var(--mdt-error)');
		expect(base['font-weight']).toBe('700');
	});

	it('is red with white text at 7:1 or better in both schemes, at rest and under the pointer', () => {
		// The hover rule sets only the fill, a red that is not the rest fill, so the text stays white.
		expect(hover.color).toBeUndefined();
		expect(hover.background).toBe('var(--mdt-danger-hover)');
		for (const [scheme, palette] of Object.entries(readPalette())) {
			const text = resolve(base.color, palette)!;
			const fill = resolve(base.background, palette)!;
			const over = resolve(hover.background, palette)!;
			expect(contrast(text, fill), `${scheme} rest`).toBeGreaterThanOrEqual(7);
			expect(contrast(text, over), `${scheme} hover`).toBeGreaterThanOrEqual(7);
			expect(over, `${scheme}: the hover fill differs from the rest fill`).not.toBe(fill);
		}
	});

	it('leaves its focus ring to global.css, which every focusable element shares', () => {
		expect(withoutComments(css)).not.toContain('outline');
	});
});

describe('every Delete button', () => {
	const button = /<button type="button" class="delete">(?:<!---->)?([^<]*)(?:<!---->)?<\/button>/;

	function clean(body: string): string {
		return body.replace(/ class="svelte-[a-z0-9]+"/g, '').replace(/ svelte-[a-z0-9]+"/g, '"');
	}

	it('is the shared red button in the list’s dialog', () => {
		const body = clean(render(DeleteFlightDialog, { props: { flight } }).body);
		expect(button.exec(body)?.[1]).toBe('Delete');
	});

	it('is styled only by the shared component', () => {
		for (const file of ['DeleteFlightConfirm.svelte', 'DeleteFlightDialog.svelte']) {
			const source = readFileSync(new URL(`./${file}`, import.meta.url), 'utf8');
			expect(source).not.toMatch(/#8b0000/);
		}
	});
});
