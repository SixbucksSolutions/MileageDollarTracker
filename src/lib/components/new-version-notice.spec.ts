import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import NewVersionNotice from './NewVersionNotice.svelte';

describe('the new version notice', () => {
	const body = render(NewVersionNotice).body;

	it('is a status that says a newer version is available', () => {
		expect(body).toMatch(/<p[^>]*role="status"/);
		expect(body).toContain('A newer version of this app is available.');
	});

	it('offers a Reload button, and says that unsaved work is lost', () => {
		expect(body).toMatch(/<button[^>]*type="button"[^>]*>Reload<\/button>/);
		expect(body).toContain('discards anything on this page that is not saved');
	});

	it('does not reload by itself', () => {
		expect(body).not.toContain('<meta');
		expect(body).not.toMatch(/http-equiv/i);
	});
});
