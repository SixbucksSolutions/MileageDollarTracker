import { describe, expect, it } from 'vitest';
import { load, ssr, prerender } from './+layout.ts';

// The source of every route module that can set a page option, read as text, so that no server
// module is imported to check it.
const sources = import.meta.glob<string>('/src/routes/**/+{page,layout,server}*.{ts,js}', {
	query: '?raw',
	import: 'default',
	eager: true
});

/** Runs the root layout's load with the server data SvelteKit would pass it. */
function callLoad(data: unknown): unknown {
	return load({ data } as unknown as Parameters<typeof load>[0]);
}

// A module's `prerender` setting, declared with `const`, `let` or `var` and with or without a type,
// with its value in the first group.
const PRERENDER = /export\s+(?:const|let|var)\s+prerender\b\s*(?::[^=]*)?=\s*([^;\n]+)/g;

// A module's `ssr` setting, declared with `const`, `let` or `var`.
const SSR = /export\s+(?:const|let|var)\s+ssr\b/;

describe('the root layout', () => {
	it('turns server-side rendering off for every page', () => {
		expect(ssr).toBe(false);
	});

	it('prerenders nothing', () => {
		expect(prerender).toBe(false);
	});

	it("passes the server's data on unchanged", async () => {
		const data = { schema: { ok: true, version: 6 }, backup: { status: 'none' } };
		expect(await callLoad(data)).toBe(data);
	});

	it("gives the footer unknown values when the server's data did not arrive", async () => {
		const fallback = {
			schema: { ok: false, message: 'The page did not load.' },
			backup: { status: 'unknown' }
		};
		expect(await callLoad(null)).toEqual(fallback);
		expect(await callLoad(undefined)).toEqual(fallback);
	});
});

describe('the route modules', () => {
	it('include the root layout and the pages, so that the checks below read them', () => {
		expect(Object.keys(sources)).toEqual(
			expect.arrayContaining(['/src/routes/+layout.ts', '/src/routes/flights/+page.server.ts'])
		);
	});

	it('never set prerender to anything but false', () => {
		const values = (source: string) =>
			[...source.matchAll(PRERENDER)].map((match) => match[1]?.trim());
		// The pattern finds a setting of each kind, so that an empty result below means none is set.
		expect(values('export const prerender = true;')).toEqual(['true']);
		expect(values("export const prerender = 'auto';")).toEqual(["'auto'"]);
		expect(values('export const prerender: boolean = true;')).toEqual(['true']);
		expect(values('export let prerender = true;')).toEqual(['true']);
		expect(values('export var prerender = true')).toEqual(['true']);
		expect(values(sources['/src/routes/+layout.ts'] ?? '')).toEqual(['false']);
		const offending = Object.entries(sources)
			.filter(([, source]) => values(source).some((value) => value !== 'false'))
			.map(([path]) => path);
		expect(offending).toEqual([]);
	});

	it('never turn server-side rendering back on', () => {
		// The pattern finds a setting of each kind, so that the list below holds every module that sets it.
		expect(SSR.test('export const ssr = true;')).toBe(true);
		expect(SSR.test('export let ssr = true')).toBe(true);
		expect(SSR.test('export var ssr: boolean = true;')).toBe(true);
		const setters = Object.entries(sources)
			.filter(([, source]) => SSR.test(source))
			.map(([path]) => path);
		expect(setters).toEqual(['/src/routes/+layout.ts']);
	});
});
