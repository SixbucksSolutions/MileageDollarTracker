import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import DeleteFlightDialog from './DeleteFlightDialog.svelte';
import ConfirmPage from '../../routes/flights/[id]/delete/+page.svelte';
import EditPage from '../../routes/flights/[id]/+page.svelte';
import type { Flight } from '#lib/server/flights.ts';

// Every value is fictional: made-up routes on dates far in the past or the future.
const flight: Flight = {
	id: 7,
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

// The WCAG 2.x relative luminance and contrast ratio, written out so that the test does not depend
// on a library. https://www.w3.org/TR/WCAG22/#dfn-relative-luminance
function channel(value: number): number {
	const c = value / 255;
	return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
	const n = parseInt(hex.slice(1), 16);
	return 0.2126 * channel(n >> 16) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

function contrast(a: string, b: string): number {
	const [x, y] = [luminance(a), luminance(b)];
	return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

const css = readFileSync(new URL('./DeleteButton.svelte', import.meta.url), 'utf8').split(
	'<style>'
)[1];

/** The declarations of the rule whose selector is exactly `selector`, by property. */
function rule(selector: string): Record<string, string> {
	const escaped = selector.replace(/[.:()-]/g, '\\$&');
	const body = new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? '';
	return Object.fromEntries(
		[...body.matchAll(/([a-z-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()])
	);
}

const WHITE = '#ffffff';

describe('the contrast formula', () => {
	it('gives 21:1 for black on white and 1:1 for a colour on itself', () => {
		expect(contrast('#000000', WHITE)).toBeCloseTo(21, 5);
		expect(contrast('#8b0000', '#8b0000')).toBe(1);
	});
});

describe('the Delete button colours', () => {
	it('has no rule besides rest, hover and focus, so no other state escapes the 7:1 check', () => {
		const selectors = [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{/g)].map((m) =>
			m[1].trim()
		);
		expect(selectors).toEqual(['.delete', '.delete:hover', '.delete:focus-visible']);
	});

	const base = rule('.delete');
	const hover = rule('.delete:hover');
	const focus = rule('.delete:focus-visible');

	it('is dark red with bold white text', () => {
		expect(base.background).toBe('#8b0000');
		expect(base.color).toBe('#ffffff');
		expect(base['font-weight']).toBe('bold');
	});

	it('has a contrast of at least 7:1 (WCAG AAA) at rest', () => {
		expect(contrast(base.color, base.background)).toBeGreaterThanOrEqual(7);
	});

	it('keeps at least 7:1 on hover, with the text colour unchanged', () => {
		expect(hover.color).toBeUndefined();
		expect(hover.background).toBe('#6b0000');
		expect(contrast(base.color, hover.background)).toBeGreaterThanOrEqual(7);
	});

	it('keeps at least 7:1 when focused, and draws a ring that shows on the page and the button', () => {
		// Focus changes neither colour, so the resting pair applies.
		expect(focus.background).toBeUndefined();
		expect(focus.color).toBeUndefined();
		expect(contrast(base.color, base.background)).toBeGreaterThanOrEqual(7);
		const ring = /^(\d+)px solid (#[0-9a-f]{6})$/.exec(focus.outline ?? '');
		expect(ring).not.toBeNull();
		expect(Number(ring?.[1])).toBeGreaterThanOrEqual(3);
		expect(focus['outline-offset']).toMatch(/^[1-9]/);
		// WCAG 1.4.11 asks for 3:1 against what the ring touches: the page, and the button.
		expect(contrast(ring![2], WHITE)).toBeGreaterThanOrEqual(3);
		expect(contrast(ring![2], base.background)).toBeGreaterThanOrEqual(3);
		expect(contrast(ring![2], hover.background)).toBeGreaterThanOrEqual(3);
	});
});

describe('every Delete button', () => {
	const button = /<button type="submit" class="delete">(?:<!---->)?([^<]*)(?:<!---->)?<\/button>/;

	function clean(body: string): string {
		return body.replace(/ class="svelte-[a-z0-9]+"/g, '').replace(/ svelte-[a-z0-9]+"/g, '"');
	}

	it('is the shared red button in the list’s dialog', () => {
		const body = clean(render(DeleteFlightDialog, { props: { flight } }).body);
		expect(button.exec(body)?.[1]).toBe('Delete');
	});

	it('is the shared red button on the confirmation page', () => {
		const props = { data: { flight }, params: { id: '7' }, form: null };
		const body = clean(render(ConfirmPage, { props }).body);
		expect(button.exec(body)?.[1]).toBe('Delete');
	});

	it('is the shared red button on the edit page', () => {
		const values = {
			departureDate: '2199-11-30',
			origin: 'ZZA',
			destination: 'ZZB',
			flightNumber: '4321',
			cabin: 'economy',
			fareClass: 'Y',
			priceCents: '100.00',
			pqp: '100',
			pqf: '',
			flownMiles: ''
		};
		const props = { data: { values }, params: { id: '7' }, form: null };
		const body = clean(render(EditPage, { props }).body);
		expect(button.exec(body)?.[1]).toBe('Delete flight');
	});

	it('is styled only by the shared component', () => {
		for (const file of ['DeleteFlightConfirm.svelte', 'DeleteFlightDialog.svelte']) {
			const source = readFileSync(new URL(`./${file}`, import.meta.url), 'utf8');
			expect(source).not.toMatch(/#8b0000/);
		}
	});
});
