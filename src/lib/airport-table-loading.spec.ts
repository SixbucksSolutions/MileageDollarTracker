// Guards that the flight list does not load the airport table, which is large. The list page and
// everything it imports statically MUST NOT reach `airports.ts`. A source check, because a build
// is too slow for a unit test; the README says to confirm it in the build output as well.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(import.meta.dirname, '../..');

/** The files a file imports with a static, non-type `import` or `export ... from`. */
function staticImports(file: string): string[] {
	const text = readFileSync(file, 'utf8');
	const found: string[] = [];
	// A side-effect import has no `from`, so it is matched on its own.
	const pattern =
		/^\s*(?:import|export)\s+(?:(type\s+)?[^;'"]*?\s+from\s+|)(?:'([^']+)'|"([^"]+)")/gms;
	for (const [, typeOnly, single, double] of text.matchAll(pattern)) {
		if (typeOnly) continue;
		const spec = single ?? double;
		const path = spec.startsWith('#lib/')
			? resolve(ROOT, 'src/lib', spec.slice('#lib/'.length))
			: spec.startsWith('.')
				? resolve(dirname(file), spec)
				: null;
		if (path && existsSync(path)) found.push(path);
	}
	return found;
}

/** Every file reached from `start` by static imports within the project. */
function reach(start: string): Set<string> {
	const seen = new Set<string>();
	const todo = [start];
	while (todo.length > 0) {
		const file = todo.pop() as string;
		if (seen.has(file)) continue;
		seen.add(file);
		if (/\.(ts|svelte)$/.test(file)) todo.push(...staticImports(file));
	}
	return seen;
}

describe('the flight list', () => {
	it('reaches airports.ts from the form pages, so this check can find it', () => {
		const reached = reach(resolve(ROOT, 'src/routes/flights/new/+page.svelte'));
		expect(reached.has(resolve(ROOT, 'src/lib/airports.ts'))).toBe(true);
	});

	it('does not reach airports.ts or the airport table', () => {
		const reached = reach(resolve(ROOT, 'src/routes/flights/+page.svelte'));
		expect(reached.has(resolve(ROOT, 'src/lib/airports.ts'))).toBe(false);
		expect(reached.has(resolve(ROOT, 'src/lib/airports-data.ts'))).toBe(false);
	});

	it('does not reach it from the page’s load or the flight reads either', () => {
		for (const file of ['src/routes/flights/+page.ts', 'src/lib/flight-reads.ts']) {
			const reached = reach(resolve(ROOT, file));
			expect(reached.has(resolve(ROOT, 'src/lib/api-client.ts'))).toBe(true);
			expect(reached.has(resolve(ROOT, 'src/lib/airports.ts'))).toBe(false);
			expect(reached.has(resolve(ROOT, 'src/lib/airports-data.ts'))).toBe(false);
			const server = resolve(ROOT, 'src/lib/server') + '/';
			expect([...reached].filter((path) => path.startsWith(server))).toEqual([]);
		}
	});
});

describe('the PQP activity pages', () => {
	const pages = [
		'src/routes/activity/+page.svelte',
		'src/routes/activity/new/+page.svelte',
		'src/routes/activity/[id]/+page.svelte'
	];

	it('reach the activity form, so this check follows the pages’ imports', () => {
		const reached = reach(resolve(ROOT, 'src/routes/activity/new/+page.svelte'));
		expect(reached.has(resolve(ROOT, 'src/lib/components/ActivityForm.svelte'))).toBe(true);
		expect(reached.has(resolve(ROOT, 'src/lib/activity-form.ts'))).toBe(true);
	});

	it.each(pages)('do not reach airports.ts or the airport table from %s', (page) => {
		const reached = reach(resolve(ROOT, page));
		expect(reached.has(resolve(ROOT, 'src/lib/airports.ts'))).toBe(false);
		expect(reached.has(resolve(ROOT, 'src/lib/airports-data.ts'))).toBe(false);
	});

	it('do not reach the flight form or the flight rules, which import the table', () => {
		for (const page of pages) {
			const reached = reach(resolve(ROOT, page));
			expect(reached.has(resolve(ROOT, 'src/lib/flight-form.ts'))).toBe(false);
			expect(reached.has(resolve(ROOT, 'src/lib/flight-rules.ts'))).toBe(false);
		}
	});

	it('do not reach it from the pages’ loads or the activity reads either', () => {
		const loads = [
			'src/routes/activity/+page.ts',
			'src/routes/activity/[id]/+page.ts',
			'src/routes/activity/new/+page.ts',
			'src/lib/activity-reads.ts'
		];
		const server = resolve(ROOT, 'src/lib/server') + '/';
		for (const file of loads) {
			const reached = reach(resolve(ROOT, file));
			// The two loads that read, and the reads they use, go through the shared read.
			if (!file.endsWith('new/+page.ts')) {
				expect(reached.has(resolve(ROOT, 'src/lib/api-client.ts'))).toBe(true);
			}
			expect(reached.has(resolve(ROOT, 'src/lib/airports.ts'))).toBe(false);
			expect(reached.has(resolve(ROOT, 'src/lib/airports-data.ts'))).toBe(false);
			expect([...reached].filter((path) => path.startsWith(server))).toEqual([]);
		}
	});
});

describe('the PQP activity rules', () => {
	it('do not reach airports.ts, so that a page that checks an activity row does not load it', () => {
		const reached = reach(resolve(ROOT, 'src/lib/pqp-activity-rules.ts'));
		expect(reached.has(resolve(ROOT, 'src/lib/calendar-date.ts'))).toBe(true);
		expect(reached.has(resolve(ROOT, 'src/lib/airports.ts'))).toBe(false);
	});
});

describe('the PQP activity body reader', () => {
	it('reaches the rules, so this check follows its imports', () => {
		const reached = reach(resolve(ROOT, 'src/lib/pqp-activity-json.ts'));
		expect(reached.has(resolve(ROOT, 'src/lib/pqp-activity-rules.ts'))).toBe(true);
	});

	it('finds a file under src/lib/server/ when one is imported, so the check below can fail', () => {
		const reached = reach(resolve(ROOT, 'src/lib/server/pqp-activity-id.ts'));
		expect(reached.has(resolve(ROOT, 'src/lib/server/flight-id.ts'))).toBe(true);
	});

	it('does not reach airports.ts or anything under src/lib/server/, so a page can import it', () => {
		const reached = reach(resolve(ROOT, 'src/lib/pqp-activity-json.ts'));
		expect(reached.has(resolve(ROOT, 'src/lib/airports.ts'))).toBe(false);
		expect(reached.has(resolve(ROOT, 'src/lib/airports-data.ts'))).toBe(false);
		const server = resolve(ROOT, 'src/lib/server') + '/';
		expect([...reached].filter((file) => file.startsWith(server))).toEqual([]);
	});
});

describe('the pace page', () => {
	it('does not reach airports.ts or the airport table from the page or its wording', () => {
		for (const file of ['src/routes/pace/+page.svelte', 'src/lib/pace-display.ts']) {
			const reached = reach(resolve(ROOT, file));
			expect(reached.has(resolve(ROOT, 'src/lib/activity-display.ts'))).toBe(true);
			expect(reached.has(resolve(ROOT, 'src/lib/airports.ts'))).toBe(false);
			expect(reached.has(resolve(ROOT, 'src/lib/airports-data.ts'))).toBe(false);
		}
	});

	it('does not reach the flight form or the flight rules, which import the table', () => {
		const reached = reach(resolve(ROOT, 'src/routes/pace/+page.svelte'));
		expect(reached.has(resolve(ROOT, 'src/lib/flight-form.ts'))).toBe(false);
		expect(reached.has(resolve(ROOT, 'src/lib/flight-rules.ts'))).toBe(false);
	});

	it('reaches the shared read and the read module from the page’s load, so this check can find them', () => {
		const reached = reach(resolve(ROOT, 'src/routes/pace/+page.ts'));
		expect(reached.has(resolve(ROOT, 'src/lib/api-client.ts'))).toBe(true);
		expect(reached.has(resolve(ROOT, 'src/lib/years-reads.ts'))).toBe(true);
	});

	it('does not reach it from the page’s load or its read module either', () => {
		for (const file of ['src/routes/pace/+page.ts', 'src/lib/years-reads.ts']) {
			const reached = reach(resolve(ROOT, file));
			expect(reached.has(resolve(ROOT, 'src/lib/airports.ts'))).toBe(false);
			expect(reached.has(resolve(ROOT, 'src/lib/airports-data.ts'))).toBe(false);
		}
	});

	it('imports nothing under src/lib/server/ into the page’s load', () => {
		const reached = reach(resolve(ROOT, 'src/routes/pace/+page.ts'));
		const server = resolve(ROOT, 'src/lib/server') + '/';
		expect([...reached].filter((file) => file.startsWith(server))).toEqual([]);
	});

	it('imports nothing under src/lib/server/ into the page', () => {
		const reached = reach(resolve(ROOT, 'src/routes/pace/+page.svelte'));
		const server = resolve(ROOT, 'src/lib/server') + '/';
		expect([...reached].filter((file) => file.startsWith(server))).toEqual([]);
	});
});

describe('the years page', () => {
	it('does not reach airports.ts or the airport table from the page or its wording', () => {
		for (const file of ['src/routes/years/[[year]]/+page.svelte', 'src/lib/years-display.ts']) {
			const reached = reach(resolve(ROOT, file));
			expect(reached.has(resolve(ROOT, 'src/lib/activity-display.ts'))).toBe(true);
			expect(reached.has(resolve(ROOT, 'src/lib/airports.ts'))).toBe(false);
			expect(reached.has(resolve(ROOT, 'src/lib/airports-data.ts'))).toBe(false);
		}
	});

	it('does not reach the flight form or the flight rules, which import the table', () => {
		const reached = reach(resolve(ROOT, 'src/routes/years/[[year]]/+page.svelte'));
		expect(reached.has(resolve(ROOT, 'src/lib/flight-form.ts'))).toBe(false);
		expect(reached.has(resolve(ROOT, 'src/lib/flight-rules.ts'))).toBe(false);
	});

	it('reaches the shared read and the read module from the page’s load, so this check can find them', () => {
		const reached = reach(resolve(ROOT, 'src/routes/years/[[year]]/+page.ts'));
		expect(reached.has(resolve(ROOT, 'src/lib/api-client.ts'))).toBe(true);
		expect(reached.has(resolve(ROOT, 'src/lib/years-reads.ts'))).toBe(true);
	});

	it('does not reach it from the page’s load or its read module either', () => {
		for (const file of ['src/routes/years/[[year]]/+page.ts', 'src/lib/years-reads.ts']) {
			const reached = reach(resolve(ROOT, file));
			expect(reached.has(resolve(ROOT, 'src/lib/airports.ts'))).toBe(false);
			expect(reached.has(resolve(ROOT, 'src/lib/airports-data.ts'))).toBe(false);
		}
	});

	// The server module that reads the years reaches the table for each flight's flown miles, which the
	// flight costs need (card #183). It runs in the Worker alone, and the page's load reaches it only
	// through the API, so the page still loads no table.
	it('reaches it from the server module that reads the years, which the page’s load does not reach', () => {
		const server = reach(resolve(ROOT, 'src/lib/server/years.ts'));
		expect(server.has(resolve(ROOT, 'src/lib/flown-miles.ts'))).toBe(true);
		for (const file of ['src/routes/years/[[year]]/+page.ts', 'src/lib/years-reads.ts']) {
			const reached = reach(resolve(ROOT, file));
			expect(reached.has(resolve(ROOT, 'src/lib/server/years.ts'))).toBe(false);
			expect(reached.has(resolve(ROOT, 'src/lib/flown-miles.ts'))).toBe(false);
		}
	});

	it('imports nothing under src/lib/server/ into the page’s load', () => {
		const reached = reach(resolve(ROOT, 'src/routes/years/[[year]]/+page.ts'));
		const server = resolve(ROOT, 'src/lib/server') + '/';
		expect([...reached].filter((file) => file.startsWith(server))).toEqual([]);
	});

	it('imports nothing under src/lib/server/ into the page', () => {
		const reached = reach(resolve(ROOT, 'src/routes/years/[[year]]/+page.svelte'));
		const server = resolve(ROOT, 'src/lib/server') + '/';
		expect([...reached].filter((file) => file.startsWith(server))).toEqual([]);
	});
});

describe('the export page', () => {
	it('reaches the API paths, so this check follows the page’s imports', () => {
		const reached = reach(resolve(ROOT, 'src/routes/export/+page.svelte'));
		expect(reached.has(resolve(ROOT, 'src/lib/api.ts'))).toBe(true);
	});

	it('does not reach airports.ts or the airport table, and has no load of its own', () => {
		const reached = reach(resolve(ROOT, 'src/routes/export/+page.svelte'));
		expect(reached.has(resolve(ROOT, 'src/lib/airports.ts'))).toBe(false);
		expect(reached.has(resolve(ROOT, 'src/lib/airports-data.ts'))).toBe(false);
		for (const name of ['+page.ts', '+page.server.ts', '+layout.ts', '+layout.server.ts']) {
			expect(existsSync(resolve(ROOT, 'src/routes/export', name)), name).toBe(false);
		}
	});

	it('imports nothing under src/lib/server/ into the page', () => {
		const reached = reach(resolve(ROOT, 'src/routes/export/+page.svelte'));
		const server = resolve(ROOT, 'src/lib/server') + '/';
		expect([...reached].filter((file) => file.startsWith(server))).toEqual([]);
	});
});
