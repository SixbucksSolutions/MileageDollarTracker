import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
	colourLiterals,
	contrast,
	readPalette,
	resolve,
	withoutComments
} from '#lib/styles/palette-support.ts';

// Card #118 (E1.02-T02-S07): the flight and activity lists and their delete dialogs take every
// colour from a --mdt-* variable, and each pair meets WCAG 2.x in both schemes. The contrast check
// of scripts/check-contrast.js sees /flights with its delete dialog open at rest; the states below,
// which a reader reaches by interaction, it does not see, so this spec computes them from the CSS.

const FILES = [
	'../../routes/flights/+page.svelte',
	'../../routes/activity/+page.svelte',
	'./DeleteButton.svelte',
	'./DeleteFlightConfirm.svelte',
	'./DeleteFlightDialog.svelte',
	'./DeleteActivityDialog.svelte'
];

function styleOf(file: string): string {
	const source = readFileSync(new URL(file, import.meta.url), 'utf8');
	return withoutComments(/<style>([\s\S]*?)<\/style>/.exec(source)?.[1] ?? '');
}

/** The declarations of the first rule whose selector list is exactly `selectors`, by property. */
function rule(style: string, selectors: string): Record<string, string> {
	const bare = (text: string) => text.replace(/\s+/g, '');
	const found = [...style.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find(
		(m) => bare(m[1]) === bare(selectors)
	);
	return Object.fromEntries(
		[...(found?.[2] ?? '').matchAll(/([a-z-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()])
	);
}

/** A colour of `value`, a `var(--mdt-*)`, read from the palette, or the test fails. */
function colour(value: string | undefined, palette: Record<string, string>, what: string): string {
	const found = resolve(value ?? '', palette);
	expect(found, what).toMatch(/^#[0-9a-f]{6}$/);
	return found!;
}

const schemes = Object.entries(readPalette());
const AAA = 7;
const NON_TEXT = 3;

describe('the list and delete dialog styles', () => {
	it.each(FILES)('%s writes no colour literal', (file) => {
		expect(colourLiterals(styleOf(file))).toEqual([]);
	});
});

describe.each(schemes)('the %s scheme', (scheme, palette) => {
	const delet = styleOf('./DeleteButton.svelte');
	const flights = styleOf('../../routes/flights/+page.svelte');
	const activity = styleOf('../../routes/activity/+page.svelte');
	const dialog = styleOf('./DeleteFlightDialog.svelte');
	const activityDialog = styleOf('./DeleteActivityDialog.svelte');
	const confirm = styleOf('./DeleteFlightConfirm.svelte');
	const focus = colour('var(--mdt-focus)', palette, 'focus');

	it('keeps the Delete button AAA at rest, under the pointer and disabled', () => {
		const rest = rule(delet, '.delete');
		const hover = rule(delet, '.delete:hover:not(:disabled)');
		const disabled = rule(delet, '.delete:disabled');
		const surface = colour('var(--mdt-surface)', palette, 'surface');
		const pairs = {
			rest: [rest.color, rest.background],
			hover: [hover.color, hover.background],
			disabled: [disabled.color, 'var(--mdt-surface)']
		};
		for (const [state, [text, back]] of Object.entries(pairs)) {
			const ratio = contrast(
				colour(text, palette, `${state} text`),
				colour(back, palette, `${state} background`)
			);
			expect(ratio, `${scheme} ${state}: ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(AAA);
		}
		// Its border sets it apart from the dialog: at least 3:1 against the dialog's surface.
		expect(
			contrast(colour(rest['border-color'], palette, 'border'), surface),
			`${scheme} border`
		).toBeGreaterThanOrEqual(NON_TEXT);
		expect(rest['font-weight']).toBe('700');
	});

	it('draws the focus ring, which is global.css’s, at least 3:1 on every surface it touches', () => {
		// The Delete button sets no ring of its own, so global.css's `:focus-visible` applies.
		expect(Object.keys(rule(delet, '.delete:focus-visible'))).toEqual([]);
		for (const name of ['surface', 'page', 'stripe', 'hover']) {
			const ratio = contrast(focus, colour(`var(--mdt-${name})`, palette, name));
			expect(ratio, `${scheme} ring on ${name}: ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(
				NON_TEXT
			);
		}
	});

	it.each([
		['flights', flights],
		['activity', activity]
	])('keeps the %s list’s icons and scrolling region visible', (_name, style) => {
		const action = rule(style, '.action');
		const hover = rule(style, '.action:hover');
		const ring = rule(style, '.action:focus-visible');
		const region = rule(style, '.scroller:focus-visible');
		expect(action.width).toBe('32px');
		expect(action.height).toBe('32px');
		const ink = colour(action.color, palette, 'icon colour');
		for (const [back, name] of [
			['page', 'off a stripe'],
			['stripe', 'on a stripe'],
			['hover', 'under the pointer']
		]) {
			const ratio = contrast(ink, colour(`var(--mdt-${back})`, palette, back));
			expect(ratio, `${scheme} icon ${name}: ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(AAA);
		}
		expect(hover.background).toBe('var(--mdt-hover)');
		for (const outline of [ring.outline, region.outline]) {
			expect(outline).toMatch(/^3px solid var\(--mdt-focus\)$/);
		}
		const caption = contrast(
			colour('var(--mdt-muted)', palette, 'caption'),
			colour('var(--mdt-page)', palette, 'page')
		);
		expect(caption, `${scheme} caption`).toBeGreaterThanOrEqual(AAA);
	});

	it.each([
		['the flight dialog’s message', confirm],
		['the activity dialog’s message', activityDialog]
	])('keeps %s, a failed delete’s error, AAA on the dialog', (_name, style) => {
		const error = rule(style, '.error');
		const ratio = contrast(
			colour(error.color, palette, 'error'),
			colour('var(--mdt-surface)', palette, 'surface')
		);
		expect(ratio, `${scheme}: ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(AAA);
	});

	it.each([
		['flight', dialog],
		['activity', activityDialog]
	])('draws the %s dialog’s frame at least 3:1 against its surface', (_name, style) => {
		const border = /^2px solid (var\(--mdt-[a-z-]+\))$/.exec(rule(style, 'dialog').border ?? '');
		expect(border).not.toBeNull();
		const ratio = contrast(
			colour(border![1], palette, 'frame'),
			colour('var(--mdt-surface)', palette, 'surface')
		);
		expect(ratio, `${scheme}: ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(NON_TEXT);
		// The page, dimmed by the backdrop, is not set to a colour here: global.css draws it.
		expect(Object.keys(rule(style, 'dialog::backdrop'))).toEqual([]);
	});
});

describe('the lists’ numbers', () => {
	it.each([
		['flights', '../../routes/flights/+page.svelte', [4, 7, 8, 10]],
		['activity', '../../routes/activity/+page.svelte', [3]]
	])('right-aligns the %s columns that hold numbers', (_name, file, columns) => {
		const style = styleOf(file);
		const selectors = columns.map((n) => `:is(th, td):nth-child(${n})`).join(',');
		expect(rule(style, selectors)['text-align']).toBe('end');
		expect(rule(style, 'table').width).toBe('100%');
		expect(rule(style, 'table')['font-variant-numeric']).toBe('tabular-nums');
	});
});
