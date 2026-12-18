import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import '#lib/server/test-support/platform.ts';
import {
	API_BASE,
	API_VERSION,
	EXPORT_PATHS,
	UNSERVED_VERSION_TYPE,
	exportPath,
	flightPath,
	flightsCsvExportPath,
	flightsPath,
	importsPath,
	pqpActivityCsvExportPath,
	pqpActivityItemPath,
	pqpActivityPath,
	statusPath,
	ticketPath,
	ticketsPath,
	yearPath,
	yearsPath
} from '#lib/api.ts';
import { apiEvent, corsHeaders, expectProblem } from '#lib/server/test-support/api-request.ts';

// Every module that serves a path under /api/. The keys are read at build time, so this lists the
// endpoints that exist. They are imported after the platform module, which the line above loads.
const modules = import.meta.glob<Record<string, unknown>>('/src/routes/api/**/+server.ts');
const paths = Object.keys(modules).sort();

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

type Handler = (event: never) => Promise<Response>;

describe('API_VERSION', () => {
	it('is a date, and the path helpers build from it', () => {
		expect(API_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}$/);
		expect(API_BASE).toBe(`/api/${API_VERSION}`);
		expect(flightsPath()).toBe(`/api/${API_VERSION}/flights`);
		expect(flightPath('abc')).toBe(`/api/${API_VERSION}/flights/abc`);
		expect(flightPath('a/b?c')).toBe(`/api/${API_VERSION}/flights/a%2Fb%3Fc`);
		expect(importsPath()).toBe(`/api/${API_VERSION}/flights/imports`);
		expect(pqpActivityPath()).toBe(`/api/${API_VERSION}/pqp-activity`);
		expect(pqpActivityItemPath('abc')).toBe(`/api/${API_VERSION}/pqp-activity/abc`);
		expect(pqpActivityItemPath('a/b?c')).toBe(`/api/${API_VERSION}/pqp-activity/a%2Fb%3Fc`);
		expect(ticketsPath()).toBe(`/api/${API_VERSION}/tickets`);
		expect(ticketPath('abc')).toBe(`/api/${API_VERSION}/tickets/abc`);
		expect(ticketPath('a/b?c')).toBe(`/api/${API_VERSION}/tickets/a%2Fb%3Fc`);
		expect(yearsPath()).toBe(`/api/${API_VERSION}/years`);
		expect(yearPath(2099)).toBe(`/api/${API_VERSION}/years/2099`);
		expect(yearPath('a/b?c')).toBe(`/api/${API_VERSION}/years/a%2Fb%3Fc`);
		expect(exportPath()).toBe(`/api/${API_VERSION}/export`);
		expect(flightsCsvExportPath()).toBe(`/api/${API_VERSION}/export/flights.csv`);
		expect(pqpActivityCsvExportPath()).toBe(`/api/${API_VERSION}/export/pqp-activity.csv`);
		expect(statusPath()).toBe(`/api/${API_VERSION}/status`);
	});

	it('is 2026-12-21, the date v1.07 set before its fields, with no change of contract', () => {
		expect(API_VERSION).toBe('2026-12-21');
	});

	it('lists exactly the three export paths at the served version in EXPORT_PATHS', () => {
		expect(EXPORT_PATHS).toEqual([
			`/api/${API_VERSION}/export`,
			`/api/${API_VERSION}/export/flights.csv`,
			`/api/${API_VERSION}/export/pqp-activity.csv`
		]);
		expect(Object.isFrozen(EXPORT_PATHS)).toBe(true);
	});

	it('is the only version folder, so that a retired version is not served', () => {
		const folders = readdirSync(new URL('./', import.meta.url), { withFileTypes: true })
			.filter((entry) => entry.isDirectory() && /^\d{4}-\d{2}-\d{2}$/.test(entry.name))
			.map((entry) => entry.name);
		expect(folders).toEqual([API_VERSION]);
	});

	it('names the folder of the routes, so that the two cannot drift', () => {
		const folders = readdirSync(new URL('./', import.meta.url), { withFileTypes: true })
			.filter((entry) => entry.isDirectory() && /^\d{4}-\d{2}-\d{2}$/.test(entry.name))
			.map((entry) => entry.name);
		expect(folders).toContain(API_VERSION);
		expect(paths).toContain(`/src/routes/api/${API_VERSION}/flights/+server.ts`);
		expect(paths).toContain(`/src/routes/api/${API_VERSION}/flights/[id]/+server.ts`);
		expect(paths).toContain(`/src/routes/api/${API_VERSION}/flights/imports/+server.ts`);
		expect(paths).toContain(`/src/routes/api/${API_VERSION}/pqp-activity/+server.ts`);
		expect(paths).toContain(`/src/routes/api/${API_VERSION}/pqp-activity/[id]/+server.ts`);
		expect(paths).toContain(`/src/routes/api/${API_VERSION}/tickets/+server.ts`);
		expect(paths).toContain(`/src/routes/api/${API_VERSION}/tickets/[id]/+server.ts`);
		expect(paths).toContain(`/src/routes/api/${API_VERSION}/years/+server.ts`);
		expect(paths).toContain(`/src/routes/api/${API_VERSION}/years/[year]/+server.ts`);
		expect(paths).toContain(`/src/routes${statusPath()}/+server.ts`);
		for (const path of EXPORT_PATHS) {
			expect(paths).toContain(`/src/routes${path}/+server.ts`);
		}
	});
});

