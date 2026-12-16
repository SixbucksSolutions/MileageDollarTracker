// Checks the pace bar's markup, its arithmetic and its style (v1.04, board card 150). Every figure is
// fictional. `e2e/pace-bar.e2e.ts` measures how it is laid out in WebKit, and `global-css.spec.ts`
// computes its colours' contrast.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import PaceBar from './PaceBar.svelte';
import { colourLiterals, withoutComments } from '../styles/palette-support.ts';

const source = readFileSync(new URL('./PaceBar.svelte', import.meta.url), 'utf8');
const css = withoutComments(/<style>([\s\S]*?)<\/style>/.exec(source)?.[1] ?? '');
const [normalCss, forcedCss] = css.split('@media (forced-colors: active)');

/** The declarations of every rule of `from` that has exactly `selector` in its list, by property. */
function rule(from: string, selector: string): Record<string, string> {
	const found = [...from.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) =>
		m[1].split(',').some((each) => each.trim() === selector)
	);
	expect(found.length, `No rule ${selector}`).toBeGreaterThan(0);
	return Object.fromEntries(
		found.flatMap((m) =>
			[...m[2].matchAll(/(-?-?[a-z-]+)\s*:\s*([^;]+);/g)].map((each) => [each[1], each[2].trim()])
		)
	);
}

interface Given {
	name: string;
	thresholdTenths: number;
	safeTenths: number;
	flownOrBookedPercent: number;
	projectedPercent: number | null;
}

