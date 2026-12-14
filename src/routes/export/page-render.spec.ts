// The export page's markup as the server renders it, which is the page as it opens (cards #77 and
// #131). Its behaviour on a click, the download and the reset, is checked in WebKit by
// e2e/export.e2e.ts.
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import Page from './+page.svelte';
import { readFileSync } from 'node:fs';
import { EXPORT_PATHS } from '#lib/api.ts';
import { REDIRECT } from '#lib/api-client.ts';

// The page takes no props, because it shows no data.
function rendered() {
	return render(Page);
}

function html(): string {
	return rendered().body;
}

/** The opening tag of the first element that matches, or undefined. */
function tag(body: string, pattern: RegExp): string | undefined {
	return pattern.exec(body)?.[0];
}

/** The options of the export type select: value, whether it is selected, and text. */
function options(body: string) {
	const select = /<select\b[^>]*>([\s\S]*?)<\/select>/.exec(body)?.[1] ?? '';
	return [...select.matchAll(/<option\b([^>]*)>([^<]*)<\/option>/g)].map(
		([, attributes, text]) => ({
			value: /\bvalue="([^"]*)"/.exec(attributes)?.[1],
			selected: /\bselected\b/.test(attributes),
			text: text.trim()
		})
	);
}

/** The page's button, with its text. */
function button(body: string) {
	const match = /<button\b([^>]*)>([^<]*)<\/button>/.exec(body);
	return match === null ? undefined : { attributes: match[1], text: match[2].trim() };
}

describe('the export page', () => {
	it('offers a blank choice, chosen, then the three exports in the order of EXPORT_PATHS', () => {
		expect(options(html())).toEqual([
			{ value: '', selected: true, text: '' },
			{ value: EXPORT_PATHS[0], selected: false, text: 'Flights and PQP activity as JSON' },
			{ value: EXPORT_PATHS[1], selected: false, text: 'Flights as CSV' },
			{ value: EXPORT_PATHS[2], selected: false, text: 'PQP activity as CSV' }
		]);
	});

	it('labels the select Export type', () => {
		const body = html();
		const id = /<select\b[^>]*\bid="([^"]+)"/.exec(body)?.[1];
		expect(id).toBeTruthy();
		expect(body).toMatch(new RegExp(`<label for="${id}"[^>]*>Export type</label>`));
	});

	it('has a Create Export button that is disabled by the attribute and described by a hint', () => {
		const body = html();
		const found = button(body);
		expect(found?.text).toBe('Create Export');
		expect(found?.attributes).toMatch(/\btype="button"/);
		expect(found?.attributes).toMatch(/\bclass="primary\b/);
		expect(found?.attributes).toMatch(/\sdisabled(?:=""|\s|$)/);
		const hint = /\baria-describedby="([^"]+)"/.exec(found?.attributes ?? '')?.[1];
		expect(hint).toBeTruthy();
		expect(body).toMatch(
			new RegExp(`<p id="${hint}"[^>]*>Create Export works once an export type is chosen\\.</p>`)
		);
	});

	it('says how the page works in its first paragraph', () => {
		const first = /<p>([\s\S]*?)<\/p>/.exec(html())?.[1].replace(/\s+/g, ' ');
		expect(first).toBe(
			'Choose a type, then Create Export downloads a file of every saved flight or PQP activity row, as of now.'
		);
	});

	it('has no link, form or error as it opens, because the button downloads and nothing failed', () => {
		const body = html();
		expect(body).not.toContain('<a ');
		expect(body).not.toContain('<form');
		expect(tag(body, /<[^>]*role="alert"[^>]*>/)).toBeUndefined();
	});

	it('has a heading and a title', () => {
		expect(html()).toContain('<h1>Export</h1>');
		expect(rendered().head).toMatch(/<title>Export – [^<]+<\/title>/);
	});
});

describe('the checks above', () => {
	const body = html();

	it('fail on an enabled button, a missing hint or a changed order', () => {
		expect(button(body.replace(/\sdisabled=""/, ''))?.attributes).not.toMatch(
			/\sdisabled(?:=""|\s|$)/
		);
		expect(button(body.replace(/ aria-describedby="[^"]*"/, ''))?.attributes).not.toMatch(
			/aria-describedby/
		);
		const swapped = body.replace(
			/(<option value="[^"]*\/export"[^>]*>[^<]*<\/option>)(<option[^>]*>[^<]*<\/option>)/,
			'$2$1'
		);
		expect(swapped).not.toBe(body);
		expect(options(swapped).map((option) => option.value)).not.toEqual(['', ...EXPORT_PATHS]);
	});

	it('fail when the blank option is not chosen', () => {
		const unchosen = body.replace(/(<option value=""[^>]*?) selected=""/, '$1');
		expect(unchosen).not.toBe(body);
		expect(options(unchosen)[0].selected).toBe(false);
	});
});

/** The options of the page's status read before a download, as its source writes them. */
function statusReadOptions(source: string): string | undefined {
	return /sendRequest\(fetch, resolve\(statusPath\(\)\), \{([\s\S]*?)\n\t*\}\)/.exec(source)?.[1];
}

describe('the status read before a download', () => {
	const source = readFileSync(new URL('./+page.svelte', import.meta.url), 'utf8');

	it('is a GET of the status that follows no redirect and takes nothing from a cache', () => {
		const options = statusReadOptions(source);
		expect(options).toBeDefined();
		expect(options).toMatch(/\bmethod: 'GET',/);
		expect(options).toMatch(/\bredirect: REDIRECT,/);
		expect(REDIRECT).toBe('manual');
		expect(options).toMatch(/\bcache: 'no-store'/);
	});

	it('fails without the cache option or the redirect option', () => {
		expect(statusReadOptions(source.replace(/,\s*cache: 'no-store'/, ''))).not.toMatch(
			/\bcache: 'no-store'/
		);
		expect(statusReadOptions(source.replace(/\s*redirect: REDIRECT,/, ''))).not.toMatch(
			/\bredirect: REDIRECT,/
		);
	});
});
