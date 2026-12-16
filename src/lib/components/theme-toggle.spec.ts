import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { render } from 'svelte/server';
import { contrast, readPalette, resolve, withoutComments } from '#lib/styles/palette-support.ts';
import ThemeToggle from './ThemeToggle.svelte';

// The click itself, with its cross-fade, is tested in WebKit by e2e/schemes.e2e.ts, and the switch
// it calls by src/lib/scheme.spec.ts.

const source = readFileSync(new URL('./ThemeToggle.svelte', import.meta.url), 'utf8');
const style = withoutComments(/<style>([\s\S]*?)<\/style>/.exec(source)?.[1] ?? '');

/** The body of the rule whose selector is exactly `selector` in the component's style. */
function rule(selector: string): string {
	const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	return new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(style)?.[1] ?? '';
}

/** The value of `property` in a rule's body. */
function value(body: string, property: string): string {
	return new RegExp(`(?:^|[\\s;{])${property}:\\s*([^;]+);`).exec(body)?.[1]?.trim() ?? '';
}

/** The toggle as drawn on a page whose html element is in `scheme`. */
function drawn(scheme: 'dark' | 'light'): string {
	vi.stubGlobal('document', {
		documentElement: { getAttribute: (name: string) => (name === 'data-theme' ? scheme : null) }
	});
	try {
		return render(ThemeToggle).body;
	} finally {
		vi.unstubAllGlobals();
	}
}

/** What the button holds between its tags. */
function inside(body: string): string {
	return /<button[^>]*>([\s\S]*)<\/button>/.exec(body)?.[1] ?? '';
}

describe('the scheme toggle', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('is one button named, by aria-label and title, for the scheme it switches to', () => {
		const dark = render(ThemeToggle).body;
		expect(dark.match(/<button/g)).toHaveLength(1);
		expect(dark).toMatch(/<button[^>]*type="button"/);
		expect(dark).toMatch(/<button[^>]*aria-label="Switch to light"/);
		expect(dark).toMatch(/<button[^>]*title="Switch to light"/);
		const light = drawn('light');
		expect(light).toMatch(/<button[^>]*aria-label="Switch to dark"/);
		expect(light).toMatch(/<button[^>]*title="Switch to dark"/);
	});

	it('does not also carry aria-pressed, because its name changes with the scheme', () => {
		expect(render(ThemeToggle).body).not.toContain('aria-pressed');
		expect(drawn('light')).not.toContain('aria-pressed');
	});

	it('shows a sun while the page is dark and a crescent moon while it is light', () => {
		const sun = inside(render(ThemeToggle).body);
		expect(sun).toMatch(/<svg[^>]*class="icon sun[ "]/);
		expect(sun).not.toContain('moon');
		// A disc and its rays.
		expect(sun).toMatch(/<circle[^>]*class="disc[ "]/);
		expect(sun).toMatch(/<path[^>]*class="rays[ "]/);
		const moon = inside(drawn('light'));
		expect(moon).toMatch(/<svg[^>]*class="icon moon[ "]/);
		expect(moon).not.toContain('sun');
		// One filled shape, cut by a second arc into a crescent.
		expect(moon.match(/<path/g)).toHaveLength(1);
		expect(moon).toMatch(/<path[^>]*d="M[^"]*A[^"]*A[^"]*Z"/);
	});

	it('draws its icon as an inline SVG hidden from assistive technology, never as text or an image', () => {
		for (const body of [render(ThemeToggle).body, drawn('light')]) {
			const icon = inside(body);
			expect(icon.match(/<svg\b/g)).toHaveLength(1);
			expect(icon).toMatch(/<svg[^>]*aria-hidden="true"/);
			expect(icon).toMatch(/<svg[^>]*focusable="false"/);
			// No character of any font, emoji or otherwise, is drawn: only the SVG's shapes.
			expect(icon.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]*>/g, '')).toMatch(/^\s*$/);
			expect(icon).not.toMatch(/\p{Extended_Pictographic}|[^\x20-\x7e\s]/u);
			expect(icon).not.toMatch(/<(text|tspan|image|img|use|foreignObject)\b/i);
			expect(icon).not.toMatch(/href=|url\(/);
		}
	});

	it('takes every colour from a --mdt-* variable', () => {
		expect(style).toMatch(/var\(--mdt-/);
		expect(style).not.toMatch(/#[0-9a-f]{3,8}\b|rgb|hsl|oklch|\b(white|black|currentcolor)\b/i);
	});

	it('takes no press on the icon itself, which the redraw replaces (#140)', () => {
		expect(value(rule('.icon'), 'pointer-events')).toBe('none');
	});

	it('is 44 by 44 CSS pixels, with a border', () => {
		const button = rule('.theme-toggle');
		expect(value(button, 'width')).toBe('2.75rem');
		expect(value(button, 'height')).toBe('2.75rem');
		expect(value(button, 'border')).toMatch(/^2px solid var\(--mdt-/);
	});

	it("draws its icon and border in the header's on-navy colour, at 3:1 or more on the header, in both schemes", () => {
		const button = rule('.theme-toggle');
		const parts = {
			'the icon fill': value(rule('.disc'), 'fill'),
			'the icon stroke': value(rule('.rays'), 'stroke'),
			'the border': value(button, 'border').replace(/^2px solid /, '')
		};
		for (const part of Object.values(parts)) expect(part).toBe('var(--mdt-on-navy)');
		expect(value(button, 'background')).toBe('var(--mdt-navy)');
		for (const [scheme, palette] of Object.entries(readPalette())) {
			const header = resolve('var(--mdt-navy)', palette);
			expect(header, `${scheme}: no navy`).toMatch(/^#/);
			for (const [part, colour] of Object.entries(parts)) {
				const ink = resolve(colour, palette);
				expect(ink, `${scheme}: ${part} is not a palette variable`).toMatch(/^#/);
				expect(contrast(ink!, header!), `${scheme}: ${part}`).toBeGreaterThanOrEqual(3);
			}
		}
	});
});
