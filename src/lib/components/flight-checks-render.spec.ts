import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import FlightChecks from './FlightChecks.svelte';
import type { FlightRow } from '../pace-display.ts';
import { contrast, readPalette, resolve } from '../styles/palette-support.ts';

const source = readFileSync(new URL('./FlightChecks.svelte', import.meta.url), 'utf8');
const css = source.split('<style>')[1];
const [normalCss, forcedCss] = css.split('@media (forced-colors: active)');

/** The declarations of the rule whose selector is exactly `selector` in `from`, by property. */
function rule(from: string, selector: string): Record<string, string> {
	const escaped = selector.replace(/[.:()-]/g, '\\$&');
	const body = new RegExp(`(?:^|[{}])\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(from)?.[1] ?? '';
	return Object.fromEntries(
		[...body.matchAll(/([a-z-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()])
	);
}

const WHITE = '#ffffff';

function row(fields: Partial<FlightRow> = {}): FlightRow {
	return {
		label: 'United-operated flights',
		met: 3,
		required: 4,
		text: 'United-operated flights: 3 of 4',
		tier: null,
		...fields
	};
}

function html(fields: Partial<FlightRow> = {}): string {
	return render(FlightChecks, { props: { row: row(fields) } }).body;
}

describe('the contrast formula', () => {
	it('gives 21:1 for black on white and 1:1 for a colour on itself', () => {
		expect(contrast('#000000', WHITE)).toBeCloseTo(21, 5);
		expect(contrast('#1b5e20', '#1b5e20')).toBe(1);
	});
});

describe('the check colours', () => {
	const filled = rule(normalCss, '.box.filled').fill;
	const outline = rule(normalCss, '.box.outlined').stroke;
	const tickOnFill = rule(normalCss, '.tick.on-fill').stroke;
	const tickOnPage = rule(normalCss, '.tick.on-page').stroke;

	it('takes every colour from the palette in global.css', () => {
		expect([filled, outline, tickOnFill, tickOnPage]).toEqual([
			'var(--mdt-check-met)',
			'var(--mdt-check-unmet)',
			'var(--mdt-check-met-tick)',
			'var(--mdt-check-unmet)'
		]);
	});

	for (const [scheme, palette] of Object.entries(readPalette())) {
		const page = palette['--mdt-page'];
		const colour = (value: string): string => {
			const hex = resolve(value, palette);
			expect(hex, `${value} in the ${scheme} scheme`).toMatch(/^#[0-9a-f]{6}$/);
			return hex ?? '';
		};

		it(`keeps the check on the filled square at 7:1 or more in the ${scheme} scheme (WCAG AAA)`, () => {
			expect(contrast(colour(tickOnFill), colour(filled))).toBeGreaterThanOrEqual(7);
		});

		it(`keeps the filled square at 7:1 or more against the ${scheme} page`, () => {
			expect(contrast(colour(filled), page)).toBeGreaterThanOrEqual(7);
		});

		it(`keeps the outline and the not-met check at 7:1 or more against the ${scheme} page`, () => {
			expect(contrast(colour(outline), page)).toBeGreaterThanOrEqual(7);
			expect(contrast(colour(tickOnPage), page)).toBeGreaterThanOrEqual(7);
		});
	}

	it('keeps the dark values the architect set, and light values that pass (#112)', () => {
		const { dark, light } = readPalette();
		expect([
			dark['--mdt-check-met'],
			dark['--mdt-check-met-tick'],
			dark['--mdt-check-unmet']
		]).toEqual(['#66bb6a', '#0b1424', '#9aa5b8']);
		expect([
			light['--mdt-check-met'],
			light['--mdt-check-met-tick'],
			light['--mdt-check-unmet']
		]).toEqual(['#1b5e20', '#ffffff', '#595959']);
	});

	it('gives a not-met check no fill, so that it differs from a met one in shape', () => {
		expect(rule(normalCss, '.box.outlined').fill).toBe('none');
	});
});

describe('the checks under forced colours', () => {
	it('sets every shape from system colours, with the browser’s own adjustment off', () => {
		expect(forcedCss).toBeDefined();
		expect(rule(forcedCss, '.check')['forced-color-adjust']).toBe('none');
		expect(rule(forcedCss, '.box.filled').fill).toBe('CanvasText');
		expect(rule(forcedCss, '.box.outlined').fill).toBe('Canvas');
		expect(rule(forcedCss, '.box.outlined').stroke).toBe('CanvasText');
		expect(rule(forcedCss, '.tick.on-fill').stroke).toBe('Canvas');
		expect(rule(forcedCss, '.tick.on-page').stroke).toBe('CanvasText');
	});

	it('still tells a met check from a not-met one, by a filled square against an outline', () => {
		expect(rule(forcedCss, '.box.filled').fill).not.toBe(rule(forcedCss, '.box.outlined').fill);
	});
});

describe('the row on a narrow window', () => {
	it('wraps, and uses no fixed width in pixels, no nowrap and no sideways scroll', () => {
		expect(rule(normalCss, '.row')['flex-wrap']).toBe('wrap');
		expect(rule(normalCss, '.checks')['flex-wrap']).toBe('wrap');
		expect(normalCss).not.toMatch(/\bwidth:\s*\d+px/);
		expect(normalCss).not.toMatch(/white-space:\s*nowrap/);
		expect(normalCss).not.toMatch(/overflow-x:\s*(auto|scroll)/);
	});

	it('sizes a check to the height of the text', () => {
		expect(rule(normalCss, '.check')).toMatchObject({ width: '1.2em', height: '1.2em' });
	});
});

describe('the row’s markup', () => {
	it('is one image with the accessible text, and hides each check from a screen reader', () => {
		const body = html();
		expect(body).toMatch(
			/<div class="row[^"]*" role="img" aria-label="United-operated flights: 3 of 4">/
		);
		const svgs = body.match(/<svg [^>]*>/g) ?? [];
		expect(svgs).toHaveLength(4);
		for (const svg of svgs) {
			expect(svg).toContain('aria-hidden="true"');
			expect(svg).toContain('focusable="false"');
		}
	});

	it('draws a filled square for each check met and an outlined one for each not', () => {
		const body = html();
		expect(body.match(/class="box filled/g)).toHaveLength(3);
		expect(body.match(/class="box outlined/g)).toHaveLength(1);
		// The met checks come first.
		expect(body.indexOf('box outlined')).toBeGreaterThan(body.lastIndexOf('box filled'));
	});

	it('draws four outlined squares and no filled one for none of four', () => {
		const body = html({ met: 0, text: 'United-operated flights: 0 of 4' });
		expect(body.match(/class="box outlined/g)).toHaveLength(4);
		expect(body).not.toContain('box filled');
	});

	it('draws four filled squares and no outlined one for four of four', () => {
		const body = html({ met: 4, text: 'United-operated flights: 4 of 4, met' });
		expect(body.match(/class="box filled/g)).toHaveLength(4);
		expect(body).not.toContain('box outlined');
		expect(body).toContain('aria-label="United-operated flights: 4 of 4, met"');
	});

	it('draws as many checks as the minimum, whatever the count was', () => {
		const body = html({ met: 5, required: 5 });
		expect(body.match(/<svg /g)).toHaveLength(5);
	});

	it('draws no check when the minimum is 0', () => {
		expect(html({ met: 0, required: 0 })).not.toContain('<svg');
	});

	it('keeps the visible label, with a colon, before the checks', () => {
		const body = html({ label: 'United-operated flights, Gold' });
		expect(body).toContain('<span class="label');
		expect(body.indexOf('United-operated flights, Gold:')).toBeLessThan(body.indexOf('<svg'));
	});
});
