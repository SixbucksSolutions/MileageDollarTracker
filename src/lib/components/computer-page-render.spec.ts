import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createRawSnippet } from 'svelte';
import { render } from 'svelte/server';
import { withoutComments } from '#lib/styles/palette-support.ts';
import ComputerPage from './ComputerPage.svelte';

// What the page looks like at a phone's width and at a computer's is tested in WebKit by
// e2e/computer-pages.e2e.ts. This file checks the markup and the rules that the wrapper is drawn with.

const source = readFileSync(new URL('./ComputerPage.svelte', import.meta.url), 'utf8');
const style = withoutComments(/<style>([\s\S]*?)<\/style>/.exec(source)?.[1] ?? '');

/** The component around a page of an `h1` and a paragraph, drawn with the page state that it reads. */
function drawn(error: unknown = null): string {
	const children = createRawSnippet(() => ({
		render: () => '<h1>Fictional</h1><p>Page content</p>'
	}));
	// The component reads the page state that SvelteKit puts in the render context. The `__request__`
	// key is SvelteKit's private API, so a SvelteKit upgrade MAY break this test.
	const context = new Map([
		['__request__', { page: { url: new URL('https://app.example.test/flights'), error } }]
	]);
	return render(ComputerPage, { props: { children }, context }).body;
}

describe('the computer page wrapper', () => {
	it('draws the page, then the line, then the link to /pace, in that order', () => {
		const html = drawn();
		const parts = [
			'<h1>Fictional</h1>',
			'Page content',
			'This page is for a computer.',
			'Go to Pace'
		];
		const at = parts.map((part) => html.indexOf(part));
		expect(at.every((index) => index >= 0)).toBe(true);
		expect(at).toEqual([...at].sort((a, b) => a - b));
		expect(html).toMatch(/<a href="\/pace">Go to Pace<\/a>/);
	});

	it('draws no heading of its own, so that the page keeps the only h1', () => {
		expect(drawn().match(/<h1/g)).toHaveLength(1);
	});

	it('draws the page alone when the page failed to load, so that the error message shows', () => {
		const html = drawn(new Error('Gone'));
		expect(html).toContain('Page content');
		expect(html).not.toContain('This page is for a computer.');
	});
});

describe('the computer page wrapper’s styles', () => {
	it('adds no box of its own, and hides the line, from a computer’s width up', () => {
		expect(style).toMatch(/\.computer-page\s*\{[^}]*display:\s*contents;/);
		expect(style).toMatch(/\.computer-notice\)\s*\{[^}]*display:\s*none;/);
	});

	it('hides every child but the h1 and the line under 1024 pixels, in 64rem', () => {
		const phone = /@media \(width < 64rem\)\s*\{([\s\S]*)\}\s*$/.exec(style)?.[1] ?? '';
		expect(phone).toMatch(/:not\(h1, \.computer-notice\)\)\s*\{[^}]*display:\s*none !important;/);
		expect(phone).toMatch(/\.computer-notice\)\s*\{[^}]*display:\s*block;/);
	});

	it('adds no colour of its own', () => {
		expect(style).not.toMatch(/#[0-9a-f]{3,8}\b|rgb\(|hsl\(|\bcolor:/i);
	});
});

describe('the layouts', () => {
	for (const folder of ['flights', 'activity', 'tickets', 'export']) {
		it(`of /${folder} wraps its pages in the wrapper`, () => {
			const layout = readFileSync(
				new URL(`../../routes/${folder}/+layout.svelte`, import.meta.url),
				'utf8'
			);
			expect(layout).toContain("import ComputerPage from '#lib/components/ComputerPage.svelte';");
			expect(layout).toContain('<ComputerPage>{@render children()}</ComputerPage>');
		});
	}
});
