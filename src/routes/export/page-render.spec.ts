import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import Page from './+page.svelte';
import { EXPORT_PATHS } from '#lib/api.ts';

// The page takes no props, because it shows no data.
function rendered() {
	return render(Page);
}

function html(): string {
	return rendered().body;
}

/** Each link of the page: its address, whether it has `download`, and its text. */
function links(body: string) {
	return [...body.matchAll(/<a\b([^>]*)>([^<]*)<\/a>/g)].map(([, attributes, text]) => ({
		href: /href="([^"]*)"/.exec(attributes)?.[1],
		download: /\bdownload\b/.test(attributes),
		text: text.trim()
	}));
}

describe('the export page', () => {
	it('links to each of the three export files, in the order of EXPORT_PATHS, as downloads', () => {
		expect(links(html())).toEqual([
			{ href: EXPORT_PATHS[0], download: true, text: 'Flights and PQP activity as JSON' },
			{ href: EXPORT_PATHS[1], download: true, text: 'Flights as CSV' },
			{ href: EXPORT_PATHS[2], download: true, text: 'PQP activity as CSV' }
		]);
	});

	it('has a heading and a title, and no form or button, because it only links', () => {
		const body = html();
		expect(body).toContain('<h1>Export</h1>');
		expect(rendered().head).toMatch(/<title>Export – [^<]+<\/title>/);
		expect(body).not.toContain('<form');
		expect(body).not.toContain('<button');
	});
});
