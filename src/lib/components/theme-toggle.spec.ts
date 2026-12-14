import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { render } from 'svelte/server';
import ThemeToggle from './ThemeToggle.svelte';

// The click itself, which sets the scheme with no reload, is tested in WebKit by e2e/schemes.e2e.ts.
describe('the scheme toggle', () => {
	const body = render(ThemeToggle).body;

	it('is one button that says which scheme it switches to, dark being the default', () => {
		expect(body.match(/<button/g)).toHaveLength(1);
		expect(body).toMatch(/<button[^>]*type="button"[^>]*>Switch to light<\/button>/);
	});

	it('does not also carry aria-pressed, because its label changes with the scheme', () => {
		expect(body).not.toContain('aria-pressed');
	});

	it('takes every colour from a --mdt-* variable', () => {
		const source = readFileSync(new URL('./ThemeToggle.svelte', import.meta.url), 'utf8');
		const style = /<style>([\s\S]*?)<\/style>/.exec(source)?.[1] ?? '';
		expect(style).toMatch(/var\(--mdt-/);
		expect(style).not.toMatch(/#[0-9a-f]{3,8}\b|rgb|hsl|oklch|\b(white|black)\b/i);
	});
});
