import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import BurndownRate from './BurndownRate.svelte';
import type { BurndownRate as Rate } from '../pace-display.ts';
import { GLOBAL_CSS, variables, withoutComments } from '../styles/palette-support.ts';

const source = readFileSync(new URL('./BurndownRate.svelte', import.meta.url), 'utf8');
const css = withoutComments(/<style>([\s\S]*?)<\/style>/.exec(source)?.[1] ?? '');

/** The declarations of the first rule whose selector is exactly `selector`, by property. */
function rule(selector: string): Record<string, string> {
	const found = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find((m) => m[1].trim() === selector);
	expect(found, `No rule ${selector}`).toBeDefined();
	return Object.fromEntries(
		[...(found?.[2] ?? '').matchAll(/([a-z-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()])
	);
}

function html(fields: Partial<Rate> = {}): string {
	const rate: Rate = {
		tier: 'silver',
		label: 'Silver burndown rate',
		value: '1.10',
		verdict: 'behind',
		large: true,
		...fields
	};
	return render(BurndownRate, { props: { rate } })
		.body.replace(/<!--[\s\S]*?-->/g, '')
		.replace(/ svelte-[a-z0-9]+"/g, '"');
}

const text = (body: string) => body.replace(/<[^>]*>/g, '');

describe('a burndown rate', () => {
	it('is one paragraph that says what the number is, the number and its verdict, once', () => {
		const body = html();
		expect(body.match(/<p\b/g)).toHaveLength(1);
		expect(text(body)).toBe('Silver burndown rate 1.10 Behind pace: book more travel.');
		// A label beside the text would have a screen reader say it twice.
		expect(body).not.toMatch(/aria-|role=|title=/);
	});

	it('says the verdict in words on a badge of its own', () => {
		expect(html()).toContain('<span class="verdict behind">Behind pace: book more travel.</span>');
		expect(html({ verdict: 'onPace' })).toContain('<span class="verdict on-pace">On pace.</span>');
	});

	it('marks the number large only when the rate says so, whichever its tier', () => {
		expect(html()).toContain('<span class="number large">1.10</span>');
		expect(html({ large: false })).toContain('<span class="number">1.10</span>');
		expect(html({ tier: 'gold', large: true })).toContain('<span class="number large">');
	});

	it('draws the large number larger, from the type scale', () => {
		const sizes = variables(readFileSync(GLOBAL_CSS, 'utf8'), ':root') ?? {};
		const rem = (selector: string) => {
			const name = /^var\((--mdt-text-[a-z0-9]+)\)$/.exec(rule(selector)['font-size'])?.[1] ?? '';
			return parseFloat(sizes[name]);
		};
		expect(rem('.number')).toBeGreaterThan(0);
		expect(rem('.number.large')).toBeGreaterThan(rem('.number'));
	});

	it('keeps the number in the text colour and out of tabular figures', () => {
		for (const selector of ['.burndown', '.number', '.number.large']) {
			expect(rule(selector).color, selector).toBeUndefined();
		}
		expect(css).not.toContain('tabular');
	});

	it('gives nothing a fixed width and stops no line from wrapping', () => {
		expect(css).not.toMatch(/\bwidth:\s*\d/);
		expect(css).not.toMatch(/white-space:\s*nowrap/);
	});
});
