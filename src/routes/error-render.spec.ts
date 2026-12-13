import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import ErrorPage from './+error.svelte';

function html(status: number, error: { message: string } | null): string {
	// The page reads the page state that SvelteKit puts in the render context. The `__request__`
	// key is SvelteKit's private API, so a SvelteKit upgrade MAY break this test.
	const context = new Map([
		[
			'__request__',
			{ page: { status, error, url: new URL('https://app.example.test/flights/fictional') } }
		]
	]);
	return render(ErrorPage, { context }).body;
}

describe('the root error page', () => {
	it("shows the error's message and status", () => {
		const body = html(404, { message: 'Flight not found.' });
		expect(body).toMatch(/<p role="alert">Flight not found\.<\/p>/);
		expect(body).toContain('Error 404');
	});

	it('shows a message of its own when the error has none, so the page is never blank', () => {
		expect(html(500, { message: '' })).toContain(
			'Something went wrong. Reload the page and try again.'
		);
		expect(html(500, null)).toContain('Something went wrong. Reload the page and try again.');
	});

	it("replaces SvelteKit's message for an error it did not expect, which says nothing to act on", () => {
		const body = html(500, { message: 'Internal Error' });
		expect(body).toContain('Something went wrong. Reload the page and try again.');
		expect(body).not.toContain('Internal Error');
	});

	it('does not show the address, which can hold a row id', () => {
		expect(html(404, { message: 'Flight not found.' })).not.toContain('fictional');
	});
});