describe('UNSERVED_VERSION_TYPE', () => {
	it('keeps its value, because tabs already open read it', () => {
		expect(UNSERVED_VERSION_TYPE).toBe('urn:mileage-dollar-tracker:problem:unserved-api-version');
	});
});

describe('every endpoint under /api/', () => {
	it('lists the export endpoints, the flight endpoints, the import, the PQP activity endpoints, the status read, the ticket endpoints, the years endpoints and the catch-all, and nothing else', () => {
		expect(paths).toEqual([
			`/src/routes/api/${API_VERSION}/export/+server.ts`,
			`/src/routes/api/${API_VERSION}/export/flights.csv/+server.ts`,
			`/src/routes/api/${API_VERSION}/export/pqp-activity.csv/+server.ts`,
			`/src/routes/api/${API_VERSION}/flights/+server.ts`,
			`/src/routes/api/${API_VERSION}/flights/[id]/+server.ts`,
			`/src/routes/api/${API_VERSION}/flights/imports/+server.ts`,
			`/src/routes/api/${API_VERSION}/pqp-activity/+server.ts`,
			`/src/routes/api/${API_VERSION}/pqp-activity/[id]/+server.ts`,
			`/src/routes/api/${API_VERSION}/status/+server.ts`,
			`/src/routes/api/${API_VERSION}/tickets/+server.ts`,
			`/src/routes/api/${API_VERSION}/tickets/[id]/+server.ts`,
			`/src/routes/api/${API_VERSION}/years/+server.ts`,
			`/src/routes/api/${API_VERSION}/years/[year]/+server.ts`,
			'/src/routes/api/[...rest]/+server.ts'
		]);
	});

	it.each(paths)('%s is not prerendered', async (path) => {
		const mod = await modules[path]();
		expect(mod.prerender).toBe(false);
	});

	it.each(paths)('%s exports only what SvelteKit reads', async (path) => {
		const mod = await modules[path]();
		const allowed = new Set([...METHODS, 'OPTIONS', 'HEAD', 'QUERY', 'fallback', 'prerender']);
		expect(Object.keys(mod).filter((name) => !allowed.has(name))).toEqual([]);
	});

	it.each(paths.filter((path) => !path.includes('[...rest]')))(
		'%s lists in Allow exactly the methods it exports, with HEAD for GET',
		async (path) => {
			const mod = await modules[path]();
			const exported = METHODS.filter((method) => method in mod);
			const expected = exported.flatMap((method) =>
				method === 'GET' ? ['GET', 'HEAD'] : [method]
			);
			// A method the endpoint does not have, so that its `fallback` answers.
			const missing = METHODS.find((method) => !(method in mod)) as string;
			const response = await (mod.fallback as Handler)(
				apiEvent('/api/x', { method: missing }) as never
			);
			expect(response.status).toBe(405);
			expect(response.headers.get('allow')).toBe(expected.join(', '));
			expect(mod).not.toHaveProperty('HEAD');
			expect(mod).not.toHaveProperty('OPTIONS');
		}
	);
});

