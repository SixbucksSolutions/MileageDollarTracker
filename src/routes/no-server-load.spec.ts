// No page has a server load, so no page reads D1 except through the API (card #105).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - No `+page.server.ts`, `+page.server.js`, `+layout.server.ts` or `+layout.server.js` MAY exist
//   under `src/routes`. A server load runs in the Worker and could read the database directly, which
//   would put data in the page's own response, and every page's data MUST come through the API
//   after the shell has loaded.
// - The `+server.ts` files, the root redirect and the API's catch-all, are endpoints, not loads, and
//   are not matched here.
import { readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROUTES = join(import.meta.dirname);

const SERVER_LOAD = /(^|\/)\+(page|layout)\.server\.(ts|js)$/;

/** The paths among `paths` that name a server load module. */
export function serverLoads(paths: string[]): string[] {
	return paths.filter((path) => SERVER_LOAD.test(path));
}

/** Every file under `directory`, as a path relative to it with forward slashes. */
function filesUnder(directory: string): string[] {
	return readdirSync(directory, { recursive: true, withFileTypes: true })
		.filter((entry) => entry.isFile())
		.map((entry) => relative(directory, join(entry.parentPath, entry.name)).replaceAll('\\', '/'));
}

describe('the server loads', () => {
	it('are found by the pattern, so that an empty result below means there are none', () => {
		expect(
			serverLoads([
				'+page.server.ts',
				'flights/+page.server.js',
				'flights/[id]/+layout.server.ts',
				'export/+layout.server.js',
				'+page.ts',
				'+server.ts',
				'api/[...rest]/+server.ts',
				'flights/page.server.spec.ts'
			])
		).toEqual([
			'+page.server.ts',
			'flights/+page.server.js',
			'flights/[id]/+layout.server.ts',
			'export/+layout.server.js'
		]);
	});

	it('read this directory, so that the check below can find a file', () => {
		expect(filesUnder(ROUTES)).toEqual(
			expect.arrayContaining(['+layout.ts', 'flights/+page.ts', 'export/+page.svelte'])
		);
	});

	it('do not exist under src/routes, so no page reads the database except through the API', () => {
		expect(serverLoads(filesUnder(ROUTES))).toEqual([]);
	});
});
