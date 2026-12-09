import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import AirportInput from './AirportInput.svelte';

type Props = {
	id?: string;
	name?: string;
	label?: string;
	value?: string;
	required?: boolean;
	error?: string;
	hint?: string;
};

function html(extra: Props = {}): string {
	const props = { id: 'origin', name: 'origin', label: 'Origin airport', ...extra };
	const body = render(AirportInput, { props }).body;
	// Drop the scoped-style class Svelte adds, so that the patterns below read the markup written.
	return body.replace(/ class="svelte-[a-z0-9]+"/g, '').replace(/ svelte-[a-z0-9]+"/g, '"');
}

function input(body: string): string {
	return /<input\b[^>]*>/.exec(body)?.[0] ?? '';
}

function attribute(tag: string, name: string): string | undefined {
	return new RegExp('\\s' + name + '(?:="([^"]*)")?(?=[\\s/>])').exec(tag)?.[1];
}

describe('the airport input, as the server renders it', () => {
	it('labels the input, so that the label names the field', () => {
		const body = html();
		expect(body).toMatch(/<label for="origin">Origin airport<\/label>/);
		expect(attribute(input(body), 'id')).toBe('origin');
		expect(attribute(input(body), 'name')).toBe('origin');
	});

	it('is an ARIA combobox that controls a listbox, closed until the person types', () => {
		const body = html();
		const tag = input(body);
		expect(attribute(tag, 'role')).toBe('combobox');
		expect(attribute(tag, 'aria-autocomplete')).toBe('list');
		expect(attribute(tag, 'aria-expanded')).toBe('false');
		expect(attribute(tag, 'aria-activedescendant')).toBeUndefined();
		const listId = attribute(tag, 'aria-controls');
		expect(listId).toBe('origin-listbox');
		const list = new RegExp(`<ul\\b[^>]*id="${listId}"[^>]*>`).exec(body)?.[0] ?? '';
		expect(list).toContain('role="listbox"');
		expect(list).toContain('hidden');
		expect(list).toContain('aria-label="Origin airport suggestions"');
		expect(body).not.toContain('role="option"');
	});

	it('announces how many airports match, in a polite status that starts empty', () => {
		expect(html()).toMatch(/<div id="origin-status" class="visually-hidden" role="status"><\/div>/);
	});

	it('keeps the field to three letters, A to Z, for a browser with no script too', () => {
		const tag = input(html());
		expect(attribute(tag, 'type')).toBe('text');
		expect(attribute(tag, 'maxlength')).toBe('3');
		expect(attribute(tag, 'pattern')).toBe('[A-Za-z]{3}');
		expect(() => new RegExp(`^(?:${attribute(tag, 'pattern')})$`, 'v')).not.toThrow();
		expect(attribute(tag, 'autocomplete')).toBe('off');
		expect(attribute(tag, 'autocapitalize')).toBe('characters');
		expect(attribute(tag, 'spellcheck')).toBe('false');
		expect(attribute(tag, 'title')).toMatch(/^[A-Z].*\.$/);
		expect(tag).not.toContain('type="search"');
	});

	it('shows a code that is already there as it is, with no list', () => {
		const body = html({ value: 'SFO' });
		expect(attribute(input(body), 'value')).toBe('SFO');
		expect(attribute(input(body), 'aria-expanded')).toBe('false');
		expect(body).not.toContain('role="option"');
	});

	it('does not mark the field required or invalid unless asked', () => {
		const tag = input(html());
		expect(attribute(tag, 'required')).toBeUndefined();
		expect(attribute(tag, 'aria-invalid')).toBeUndefined();
		expect(attribute(tag, 'aria-describedby')).toBeUndefined();
	});

	it('passes required through', () => {
		expect(attribute(input(html({ required: true })), 'required')).toBeDefined();
	});

	it('shows an error beside the field, marks it invalid and describes the field by it', () => {
		const body = html({ error: 'Enter a three-letter airport code, such as AAA.' });
		const tag = input(body);
		expect(attribute(tag, 'aria-invalid')).toBe('true');
		expect(attribute(tag, 'aria-describedby')).toBe('origin-error');
		expect(body).toContain(
			'<small id="origin-error" class="error">Enter a three-letter airport code, such as AAA.</small>'
		);
	});

	it('describes the field by its hint and its error, in that order', () => {
		const body = html({ hint: 'Three letters.', error: 'Wrong.' });
		expect(attribute(input(body), 'aria-describedby')).toBe('origin-hint origin-error');
		expect(body).toContain('<small id="origin-hint" class="hint">Three letters.</small>');
	});

	it('draws the code in capitals without changing the value', () => {
		const source = readFileSync(new URL('./AirportInput.svelte', import.meta.url), 'utf8');
		expect(source).toMatch(/\.code\s*\{[^}]*text-transform:\s*uppercase;/);
	});
});

describe('the airport input’s wiring, read from its source', () => {
	const source = readFileSync(new URL('./AirportInput.svelte', import.meta.url), 'utf8');

	it('keeps the A to Z filter, through the action', () => {
		expect(source).toContain("use:allowCharacters={'letters'}");
	});

	it('stops a pointer press on a suggestion from moving focus, so that the blur does not close the list first', () => {
		expect(source).toMatch(/onpointerdown=\{press\}/);
		expect(source).toMatch(/onmousedown=\{keepFocus\}/);
		expect(source).toMatch(
			/function keepFocus\(event: Event\): void \{\s*event\.preventDefault\(\);/
		);
	});

	it('hears the end of a press on the window, in the capture phase, and not on a suggestion', () => {
		expect(source).toMatch(/window\.addEventListener\('pointerup', end, true\)/);
		expect(source).toMatch(/window\.addEventListener\('pointercancel', end, true\)/);
		expect(source).toMatch(/window\.removeEventListener\('pointerup', end, true\)/);
		expect(source).toMatch(/window\.removeEventListener\('pointercancel', end, true\)/);
		expect(source).not.toContain('onpointerup=');
		expect(source).not.toContain('onpointercancel=');
		// The listeners are removed when the component is destroyed.
		expect(source).toMatch(/\$effect\(\(\) => \(\) => stopListening\?\.\(\)\)/);
	});

	it('searches whether or not the list is open, so that an arrow key can open it', () => {
		expect(source).toMatch(/const matches = \$derived\(searchAirports\(value\)\);/);
		expect(source).toMatch(/\{#if expanded\}\s*\{#each matches/);
	});

	it('lets the list scroll rather than run under the iOS keyboard', () => {
		expect(source).toMatch(/ul \{[^}]*max-height:\s*50vh;[^}]*overflow-y:\s*auto;/);
	});

	it('chooses on click, which a tap makes, and gives a suggestion a pointer cursor for iOS', () => {
		expect(source).toMatch(/onclick=\{\(\) => choose\(index\)\}/);
		expect(source).toMatch(/li \{[^}]*cursor:\s*pointer;/);
	});

	it('makes each suggestion at least 44 pixels tall', () => {
		expect(source).toMatch(/li \{[^}]*min-height:\s*2\.75rem;/);
	});

	it('sets a font size of 16 pixels on the input, so that iOS does not zoom on focus', () => {
		expect(source).toMatch(/input \{[^}]*font-size:\s*1rem;/);
	});
});

describe('where the airport input is imported', () => {
	function files(dir: string): string[] {
		return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
			const path = join(dir, entry.name);
			return entry.isDirectory() ? files(path) : [path];
		});
	}

	it('is not imported from a layout, so that only the routes that use it carry the airport table', () => {
		const layouts = files(new URL('../../routes', import.meta.url).pathname).filter((path) =>
			/\+layout[^/]*$/.test(path)
		);
		expect(layouts.length).toBeGreaterThan(0);
		for (const path of layouts) {
			expect(readFileSync(path, 'utf8'), path).not.toMatch(/AirportInput|airports(-data)?\.ts/);
		}
	});
});