describe('the catch-all under /api/', () => {
	const catchAll = '/src/routes/api/[...rest]/+server.ts';

	it.each([
		['an unknown version', '/api/2025-01-01/flights', '2025-01-01/flights'],
		['the retired version 2026-12-09', '/api/2026-12-09/flights', '2026-12-09/flights'],
		[
			'the retired version’s import',
			'/api/2026-12-09/flights/imports',
			'2026-12-09/flights/imports'
		],
		['the retired version 2026-12-10', '/api/2026-12-10/flights', '2026-12-10/flights'],
		[
			'a flight of the retired version 2026-12-10',
			'/api/2026-12-10/flights/0aa0aa0a-0aa0-4aa0-8aa0-0aa0aa0aa0aa',
			'2026-12-10/flights/0aa0aa0a-0aa0-4aa0-8aa0-0aa0aa0aa0aa'
		],
		[
			'the retired version 2026-12-10’s import',
			'/api/2026-12-10/flights/imports',
			'2026-12-10/flights/imports'
		],
		[
			'PQP activity under the retired version 2026-12-10',
			'/api/2026-12-10/pqp-activity',
			'2026-12-10/pqp-activity'
		],
		['the retired version 2026-12-11', '/api/2026-12-11/flights', '2026-12-11/flights'],
		[
			'a flight of the retired version 2026-12-11',
			'/api/2026-12-11/flights/0aa0aa0a-0aa0-4aa0-8aa0-0aa0aa0aa0aa',
			'2026-12-11/flights/0aa0aa0a-0aa0-4aa0-8aa0-0aa0aa0aa0aa'
		],
		[
			'the retired version 2026-12-11’s import',
			'/api/2026-12-11/flights/imports',
			'2026-12-11/flights/imports'
		],
		[
			'PQP activity under the retired version 2026-12-11',
			'/api/2026-12-11/pqp-activity',
			'2026-12-11/pqp-activity'
		],
		[
			'a PQP activity row of the retired version 2026-12-11',
			'/api/2026-12-11/pqp-activity/0aa0aa0a-0aa0-4aa0-8aa0-0aa0aa0aa0aa',
			'2026-12-11/pqp-activity/0aa0aa0a-0aa0-4aa0-8aa0-0aa0aa0aa0aa'
		],
		['the years under the retired version 2026-12-11', '/api/2026-12-11/years', '2026-12-11/years'],
		[
			'the export under the retired version 2026-12-11',
			'/api/2026-12-11/export',
			'2026-12-11/export'
		],
		['the retired version 2026-12-12', '/api/2026-12-12/flights', '2026-12-12/flights'],
		[
			'a flight of the retired version 2026-12-12',
			'/api/2026-12-12/flights/0aa0aa0a-0aa0-4aa0-8aa0-0aa0aa0aa0aa',
			'2026-12-12/flights/0aa0aa0a-0aa0-4aa0-8aa0-0aa0aa0aa0aa'
		],
		[
			'the retired version 2026-12-12’s import',
			'/api/2026-12-12/flights/imports',
			'2026-12-12/flights/imports'
		],
		[
			'PQP activity under the retired version 2026-12-12',
			'/api/2026-12-12/pqp-activity',
			'2026-12-12/pqp-activity'
		],
		[
			'a PQP activity row of the retired version 2026-12-12',
			'/api/2026-12-12/pqp-activity/0aa0aa0a-0aa0-4aa0-8aa0-0aa0aa0aa0aa',
			'2026-12-12/pqp-activity/0aa0aa0a-0aa0-4aa0-8aa0-0aa0aa0aa0aa'
		],
		['the years under the retired version 2026-12-12', '/api/2026-12-12/years', '2026-12-12/years'],
		[
			'a year under the retired version 2026-12-12',
			'/api/2026-12-12/years/2099',
			'2026-12-12/years/2099'
		],
		[
			'the export under the retired version 2026-12-12',
			'/api/2026-12-12/export',
			'2026-12-12/export'
		],
		[
			'the flights CSV under the retired version 2026-12-12',
			'/api/2026-12-12/export/flights.csv',
			'2026-12-12/export/flights.csv'
		],
		[
			'the PQP activity CSV under the retired version 2026-12-12',
			'/api/2026-12-12/export/pqp-activity.csv',
			'2026-12-12/export/pqp-activity.csv'
		],
		[
			'a status read under the retired version 2026-12-12, which never had one',
			'/api/2026-12-12/status',
			'2026-12-12/status'
		],
		['the retired version 2026-12-14', '/api/2026-12-14/flights', '2026-12-14/flights'],
		[
			'a flight of the retired version 2026-12-14',
			'/api/2026-12-14/flights/0aa0aa0a-0aa0-4aa0-8aa0-0aa0aa0aa0aa',
			'2026-12-14/flights/0aa0aa0a-0aa0-4aa0-8aa0-0aa0aa0aa0aa'
		],
		[
			'the retired version 2026-12-14’s import',
			'/api/2026-12-14/flights/imports',
			'2026-12-14/flights/imports'
		],
		[
			'PQP activity under the retired version 2026-12-14',
			'/api/2026-12-14/pqp-activity',
			'2026-12-14/pqp-activity'
		],
		[
			'a PQP activity row of the retired version 2026-12-14',
			'/api/2026-12-14/pqp-activity/0aa0aa0a-0aa0-4aa0-8aa0-0aa0aa0aa0aa',
			'2026-12-14/pqp-activity/0aa0aa0a-0aa0-4aa0-8aa0-0aa0aa0aa0aa'
		],
		['the years under the retired version 2026-12-14', '/api/2026-12-14/years', '2026-12-14/years'],
		[
			'a year under the retired version 2026-12-14',
			'/api/2026-12-14/years/2099',
			'2026-12-14/years/2099'
		],
		[
			'the export under the retired version 2026-12-14',
			'/api/2026-12-14/export',
			'2026-12-14/export'
		],
		[
			'the flights CSV under the retired version 2026-12-14',
			'/api/2026-12-14/export/flights.csv',
			'2026-12-14/export/flights.csv'
		],
		[
			'the PQP activity CSV under the retired version 2026-12-14',
			'/api/2026-12-14/export/pqp-activity.csv',
			'2026-12-14/export/pqp-activity.csv'
		],
		[
			'the status read under the retired version 2026-12-14',
			'/api/2026-12-14/status',
			'2026-12-14/status'
		],
		['the retired version 2026-12-16', '/api/2026-12-16/flights', '2026-12-16/flights'],
		[
			'a flight of the retired version 2026-12-16',
			'/api/2026-12-16/flights/0aa0aa0a-0aa0-4aa0-8aa0-0aa0aa0aa0aa',
			'2026-12-16/flights/0aa0aa0a-0aa0-4aa0-8aa0-0aa0aa0aa0aa'
		],
		[
			'the retired version 2026-12-16’s import',
			'/api/2026-12-16/flights/imports',
			'2026-12-16/flights/imports'
		],
		[
			'PQP activity under the retired version 2026-12-16',
			'/api/2026-12-16/pqp-activity',
			'2026-12-16/pqp-activity'
		],
		[
			'a PQP activity row of the retired version 2026-12-16',
			'/api/2026-12-16/pqp-activity/0aa0aa0a-0aa0-4aa0-8aa0-0aa0aa0aa0aa',
			'2026-12-16/pqp-activity/0aa0aa0a-0aa0-4aa0-8aa0-0aa0aa0aa0aa'
		],
		['the years under the retired version 2026-12-16', '/api/2026-12-16/years', '2026-12-16/years'],
		[
			'a year under the retired version 2026-12-16',
			'/api/2026-12-16/years/2099',
			'2026-12-16/years/2099'
		],
		[
			'the export under the retired version 2026-12-16',
			'/api/2026-12-16/export',
			'2026-12-16/export'
		],
		[
			'the flights CSV under the retired version 2026-12-16',
			'/api/2026-12-16/export/flights.csv',
			'2026-12-16/export/flights.csv'
		],
		[
			'the PQP activity CSV under the retired version 2026-12-16',
			'/api/2026-12-16/export/pqp-activity.csv',
			'2026-12-16/export/pqp-activity.csv'
		],
		[
			'the status read under the retired version 2026-12-16',
			'/api/2026-12-16/status',
			'2026-12-16/status'
		],
		['the retired version 2026-12-17', '/api/2026-12-17/flights', '2026-12-17/flights'],
		[
			'a flight of the retired version 2026-12-17',
			'/api/2026-12-17/flights/0aa0aa0a-0aa0-4aa0-8aa0-0aa0aa0aa0aa',
			'2026-12-17/flights/0aa0aa0a-0aa0-4aa0-8aa0-0aa0aa0aa0aa'
		],
		[
			'the retired version 2026-12-17’s import',
			'/api/2026-12-17/flights/imports',
			'2026-12-17/flights/imports'
		],
		[
			'PQP activity under the retired version 2026-12-17',
			'/api/2026-12-17/pqp-activity',
			'2026-12-17/pqp-activity'
		],
		[
			'a PQP activity row of the retired version 2026-12-17',
			'/api/2026-12-17/pqp-activity/0aa0aa0a-0aa0-4aa0-8aa0-0aa0aa0aa0aa',
			'2026-12-17/pqp-activity/0aa0aa0a-0aa0-4aa0-8aa0-0aa0aa0aa0aa'
		],
		['the years under the retired version 2026-12-17', '/api/2026-12-17/years', '2026-12-17/years'],
		[
			'a year under the retired version 2026-12-17',
			'/api/2026-12-17/years/2099',
			'2026-12-17/years/2099'
		],
		[
			'the export under the retired version 2026-12-17',
			'/api/2026-12-17/export',
			'2026-12-17/export'
		],
		[
			'the flights CSV under the retired version 2026-12-17',
			'/api/2026-12-17/export/flights.csv',
			'2026-12-17/export/flights.csv'
		],
		[
			'the PQP activity CSV under the retired version 2026-12-17',
			'/api/2026-12-17/export/pqp-activity.csv',
			'2026-12-17/export/pqp-activity.csv'
		],
		[
			'the status read under the retired version 2026-12-17',
			'/api/2026-12-17/status',
			'2026-12-17/status'
		],
		['the retired version 2026-12-18', '/api/2026-12-18/flights', '2026-12-18/flights'],
		[
			'a flight of the retired version 2026-12-18',
			'/api/2026-12-18/flights/0aa0aa0a-0aa0-4aa0-8aa0-0aa0aa0aa0aa',
			'2026-12-18/flights/0aa0aa0a-0aa0-4aa0-8aa0-0aa0aa0aa0aa'
		],
		[
			'the retired version 2026-12-18’s import',
			'/api/2026-12-18/flights/imports',
			'2026-12-18/flights/imports'
		],
		[
			'PQP activity under the retired version 2026-12-18',
			'/api/2026-12-18/pqp-activity',
			'2026-12-18/pqp-activity'
		],
		[
			'a PQP activity row of the retired version 2026-12-18',
			'/api/2026-12-18/pqp-activity/0aa0aa0a-0aa0-4aa0-8aa0-0aa0aa0aa0aa',
			'2026-12-18/pqp-activity/0aa0aa0a-0aa0-4aa0-8aa0-0aa0aa0aa0aa'
		],
		['the years under the retired version 2026-12-18', '/api/2026-12-18/years', '2026-12-18/years'],
		[
			'a year under the retired version 2026-12-18',
			'/api/2026-12-18/years/2099',
			'2026-12-18/years/2099'
		],
		[
			'the export under the retired version 2026-12-18',
			'/api/2026-12-18/export',
			'2026-12-18/export'
		],
		[
			'the flights CSV under the retired version 2026-12-18',
			'/api/2026-12-18/export/flights.csv',
			'2026-12-18/export/flights.csv'
		],
		[
			'the PQP activity CSV under the retired version 2026-12-18',
			'/api/2026-12-18/export/pqp-activity.csv',
			'2026-12-18/export/pqp-activity.csv'
		],
		[
			'the status read under the retired version 2026-12-18',
			'/api/2026-12-18/status',
			'2026-12-18/status'
		],
		['the retired version 2026-12-19', '/api/2026-12-19/flights', '2026-12-19/flights'],
		[
			'a flight of the retired version 2026-12-19',
			'/api/2026-12-19/flights/0aa0aa0a-0aa0-4aa0-8aa0-0aa0aa0aa0aa',
			'2026-12-19/flights/0aa0aa0a-0aa0-4aa0-8aa0-0aa0aa0aa0aa'
		],
		[
			'the retired version 2026-12-19’s import',
			'/api/2026-12-19/flights/imports',
			'2026-12-19/flights/imports'
		],
		[
			'PQP activity under the retired version 2026-12-19',
			'/api/2026-12-19/pqp-activity',
			'2026-12-19/pqp-activity'
		],
		[
			'a PQP activity row of the retired version 2026-12-19',
			'/api/2026-12-19/pqp-activity/0aa0aa0a-0aa0-4aa0-8aa0-0aa0aa0aa0aa',
			'2026-12-19/pqp-activity/0aa0aa0a-0aa0-4aa0-8aa0-0aa0aa0aa0aa'
		],
		['the years under the retired version 2026-12-19', '/api/2026-12-19/years', '2026-12-19/years'],
		[
			'a year under the retired version 2026-12-19',
			'/api/2026-12-19/years/2099',
			'2026-12-19/years/2099'
		],
		[
			'the export under the retired version 2026-12-19',
			'/api/2026-12-19/export',
			'2026-12-19/export'
		],
		[
			'the flights CSV under the retired version 2026-12-19',
			'/api/2026-12-19/export/flights.csv',
			'2026-12-19/export/flights.csv'
		],
		[
			'the PQP activity CSV under the retired version 2026-12-19',
			'/api/2026-12-19/export/pqp-activity.csv',
			'2026-12-19/export/pqp-activity.csv'
		],
		[
			'the status read under the retired version 2026-12-19',
			'/api/2026-12-19/status',
			'2026-12-19/status'
		],
		['the retired version 2026-12-20', '/api/2026-12-20/flights', '2026-12-20/flights'],
		[
			'a flight of the retired version 2026-12-20',
			'/api/2026-12-20/flights/0aa0aa0a-0aa0-4aa0-8aa0-0aa0aa0aa0aa',
			'2026-12-20/flights/0aa0aa0a-0aa0-4aa0-8aa0-0aa0aa0aa0aa'
		],
		[
			'the retired version 2026-12-20’s import',
			'/api/2026-12-20/flights/imports',
			'2026-12-20/flights/imports'
		],
		[
			'PQP activity under the retired version 2026-12-20',
			'/api/2026-12-20/pqp-activity',
			'2026-12-20/pqp-activity'
		],
		[
			'a PQP activity row of the retired version 2026-12-20',
			'/api/2026-12-20/pqp-activity/0aa0aa0a-0aa0-4aa0-8aa0-0aa0aa0aa0aa',
			'2026-12-20/pqp-activity/0aa0aa0a-0aa0-4aa0-8aa0-0aa0aa0aa0aa'
		],
		['the years under the retired version 2026-12-20', '/api/2026-12-20/years', '2026-12-20/years'],
		[
			'a year under the retired version 2026-12-20',
			'/api/2026-12-20/years/2099',
			'2026-12-20/years/2099'
		],
		[
			'the export under the retired version 2026-12-20',
			'/api/2026-12-20/export',
			'2026-12-20/export'
		],
		[
			'the flights CSV under the retired version 2026-12-20',
			'/api/2026-12-20/export/flights.csv',
			'2026-12-20/export/flights.csv'
		],
		[
			'the PQP activity CSV under the retired version 2026-12-20',
			'/api/2026-12-20/export/pqp-activity.csv',
			'2026-12-20/export/pqp-activity.csv'
		],
		[
			'the status read under the retired version 2026-12-20',
			'/api/2026-12-20/status',
			'2026-12-20/status'
		],
		['a version in the future', '/api/2999-12-31/flights/x', '2999-12-31/flights/x']
	])('answers %s with 404 as problem JSON for every method', async (_, path, rest) => {
		const { fallback } = (await modules[catchAll]()) as { fallback: Handler };
		for (const method of [...METHODS, 'OPTIONS', 'QUERY']) {
			const response = await fallback(apiEvent(path, { method, params: { rest } }) as never);
			const problem = await expectProblem(response, 404, UNSERVED_VERSION_TYPE);
			expect(problem.detail).toBe('The API has no such version.');
			expect(corsHeaders(response)).toEqual([]);
		}
	});

	it.each([
		['a path with no version', '/api/flights', 'flights'],
		['the API root', '/api/', '']
	])(
		'answers %s with a plain 404, with no unserved-version type, for every method',
		async (_, path, rest) => {
			const { fallback } = (await modules[catchAll]()) as { fallback: Handler };
			for (const method of [...METHODS, 'OPTIONS', 'QUERY']) {
				const response = await fallback(apiEvent(path, { method, params: { rest } }) as never);
				await expectProblem(response, 404, 'about:blank');
			}
		}
	);

	it('answers an unknown resource of the served version with 404 as problem JSON', async () => {
		const { fallback } = (await modules[catchAll]()) as { fallback: Handler };
		const response = await fallback(
			apiEvent(`${API_BASE}/airports`, { params: { rest: `${API_VERSION}/airports` } }) as never
		);
		const problem = await expectProblem(response, 404);
		expect(problem.detail).toBe('There is no such resource in this version of the API.');
	});
});
