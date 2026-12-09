import { describe, expect, it } from 'vitest';
import { createRawSnippet } from 'svelte';
import { render } from 'svelte/server';
import Layout from './+layout.svelte';
import type { LayoutProps } from './$types';

function html(): string {
	const children = createRawSnippet(() => ({ render: () => '<p>Page content</p>' }));
	const props = { children, data: {}, params: {} } as unknown as LayoutProps;
	// The layout reads the page state that SvelteKit puts in the render context. The `__request__`
	// key is SvelteKit's private API, so a SvelteKit upgrade MAY break this test.
	const context = new Map([
		['__request__', { page: { url: new URL('https://app.example.test/') } }]
	]);
	return render(Layout, { props, context }).body;
}

describe('the layout', () => {
	it('tells a visitor without JavaScript that the app needs it', () => {
		const body = html();
		const notice = /<noscript>([\s\S]*?)<\/noscript>/.exec(body)?.[1] ?? '';
		expect(notice).toContain('This app needs JavaScript. Turn it on and reload the page.');
		expect(notice).toContain('role="alert"');
	});

	it('still shows the page inside the main element', () => {
		expect(html()).toMatch(/<main>[\s\S]*<p>Page content<\/p>[\s\S]*<\/main>/);
	});
});
