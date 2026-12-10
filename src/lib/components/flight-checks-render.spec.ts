import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import FlightChecks from './FlightChecks.svelte';
import type { FlightRow } from '../pace-display.ts';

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

	it('reads the colours from the CSS', () => {
		expect([filled, outline, tickOnFill, tickOnPage]).toEqual([
			'#1b5e20',
			'#595959',
			'#ffffff',
			'#595959'
		]);
	});

	it('keeps the white check at 7:1 or more against the green fill (WCAG AAA)', () => {
		expect(contrast(tickOnFill, filled)).toBeGreaterThanOrEqual(7);
	});

	it('keeps the green square at 7:1 or more against the white page', () => {
		expect(contrast(filled, WHITE)).toBeGreaterThanOrEqual(7);
	});

	it('keeps the gray outline and gray check at 7:1 or more against the white page', () => {
		expect(contrast(outline, WHITE)).toBeGreaterThanOrEqual(7);
		expect(contrast(tickOnPage, WHITE)).toBeGreaterThanOrEqual(7);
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
