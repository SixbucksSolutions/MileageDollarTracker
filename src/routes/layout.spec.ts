import { describe, expect, it, vi } from 'vitest';
import { statusPath } from '#lib/api.ts';
import { FOOTER_UNAVAILABLE } from '#lib/footer-status.ts';
import { load, ssr, prerender } from './+layout.ts';

// The source of every route module that can set a page option, read as text, so that no server
// module is imported to check it.
const sources = import.meta.glob<string>('/src/routes/**/+{page,layout,server}*.{ts,js}', {
	query: '?raw',
	import: 'default',
	eager: true
});

type FakeFetch = (input: string, init?: RequestInit) => Response | Promise<Response>;

/** Runs the root layout's load with a fake `fetch` in place of SvelteKit's, and returns the paths it read. */
async function callLoad(fake: FakeFetch): Promise<{ data: unknown; paths: string[] }> {
	const paths: string[] = [];
	const fetch: FakeFetch = (input, init) => {
		paths.push(input);
		return Promise.resolve().then(() => fake(input, init));
	};
	const data = await load({ fetch } as unknown as Parameters<typeof load>[0]);
	return { data, paths };
}

const json = (body: unknown, init: ResponseInit = {}) =>
	new Response(JSON.stringify(body), {
		status: 200,
		headers: { 'content-type': 'application/json' },
		...init
	});

/** A status read's JSON, with fictional values. */
const status = (latestBackup: unknown, schemaVersion: unknown = 7) => ({
	schemaVersion,
	asOf: '2099-01-02T00:00:00.000Z',
	latestBackup
});

/** The footer data of a status read that answers with `body`. */
async function footerOf(body: unknown): Promise<unknown> {
	return (await callLoad(() => json(body))).data;
}

/** Runs a load whose read fails, with the console's error log silenced. */
async function failedFooter(fake: FakeFetch): Promise<unknown> {
	const log = vi.spyOn(console, 'error').mockImplementation(() => {});
	try {
		return (await callLoad(fake)).data;
	} finally {
		log.mockRestore();
	}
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

	it('reads the status read, and only it, with the fetch SvelteKit gave it', async () => {
		const { paths } = await callLoad(() => json(status({ state: 'none', takenAt: null })));
		expect(paths).toEqual([statusPath()]);
	});

	it('gives the footer the schema version, and none when there is no backup', async () => {
		expect(await footerOf(status({ state: 'none', takenAt: null }))).toEqual({
			schema: { ok: true, version: 7 },
			backup: { status: 'none' }
		});
	});

	it('gives the footer unknown when the backups could not be read', async () => {
		expect(await footerOf(status({ state: 'unknown', takenAt: null }))).toEqual({
			schema: { ok: true, version: 7 },
			backup: { status: 'unknown' }
		});
	});

	it("gives the footer the backup's UTC date, from takenAt, for each state that has one", async () => {
		for (const state of ['current', 'stale', 'future'] as const) {
			expect(await footerOf(status({ state, takenAt: '2099-01-01T23:59:59Z' }))).toEqual({
				schema: { ok: true, version: 7 },
				backup: { status: 'found', date: '2099-01-01', state }
			});
		}
	});

	it('says the schema version could not be read, and keeps the backup, when schemaVersion is null', async () => {
		expect(
			await footerOf(status({ state: 'current', takenAt: '2099-01-01T09:17:00Z' }, null))
		).toEqual({
			schema: { ok: false, message: 'The server could not read it.' },
			backup: { status: 'found', date: '2099-01-01', state: 'current' }
		});
	});

	it('gives the footer unavailable values, and does not throw, when the status read fails', async () => {
		const failures: Record<string, FakeFetch> = {
			'a network failure': () => {
				throw new TypeError('Failed to fetch');
			},
			'a 500': () => json({}, { status: 500 }),
			'a 401': () => json({}, { status: 401 }),
			'a 404': () => json({}, { status: 404 }),
			'a redirect that was not followed': () => {
				const response = new Response(null, { status: 200 });
				Object.defineProperty(response, 'type', { value: 'opaqueredirect' });
				return response;
			},
			'a 200 that is not JSON': () =>
				new Response('<html></html>', { status: 200, headers: { 'content-type': 'text/html' } }),
			'a 200 of JSON that does not parse': () =>
				new Response('{', { status: 200, headers: { 'content-type': 'application/json' } }),
			'JSON that is not the status read': () => json({ schemaVersion: 'seven' }),
			'a state the contract does not have': () =>
				json(status({ state: 'sideways', takenAt: null })),
			'a state with a date and no takenAt': () => json(status({ state: 'current', takenAt: null })),
			'a takenAt that is not a time': () =>
				json(status({ state: 'current', takenAt: 'yesterday' })),
			'a null body': () => json(null)
		};
		for (const [name, fake] of Object.entries(failures)) {
			expect(await failedFooter(fake), name).toEqual(FOOTER_UNAVAILABLE);
		}
	});

	it('words an unavailable footer as the card says', () => {
		expect(FOOTER_UNAVAILABLE).toEqual({
			schema: {
				ok: false,
				message: "The app's status could not be read. Reload the page to try again."
			},
			backup: { status: 'unknown' }
		});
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
