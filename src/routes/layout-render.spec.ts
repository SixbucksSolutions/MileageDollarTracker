import { describe, expect, it, vi } from 'vitest';
import { createRawSnippet } from 'svelte';
import { render } from 'svelte/server';
import {
	FOOTER_UNAVAILABLE,
	footerFromStatus,
	type FooterBackup,
	type FooterSchema
} from '#lib/footer-status.ts';
import Layout from './+layout.svelte';
import { load } from './+layout.ts';
import type { LayoutProps } from './$types';

function html(
	schema: FooterSchema = { ok: true, version: 4 },
	path = '/flights',
	backup: FooterBackup = { status: 'none' },
	data: unknown = { schema, backup }
): string {
	const children = createRawSnippet(() => ({ render: () => '<p>Page content</p>' }));
	const props = { children, data, params: {} } as unknown as LayoutProps;
	// The layout reads the page state that SvelteKit puts in the render context. The `__request__`
	// key is SvelteKit's private API, so a SvelteKit upgrade MAY break this test.
	const context = new Map([
		['__request__', { page: { url: new URL(`https://app.example.test${path}`) } }]
	]);
	return render(Layout, { props, context }).body;
}

describe('the layout', () => {
	it('leaves the no-JavaScript notice to the shell, because it is drawn only with JavaScript', () => {
		// With server-side rendering off the layout never reaches a browser without JavaScript, so the
		// notice is in src/app.html, which src/app-scheme.spec.ts checks.
		expect(html()).not.toContain('<noscript>');
	});

	it('offers the scheme toggle', () => {
		expect(html()).toMatch(/<button[^>]*class="theme-toggle[^"]*"[^>]*>Switch to light<\/button>/);
	});

	it('shows no newer-version notice while SvelteKit has seen no newer version', () => {
		// On the server `updated.current` is always false. The notice itself is tested in
		// src/lib/components/new-version-notice.spec.ts.
		expect(html()).not.toContain('role="status"');
	});

	it('still shows the page inside the main element', () => {
		expect(html()).toMatch(/<main>[\s\S]*<p>Page content<\/p>[\s\S]*<\/main>/);
	});

	it('shows the schema version in a footer', () => {
		expect(html()).toMatch(/<footer[^>]*>[\s\S]*Schema version: 4[\s\S]*<\/footer>/);
	});

	it("shows the latest backup's date in the footer, as a date in UTC", () => {
		const body = html(undefined, undefined, {
			status: 'found',
			date: '2099-01-01',
			state: 'current'
		});
		expect(body).toMatch(/<footer[^>]*>[\s\S]*Latest backup: 2099-01-01 \(UTC\)[\s\S]*<\/footer>/);
		expect(body).not.toContain('Backups have stopped');
	});

	it('warns in plain text after the date when the latest backup is stale', () => {
		const body = html(undefined, undefined, {
			status: 'found',
			date: '2099-01-01',
			state: 'stale'
		});
		const footer = /<footer[^>]*>([\s\S]*?)<\/footer>/.exec(body)?.[1] ?? '';
		expect(footer.replace(/\s+/g, ' ')).toContain(
			'Latest backup: 2099-01-01 (UTC). Backups have stopped: the latest is more than 2 days old.'
		);
	});

	it('warns in plain text after the date when the latest backup is dated in the future', () => {
		const body = html(undefined, undefined, {
			status: 'found',
			date: '2099-01-01',
			state: 'future'
		});
		const footer = /<footer[^>]*>([\s\S]*?)<\/footer>/.exec(body)?.[1] ?? '';
		expect(footer.replace(/\s+/g, ' ')).toContain(
			'Latest backup: 2099-01-01 (UTC). Its time is in the future, so the restore drill would refuse it.'
		);
		expect(footer).not.toContain('Backups have stopped');
	});

	it('does not warn of a future time when the backup is current or stale', () => {
		for (const state of ['current', 'stale'] as const) {
			expect(
				html(undefined, undefined, { status: 'found', date: '2099-01-01', state })
			).not.toContain('in the future');
		}
	});

	it('does not warn when there is no backup or the backups could not be read', () => {
		for (const status of ['none', 'unknown'] as const) {
			const body = html(undefined, undefined, { status });
			expect(body).not.toContain('Backups have stopped');
			expect(body).not.toContain('in the future');
		}
	});

	it('draws the page, with the footer saying its values are unavailable, when the status read fails', async () => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		try {
			const data = await load({
				fetch: () => Promise.resolve(new Response('', { status: 500 }))
			} as unknown as Parameters<typeof load>[0]);
			expect(data).toEqual(FOOTER_UNAVAILABLE);
			const body = html(undefined, undefined, undefined, data);
			expect(body).toMatch(/<main>[\s\S]*<p>Page content<\/p>[\s\S]*<\/main>/);
			const footer = /<footer[^>]*>([\s\S]*?)<\/footer>/.exec(body)?.[1] ?? '';
			expect(footer).toContain(
				"Schema version unavailable: The app's status could not be read. Reload the page to try again."
			);
			expect(footer).toContain('Latest backup: unknown');
		} finally {
			log.mockRestore();
		}
	});

	it('says none when there is no backup, and unknown when the backups could not be read', () => {
		expect(html()).toMatch(/<footer[^>]*>[\s\S]*Latest backup: none[\s\S]*<\/footer>/);
		expect(html(undefined, undefined, { status: 'unknown' })).toMatch(
			/<footer[^>]*>[\s\S]*Latest backup: unknown[\s\S]*<\/footer>/
		);
	});

	it('shows the failure message when the server could not read the schema version', () => {
		// The footer's data for a null schema version comes from the real mapping, not from a guess.
		const data = footerFromStatus({
			schemaVersion: null,
			asOf: '2099-01-02T00:00:00.000Z',
			latestBackup: { state: 'none', takenAt: null }
		});
		const body = html(undefined, undefined, undefined, data);
		expect(body).toContain('Schema version unavailable: The server could not read it.');
		expect(body).toContain('Latest backup: none');
		expect(body).not.toContain('The page did not load.');
	});

	it('links Flights to /flights and marks it as the current page there', () => {
		const body = html();
		expect(body).toMatch(/<a href="\/flights" aria-current="page">Flights<\/a>/);
		expect(body).not.toContain('>Home<');
	});

	it('links Activity to /activity and marks only it as the current page there', () => {
		const body = html(undefined, '/activity');
		expect(body).toMatch(/<a href="\/activity" aria-current="page">Activity<\/a>/);
		expect(body).toMatch(/<a href="\/flights">Flights<\/a>/);
	});

	it('lists Pace, then Flights, then Activity, then Years, then Export, in the main navigation', () => {
		const nav = /<nav aria-label="Main">([\s\S]*?)<\/nav>/.exec(html())?.[1] ?? '';
		expect([...nav.matchAll(/<a\b[^>]*>([^<]*)<\/a>/g)].map((match) => match[1].trim())).toEqual([
			'Pace',
			'Flights',
			'Activity',
			'Years',
			'Export'
		]);
	});

	it('links Pace to /pace and marks only it as the current page there', () => {
		const body = html(undefined, '/pace');
		expect(body).toMatch(/<a href="\/pace" aria-current="page">Pace<\/a>/);
		expect(body).toMatch(/<a href="\/flights">Flights<\/a>/);
		expect(body).toMatch(/<a href="\/years">Years<\/a>/);
		expect(html(undefined, '/flights')).not.toMatch(/aria-current="page">Pace/);
		expect(html(undefined, '/flights')).toMatch(/<a href="\/pace">Pace<\/a>/);
	});

	it('links Years to /years and marks only it as the current page there', () => {
		const body = html(undefined, '/years');
		expect(body).toMatch(/<a href="\/years" aria-current="page">Years<\/a>/);
		expect(body).toMatch(/<a href="\/flights">Flights<\/a>/);
		expect(body).toMatch(/<a href="\/activity">Activity<\/a>/);
		expect(html(undefined, '/flights')).not.toMatch(/aria-current="page">Years/);
	});

	it('links Export to /export and marks only it as the current page there', () => {
		const body = html(undefined, '/export');
		expect(body).toMatch(/<a href="\/export" aria-current="page">Export<\/a>/);
		expect(body).toMatch(/<a href="\/years">Years<\/a>/);
		expect(html(undefined, '/years')).not.toMatch(/aria-current="page">Export/);
		expect(html(undefined, '/years')).toMatch(/<a href="\/export">Export<\/a>/);
	});

	it('does not mark Activity as current on /flights or below /activity', () => {
		expect(html(undefined, '/flights')).not.toMatch(/aria-current="page">Activity/);
		expect(html(undefined, '/activity/new')).not.toContain('aria-current');
	});

	it('does not mark Flights as current on a page below /flights', () => {
		expect(html(undefined, '/flights/new')).not.toContain('aria-current');
	});

	it('does not mark Flights as current elsewhere', () => {
		expect(html(undefined, '/other')).not.toContain('aria-current');
	});
});
