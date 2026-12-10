import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { followInFull, VERSION_POLL_INTERVAL_MS } from './new-version.ts';

const target = { willUnload: false, to: { url: new URL('https://app.example.test/flights') } };
const config = readFileSync(new URL('../../vite.config.ts', import.meta.url), 'utf8');

describe('the version poll interval', () => {
	it('is five minutes', () => {
		expect(VERSION_POLL_INTERVAL_MS).toBe(5 * 60 * 1000);
	});

	it('is what vite.config.ts gives SvelteKit as version.pollInterval', () => {
		expect(config).toMatch(/version:\s*\{\s*pollInterval:\s*VERSION_POLL_INTERVAL_MS\s*\}/);
		expect(config).toMatch(
			/import\s*\{\s*VERSION_POLL_INTERVAL_MS\s*\}\s*from\s*'\.\/src\/lib\/new-version\.ts'/
		);
	});

	it('leaves the version name at the default, a timestamp of the build', () => {
		expect(config).not.toMatch(/version:\s*\{[^}]*name\s*:/);
	});
});

describe('following a link once a newer version is out', () => {
	it('loads the page in full', () => {
		const loaded: string[] = [];
		expect(followInFull(true, target, (href) => loaded.push(href))).toBe(true);
		expect(loaded).toEqual(['https://app.example.test/flights']);
	});

	it('leaves a navigation alone while no newer version is known', () => {
		const loaded: string[] = [];
		expect(followInFull(false, target, (href) => loaded.push(href))).toBe(false);
		expect(loaded).toEqual([]);
	});

	it('leaves alone a navigation that already unloads the page', () => {
		const loaded: string[] = [];
		expect(followInFull(true, { ...target, willUnload: true }, (href) => loaded.push(href))).toBe(
			false
		);
		expect(loaded).toEqual([]);
	});

	it('leaves alone a navigation with no target', () => {
		const loaded: string[] = [];
		expect(followInFull(true, { willUnload: false, to: null }, (href) => loaded.push(href))).toBe(
			false
		);
		expect(loaded).toEqual([]);
	});
});
