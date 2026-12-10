import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
	onBeforeNavigate,
	VERSION_POLL_INTERVAL_MS,
	type BeforeNavigation
} from './new-version.ts';

// A line comment is dropped first, so that a commented-out setting does not satisfy a check.
const config = readFileSync(new URL('../../vite.config.ts', import.meta.url), 'utf8').replace(
	/^\s*\/\/.*$/gm,
	''
);
const layout = readFileSync(new URL('../routes/+layout.svelte', import.meta.url), 'utf8');
const notice = readFileSync(
	new URL('./components/NewVersionNotice.svelte', import.meta.url),
	'utf8'
);

function version(source: string): string {
	return /version:\s*\{([^}]*)\}/.exec(source)?.[1] ?? '';
}

describe('the version poll interval', () => {
	it('is five minutes', () => {
		expect(VERSION_POLL_INTERVAL_MS).toBe(5 * 60 * 1000);
	});

	it('is what vite.config.ts gives SvelteKit as version.pollInterval', () => {
		expect(version(config)).toMatch(/\bpollInterval:\s*VERSION_POLL_INTERVAL_MS\b/);
		expect(config).toMatch(
			/import\s*\{\s*VERSION_POLL_INTERVAL_MS\s*\}\s*from\s*'\.\/src\/lib\/new-version\.ts'/
		);
	});

	it('leaves the version name at the default, a timestamp of the build', () => {
		expect(version(config)).not.toBe('');
		expect(version(config)).not.toMatch(/\bname\s*:/);
	});
});

describe('the layout wiring', () => {
	it('registers onBeforeNavigate, with SvelteKit updated state, as the beforeNavigate callback', () => {
		expect(layout).toMatch(
			/beforeNavigate\(\s*onBeforeNavigate\(\s*\(\)\s*=>\s*updated\.current,\s*\(href\)\s*=>\s*\{\s*location\.href\s*=\s*href;\s*\}\s*\)\s*\)/
		);
	});

	it('gives the notice the updated state', () => {
		expect(layout).toMatch(/<NewVersionNotice\s+show=\{updated\.current\}\s*\/>/);
	});

	it('reloads the page only from the notice button', () => {
		// The script's comment names location.reload, so only the code after it counts.
		const code = notice.replace(/\/\/.*$/gm, '');
		expect([...code.matchAll(/location\.reload/g)]).toHaveLength(1);
		expect(code).toMatch(/<button[^>]*onclick=\{\(\)\s*=>\s*location\.reload\(\)\}/);
		expect(layout).not.toContain('location.reload');
	});
});

describe('the beforeNavigate callback', () => {
	const url = new URL('https://app.example.test/flights');

	function run(isUpdated: boolean, navigation: Partial<BeforeNavigation>) {
		const loaded: string[] = [];
		let cancelled = 0;
		onBeforeNavigate(
			() => isUpdated,
			(href) => loaded.push(href)
		)({
			type: 'link',
			willUnload: false,
			to: { url },
			cancel: () => {
				cancelled += 1;
			},
			...navigation
		});
		return { loaded, cancelled };
	}

	it('loads the target in full and cancels SvelteKit navigation for a link', () => {
		expect(run(true, { type: 'link' })).toEqual({ loaded: [url.href], cancelled: 1 });
	});

	it('loads the target in full and cancels SvelteKit navigation for a goto', () => {
		expect(run(true, { type: 'goto' })).toEqual({ loaded: [url.href], cancelled: 1 });
	});

	it('loads the target in full without cancelling a back or forward move', () => {
		expect(run(true, { type: 'popstate' })).toEqual({ loaded: [url.href], cancelled: 0 });
	});

	it('does nothing while no newer version is known', () => {
		expect(run(false, {})).toEqual({ loaded: [], cancelled: 0 });
	});

	it('does nothing to a navigation that already unloads the page', () => {
		expect(run(true, { type: 'leave', willUnload: true })).toEqual({ loaded: [], cancelled: 0 });
	});

	it('does nothing to a navigation with no target', () => {
		expect(run(true, { to: null })).toEqual({ loaded: [], cancelled: 0 });
	});

	it('reads the updated state each time it runs, not when it is made', () => {
		let updated = false;
		const loaded: string[] = [];
		const callback = onBeforeNavigate(
			() => updated,
			(href) => loaded.push(href)
		);
		const navigation = { type: 'link', willUnload: false, to: { url }, cancel: () => {} };
		callback(navigation);
		updated = true;
		callback(navigation);
		expect(loaded).toEqual([url.href]);
	});
});
