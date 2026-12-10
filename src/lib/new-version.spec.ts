import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createGuard } from './flight-client.ts';
import {
	forgetFullLoad,
	holdIfLeaving,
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

describe('the save handlers', () => {
	// A goto, then the hold, with only comments between them.
	const holds = /await goto\(.*\);\s*(?:\/\/.*\s*)*await holdIfLeaving\(\);/;
	const files = [
		'./components/FlightForm.svelte',
		'./components/ActivityForm.svelte',
		'../routes/flights/import/+page.svelte'
	];

	it.each(files)('wait on holdIfLeaving after the goto in %s', (file) => {
		const source = readFileSync(new URL(file, import.meta.url), 'utf8');
		expect(source).toMatch(holds);
		expect(source).toMatch(/import\s*\{\s*holdIfLeaving\s*\}\s*from\s*'#lib\/new-version\.ts'/);
	});

	it('is a pattern that fails on a handler without the hold', () => {
		const without = "onSaved: async () => {\n\tawait goto(resolve('/flights'));\n}";
		const bare = "onSaved: () => goto(resolve('/flights'), { invalidateAll: true })";
		const wrongOrder = "await holdIfLeaving();\nawait goto(resolve('/flights'));";
		const commented = "await goto(resolve('/flights'));\n// A note.\nawait holdIfLeaving();";
		expect(holds.test(without)).toBe(false);
		expect(holds.test(bare)).toBe(false);
		expect(holds.test(wrongOrder)).toBe(false);
		expect(holds.test(commented)).toBe(true);
	});
});

describe('the beforeNavigate callback', () => {
	const url = new URL('https://app.example.test/flights');
	const target = new URL('https://app.example.test/activity');

	afterEach(forgetFullLoad);

	function run(isUpdated: boolean, navigation: Partial<BeforeNavigation>) {
		const loaded: string[] = [];
		let cancelled = 0;
		onBeforeNavigate(
			() => isUpdated,
			(href) => loaded.push(href)
		)({
			type: 'link',
			willUnload: false,
			from: { url },
			to: { url: target },
			cancel: () => {
				cancelled += 1;
			},
			...navigation
		});
		return { loaded, cancelled };
	}

	it('loads the target in full and cancels SvelteKit navigation for a link', () => {
		expect(run(true, { type: 'link' })).toEqual({ loaded: [target.href], cancelled: 1 });
	});

	it('loads the target in full and cancels SvelteKit navigation for a goto', () => {
		expect(run(true, { type: 'goto' })).toEqual({ loaded: [target.href], cancelled: 1 });
	});

	it('loads the target in full without cancelling a back or forward move', () => {
		expect(run(true, { type: 'popstate' })).toEqual({ loaded: [target.href], cancelled: 0 });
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

	it('does nothing to a move to a fragment of the current page', () => {
		const to = { url: new URL('https://app.example.test/flights#x') };
		expect(run(true, { type: 'goto', to })).toEqual({ loaded: [], cancelled: 0 });
		expect(run(true, { type: 'link', to })).toEqual({ loaded: [], cancelled: 0 });
	});

	it('does nothing to a move to an empty fragment of the current page', () => {
		const to = { url: new URL('https://app.example.test/flights#') };
		expect(to.url.href).toContain('#');
		expect(run(true, { type: 'goto', to })).toEqual({ loaded: [], cancelled: 0 });
	});

	it('loads a page in full when only the fragment is left off or the page differs', () => {
		const from = { url: new URL('https://app.example.test/flights#x') };
		expect(run(true, { from, to: { url } }).loaded).toEqual([url.href]);
		const other = new URL('https://app.example.test/activity#x');
		expect(run(true, { to: { url: other } }).loaded).toEqual([other.href]);
	});

	it('reads the updated state each time it runs, not when it is made', () => {
		let updated = false;
		const loaded: string[] = [];
		const callback = onBeforeNavigate(
			() => updated,
			(href) => loaded.push(href)
		);
		const navigation = {
			type: 'link',
			willUnload: false,
			from: { url },
			to: { url: target },
			cancel: () => {}
		};
		callback(navigation);
		updated = true;
		callback(navigation);
		expect(loaded).toEqual([target.href]);
	});
});

describe('holding a save while a full load is in flight', () => {
	const url = new URL('https://app.example.test/flights');
	const navigation: BeforeNavigation = {
		type: 'goto',
		willUnload: false,
		from: { url },
		to: { url: new URL('https://app.example.test/activity') },
		cancel: () => {}
	};
	const pause = () => new Promise<string>((resolve) => setTimeout(() => resolve('waiting'), 20));

	afterEach(forgetFullLoad);

	it('resolves at once when no full load has started', async () => {
		expect(await Promise.race([holdIfLeaving().then(() => 'resolved'), pause()])).toBe('resolved');
	});

	it('never resolves once a full load has started', async () => {
		onBeforeNavigate(
			() => true,
			() => {}
		)(navigation);
		expect(await Promise.race([holdIfLeaving().then(() => 'resolved'), pause()])).toBe('waiting');
	});

	it('does not start the hold for a navigation that was left alone', async () => {
		onBeforeNavigate(
			() => false,
			() => {}
		)(navigation);
		expect(await Promise.race([holdIfLeaving().then(() => 'resolved'), pause()])).toBe('resolved');
	});

	it('keeps a guard busy after a save when a full load has started, so a second click is ignored', async () => {
		const changes: boolean[] = [];
		const guard = createGuard((busy) => changes.push(busy));
		// What the forms' onSaved does: the goto resolves as the navigation is cancelled, then it holds.
		const onSaved = async () => {
			onBeforeNavigate(
				() => true,
				() => {}
			)(navigation);
			await Promise.resolve();
			await holdIfLeaving();
		};
		void guard.run(onSaved);
		await pause();
		expect(guard.busy).toBe(true);
		expect(await guard.run(() => Promise.resolve('second'))).toEqual({ ran: false });
		expect(changes).toEqual([true]);
	});

	it('lets a guard finish after a save when no full load has started', async () => {
		const guard = createGuard();
		const result = await guard.run(async () => {
			await holdIfLeaving();
			return 'done';
		});
		expect(result).toEqual({ ran: true, value: 'done' });
		expect(guard.busy).toBe(false);
	});
});