function html(fields: Partial<Given> = {}): string {
	const props: Given = {
		name: 'Silver',
		thresholdTenths: 60000,
		safeTenths: 72000,
		flownOrBookedPercent: 75,
		projectedPercent: 110,
		...fields
	};
	return render(PaceBar, { props })
		.body.replace(/<!--[\s\S]*?-->/g, '')
		.replace(/ svelte-[a-z0-9]+(?=[ "])/g, '');
}

const shares = (flownOrBookedPercent: number, projectedPercent: number | null) =>
	html({ flownOrBookedPercent, projectedPercent });

/** The text of each paragraph, exactly as its text nodes read. */
const paragraphs = (body: string) =>
	[...body.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/g)].map((m) => m[1].replace(/<[^>]*>/g, '').trim());

/** The length of a fill in percents of the bar, or null when it is not drawn. */
function fill(body: string, kind: 'flown' | 'projected'): number | null {
	const found = new RegExp(
		`<div class="fill ${kind}[^"]*" style="inline-size: ([\\d.]+)%;?">`
	).exec(body);
	expect(body.includes(`class="fill ${kind}`)).toBe(found !== null);
	return found === null ? null : Number(found[1]);
}

/** Where the two marks and the middle between them fall, in percents of the bar. */
function marks(body: string): number[] {
	return ['tier', 'middle', 'safe'].map((name) =>
		Number(new RegExp(`--${name}: ([\\d.]+)`).exec(body)?.[1])
	);
}

/** Requires the fills and the marks of a bar that stands for `scale` percents. */
function expectBar(body: string, scale: number, flown: number, projected: number): void {
	const at = (share: number) => (share * 100) / scale;
	for (const [index, share] of [100, 110, 120].entries()) {
		expect(marks(body)[index]).toBeCloseTo(at(share), 6);
	}
	expect(fill(body, 'flown')).toBeCloseTo(at(flown), 6);
	expect(fill(body, 'projected')).toBeCloseTo(at(projected - flown), 6);
}

describe('the pace bar’s text', () => {
	it('reads as the two marks and then the key, each once', () => {
		const body = html();
		expect(paragraphs(body)).toEqual([
			'Silver 6,000',
			'Safe 7,200',
			'Flown or booked: 75%',
			'Projected: 110%'
		]);
		// A label beside the text would have a screen reader say it twice.
		expect(body).not.toMatch(/aria-label|role=|title=|alt=/);
	});

	it('hides everything it draws from a screen reader, and draws no text', () => {
		const body = html();
		const drawing = /<div aria-hidden="true">([\s\S]*?)<div class="key">/.exec(body)?.[1] ?? '';
		for (const part of ['track', 'fill flown', 'fill projected', 'mark tier', 'mark safe']) {
			expect(drawing).toContain(`class="${part}`);
			expect(body.split(`class="${part}`), part).toHaveLength(2);
		}
		expect(drawing.replace(/<[^>]*>/g, '').trim()).toBe('');
		expect(body.match(/<span class="swatch [a-z]+" aria-hidden="true"><\/span>/g)).toHaveLength(2);
	});

	it('takes the tier’s name, its threshold and the Safe PQP as they are given', () => {
		const body = html({
			name: 'Fictional Platinum',
			thresholdTenths: 1234565,
			safeTenths: 1481478
		});
		expect(paragraphs(body).slice(0, 2)).toEqual([
			'Fictional Platinum 123,456.5',
			'Safe 148,147.8'
		]);
	});
});

describe('the pace bar’s fills and marks', () => {
	it('stands for 130%, with the projection stacked up to the projected share', () => {
		expectBar(shares(75, 110), 130, 75, 110);
		expectBar(shares(90, 130), 130, 90, 130);
	});

	it('stands for the larger share between 130% and 150%', () => {
		expectBar(shares(108, 131), 131, 108, 131);
		expectBar(shares(95, 150), 150, 95, 150);
		expect(fill(shares(140, null), 'flown')).toBe(100);
		expect(marks(shares(140, null))[0]).toBeCloseTo(100 / 1.4, 6);
	});

	it('is full past 150%, with the real share in the key', () => {
		const body = shares(95, 1230);
		expectBar(body, 150, 95, 150);
		expect(paragraphs(body).slice(2)).toEqual(['Flown or booked: 95%', 'Projected: 1,230%']);
	});

	it('is full of what is flown or booked when that is past 150% too', () => {
		const body = shares(160, 210);
		expect(fill(body, 'flown')).toBe(100);
		expect(fill(body, 'projected')).toBeNull();
		expect(paragraphs(body).slice(2)).toEqual(['Flown or booked: 160%', 'Projected: 210%']);
	});

	it('leaves out the projection’s fill and its key when there is nothing to project', () => {
		const body = shares(75, null);
		expect(fill(body, 'flown')).toBeCloseTo(7500 / 130, 6);
		expect(body).not.toMatch(/projected/i);
		expect(paragraphs(body).slice(2)).toEqual(['Flown or booked: 75%']);
	});

	it('draws nothing for a share of 0% or less, and gives it in the key as it is', () => {
		const below = shares(-5, -2);
		expect(fill(below, 'flown')).toBeNull();
		expect(fill(below, 'projected')).toBeNull();
		expect(paragraphs(below).slice(2)).toEqual(['Flown or booked: −5%', 'Projected: −2%']);
		expect(fill(shares(0, null), 'flown')).toBeNull();
		expect(paragraphs(shares(0, 0)).slice(2)).toEqual(['Flown or booked: 0%', 'Projected: 0%']);
	});

	it('starts the projection at the bar’s start when nothing is drawn before it, with no gap', () => {
		const body = shares(-5, 40);
		expect(fill(body, 'flown')).toBeNull();
		expect(fill(body, 'projected')).toBeCloseTo(4000 / 130, 6);
		expect(body).not.toContain('stacked');
		expect(shares(75, 110)).toContain('class="fill projected stacked"');
	});

	it('draws no projection when the projected share is not over the share flown or booked', () => {
		for (const projected of [75, 70]) {
			const body = shares(75, projected);
			expect(fill(body, 'projected')).toBeNull();
			expect(paragraphs(body)[3]).toBe(`Projected: ${projected}%`);
		}
	});
});

describe('the pace bar’s style', () => {
	it('takes every colour from the palette', () => {
		expect(colourLiterals(css)).toEqual([]);
		expect(rule(normalCss, '.flown').background).toBe('var(--mdt-bar-flown)');
		expect(rule(normalCss, '.projected').background).toBe('var(--mdt-bar-projected)');
		expect(rule(normalCss, '.track').background).toBe('var(--mdt-bar-track)');
		expect(rule(normalCss, '.mark').background).toBe('var(--mdt-bar-mark)');
		// The text keeps the body's colour, and sits on the page's.
		expect(normalCss).not.toMatch(/(?:^|[;{\s])color:/);
		expect(rule(normalCss, '.place').background).toBe('var(--mdt-page)');
	});

	it('keeps a gap of 2 pixels of the page’s colour between the fills', () => {
		expect(rule(normalCss, '.pace-bar')['--fill-gap']).toBe('2px');
		expect(rule(normalCss, '.fill.stacked')['border-inline-start']).toBe(
			'var(--fill-gap) solid var(--mdt-page)'
		);
	});

	it('gives each mark an edge of the page’s colour, because it is under 3:1 on a fill', () => {
		expect(rule(normalCss, '.pace-bar')['--edge']).toBe('1px');
		expect(rule(normalCss, '.mark')).toMatchObject({
			border: '0 solid var(--mdt-page)',
			'border-inline-width': 'var(--edge)'
		});
	});

	it('tells the two fills apart by pattern under forced colours', () => {
		for (const part of ['.track', '.fill', '.mark', '.swatch']) {
			expect(rule(forcedCss, part)['forced-color-adjust']).toBe('none');
		}
		expect(rule(forcedCss, '.flown').background).toBe('CanvasText');
		expect(rule(forcedCss, '.projected').background).toMatch(
			/^repeating-linear-gradient\(.*CanvasText.*Canvas /
		);
		expect(rule(forcedCss, '.track')).toMatchObject({
			outline: '1px solid CanvasText',
			background: 'Canvas'
		});
		expect(rule(forcedCss, '.mark')).toMatchObject({
			'border-color': 'Canvas',
			background: 'CanvasText'
		});
	});

	it('stops no text from wrapping, scrolls nothing and animates nothing', () => {
		expect(css).not.toMatch(/nowrap|overflow-x|animation|transition/);
		expect(css).not.toContain('tabular');
	});
});
