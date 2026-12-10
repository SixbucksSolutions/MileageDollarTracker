import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import NewVersionNotice from './NewVersionNotice.svelte';

describe('the new version notice', () => {
	const shown = render(NewVersionNotice, { props: { show: true } }).body;

	it('is a status that says a newer version is available', () => {
		expect(shown).toMatch(/<p[^>]*role="status"/);
		expect(shown).toContain('A newer version of this app is available.');
	});

	it('offers a Reload button, and says that unsaved work is lost', () => {
		expect(shown).toMatch(/<button[^>]*type="button"[^>]*>Reload<\/button>/);
		expect(shown).toContain('discards anything on this page that is not saved');
	});

	it('does not reload by itself', () => {
		expect(shown).not.toContain('<meta');
		expect(shown).not.toMatch(/http-equiv/i);
	});

	it('shows nothing while show is false', () => {
		const hidden = render(NewVersionNotice, { props: { show: false } }).body;
		expect(hidden).not.toContain('role="status"');
		expect(hidden).not.toContain('Reload');
	});
});
