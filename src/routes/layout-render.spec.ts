import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { createRawSnippet } from 'svelte';
import { render } from 'svelte/server';
import {
	FOOTER_UNAVAILABLE,
	footerFromStatus,
	type FooterBackup,
	type FooterSchema
} from '#lib/footer-status.ts';
import { colourLiterals } from '#lib/styles/palette-support.ts';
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
		// Named by its label, with an icon in place of words (card #127).
		expect(html()).toMatch(
			/<button[^>]*class="theme-toggle[^"]*"[^>]*aria-label="Switch to light"/
		);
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

	it("shows the latest backup's date and time in the footer, in UTC and without parentheses", () => {
		const body = html(undefined, undefined, {
			status: 'found',
			date: '2099-01-02',
			time: '2:05am',
			state: 'current'
		});
		expect(body).toMatch(
			/<footer[^>]*>[\s\S]*<p[^>]*>Latest backup: 2099-01-02 2:05am UTC<\/p>[\s\S]*<\/footer>/
		);
		expect(body).not.toContain('(UTC)');
		expect(body).not.toContain('Backups have stopped');
	});

	it('warns in plain text after the date when the latest backup is stale', () => {
		const body = html(undefined, undefined, {
			status: 'found',
			date: '2099-01-02',
			time: '2:05am',
			state: 'stale'
		});
		const footer = /<footer[^>]*>([\s\S]*?)<\/footer>/.exec(body)?.[1] ?? '';
		expect(footer.replace(/\s+/g, ' ')).toContain(
			'Latest backup: 2099-01-02 2:05am UTC. Backups have stopped: the latest is more than 2 days old.'
		);
	});

	it('warns in plain text after the date when the latest backup is dated in the future', () => {
		const body = html(undefined, undefined, {
			status: 'found',
			date: '2099-01-02',
			time: '2:05am',
			state: 'future'
		});
		const footer = /<footer[^>]*>([\s\S]*?)<\/footer>/.exec(body)?.[1] ?? '';
		expect(footer.replace(/\s+/g, ' ')).toContain(
			'Latest backup: 2099-01-02 2:05am UTC. Its time is in the future, so the restore drill would refuse it.'
		);
		expect(footer).not.toContain('Backups have stopped');
	});

	it('does not warn of a future time when the backup is current or stale', () => {
		for (const state of ['current', 'stale'] as const) {
			expect(
				html(undefined, undefined, { status: 'found', date: '2099-01-02', time: '2:05am', state })
			).not.toContain('in the future');
		}
	});

	it('adds no warning wording when there is no backup or the backups could not be read', () => {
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
		expect(body).toMatch(/<a href="\/years" aria-current="page"[^>]*>Years<\/a>/);
		expect(body).toMatch(/<a href="\/flights">Flights<\/a>/);
		expect(body).toMatch(/<a href="\/activity">Activity<\/a>/);
		expect(html(undefined, '/flights')).not.toMatch(/aria-current="page">Years/);
	});

	it('marks Years as the current page at a year’s address too, and at no other address', () => {
		for (const path of ['/years', '/years/2027', '/years/abcd']) {
			// The link replaces the history entry there, as a choice of year does (card #160).
			expect(html(undefined, path), path).toMatch(
				/<a href="\/years" aria-current="page" data-sveltekit-replacestate="">Years<\/a>/
			);
			expect(html(undefined, path).match(/aria-current/g), path).toHaveLength(1);
		}
		for (const path of ['/pace', '/years/2027/extra', '/yearsago']) {
			expect(html(undefined, path), path).toMatch(/<a href="\/years">Years<\/a>/);
		}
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

// The look of the chrome (E1.02-T02-S05). RFC 2119 keywords; the capitals are load-bearing. The
// header, the footer, the new-version notice and the error page MUST take every colour from a
// --mdt-* variable, a warning line MUST carry the `warn` class, which marks it by more than colour,
// and the current page's link MUST keep its underline.
describe('the look of the layout, the notice and the error page', () => {
	/** The style block of a source file next to this spec, or under src/lib/components. */
	function style(file: string): string {
		const source = readFileSync(new URL(file, import.meta.url), 'utf8');
		const block = source.split('<style>')[1];
		expect(block, `No style block in ${file}`).toBeDefined();
		return block ?? '';
	}

	const FILES = [
		'./+layout.svelte',
		'./+error.svelte',
		'../lib/components/NewVersionNotice.svelte'
	];

	/** The markup of a source file: everything outside its script and style blocks and comments. */
	function markup(file: string): string {
		return readFileSync(new URL(file, import.meta.url), 'utf8')
			.replace(/<!--[\s\S]*?-->/g, '')
			.replace(/<script[\s\S]*?<\/script>/g, '')
			.replace(/<style>[\s\S]*?<\/style>/g, '');
	}

	/** The colour literals in a file's attributes, such as `fill="#f5b700"` or a `style` attribute. */
	function markupColourLiterals(source: string): string[] {
		const colourAttributes =
			/^(?:fill|stroke|color|stop-color|flood-color|lighting-color|bgcolor)$/;
		const found: string[] = [];
		for (const [, name, value] of source.matchAll(/\s([a-z][\w:-]*)="([^"]*)"/gi)) {
			if (name === 'href') continue;
			if (name === 'style') found.push(...colourLiterals(`x {${value}}`));
			else if (colourAttributes.test(name)) found.push(...colourLiterals(`x {${name}: ${value};}`));
			else found.push(...colourLiterals(`x {${name}: ${value};}`).filter((c) => /^#|\($/.test(c)));
		}
		return found;
	}

	it('writes no colour literal in the layout, the error page or the notice, in style or markup', () => {
		for (const file of FILES) {
			expect(colourLiterals(style(file)), `${file} style`).toEqual([]);
			expect(markupColourLiterals(markup(file)), `${file} markup`).toEqual([]);
		}
	});

	it('finds a colour literal in a markup attribute', () => {
		expect(markupColourLiterals('<rect fill="#f5b700" /><p style="color: red">x</p>')).toEqual([
			'#f5b700',
			'red'
		]);
		expect(
			markupColourLiterals('<rect class="mark-fill" d="M8 17.5l5 5" /><a href="#main">')
		).toEqual([]);
	});

	it('draws the focus ring on the header in the on-navy colour', () => {
		const rule = /\.site :global\(:focus-visible\)\s*\{([^}]*)\}/.exec(
			style('./+layout.svelte')
		)?.[1];
		expect(rule, 'No focus rule on the header').toBeDefined();
		expect(rule).toMatch(/outline-color:\s*var\(--mdt-focus-on-navy\)/);
	});

	it('keeps a focused navigation link above the yellow rule, with the same height', () => {
		const rule = /nav a:focus-visible\)\s*\{([^}]*)\}/.exec(style('./+layout.svelte'))?.[1] ?? '';
		expect(rule).toMatch(/margin-bottom:\s*0\s*;/);
		expect(rule).toMatch(/padding-bottom:\s*calc\(var\(--mdt-space-3\) - 4px\)/);
		expect(rule).toMatch(/outline-offset:\s*-3px/);
	});

	it('marks a stale, a future and an unreadable backup as a warning, and no other backup line', () => {
		const warned = (backup: FooterBackup): boolean => {
			const footer = /<footer[^>]*>([\s\S]*?)<\/footer>/.exec(
				html(undefined, undefined, backup)
			)?.[1];
			return /<p class="warn[ "][^>]*>\s*Latest backup:/.test(footer ?? '');
		};
		for (const state of ['stale', 'future'] as const) {
			expect(warned({ status: 'found', date: '2099-01-02', time: '2:05am', state })).toBe(true);
		}
		expect(warned({ status: 'unknown' })).toBe(true);
		expect(warned({ status: 'none' })).toBe(false);
		expect(warned({ status: 'found', date: '2099-01-02', time: '2:05am', state: 'current' })).toBe(
			false
		);
	});

	it('marks an unavailable schema version as a warning, and a readable one not', () => {
		expect(html({ ok: false, message: 'It failed.' })).toMatch(
			/<p class="warn[ "][^>]*>\s*Schema version unavailable/
		);
		expect(html()).not.toMatch(/<p class="warn[ "][^>]*>\s*Schema version/);
	});

	it('styles a warning by more than its colour', () => {
		const rule = /\.schema \.warn\s*\{([^}]*)\}/.exec(style('./+layout.svelte'))?.[1] ?? '';
		expect(rule).toMatch(/border-inline-start:\s*4px solid var\(--mdt-error\)/);
		expect(rule).toMatch(/font-weight:\s*700/);
	});

	it('marks the current page with an underline and a heavier weight, not by colour', () => {
		const rule =
			/nav a\[aria-current='page'\]\)\s*\{([^}]*)\}/.exec(style('./+layout.svelte'))?.[1] ?? '';
		expect(rule).toMatch(/border-bottom-color:\s*var\(--mdt-on-navy\)/);
		expect(rule).toMatch(/font-weight:\s*700/);
		expect(html(undefined, '/pace')).toMatch(/<a href="\/pace" aria-current="page">/);
	});

	it('draws the header on the navy variable', () => {
		const rule = /\.site\s*\{([^}]*)\}/.exec(style('./+layout.svelte'))?.[1] ?? '';
		expect(rule).toMatch(/background:\s*var\(--mdt-navy\)/);
	});
});
