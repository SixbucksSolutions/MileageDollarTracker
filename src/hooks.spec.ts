import { describe, expect, it } from 'vitest';
import { NO_ROUTE, reroute } from './hooks.ts';

// The route modules, as paths. The keys are read at build time, so this lists the routes that exist.
const routes = Object.keys(import.meta.glob('/src/routes/**/+{page,server}*.{ts,svelte}')).map(
	(path) => path.replace('/src/routes', '').replace(/\/\+[^/]+$/, '')
);

/** What the hook answers for an address of the app. */
function rerouted(address: string) {
	return reroute({ url: new URL(address, 'https://app.example.test'), fetch });
}

describe('reroute in hooks.ts', () => {
	it.each([
		'/years?year=2027',
		'/years?year=abcd',
		'/years?year=',
		'/years?year',
		'/years?x=1&year=2099',
		'/years/?year=2099',
		'/years/2027?year=2026',
		'/years/2027?year=2027',
		'/years/abcd?year=2099'
	])('sends %s, an old address of the years page, to a path with no route', (address) => {
		expect(rerouted(address)).toBe(NO_ROUTE);
	});

	it.each([
		'/years',
		'/years/2027',
		'/years/abcd',
		'/years/2027?x=1',
		'/years?x=year',
		'/years?/update',
		'/years/2027/extra?year=2026',
		'/yearsago?year=2027',
		'/pace?year=2027',
		'/flights?year=2027',
		'/api/2026-12-20/years?year=2027',
		'/api/2026-12-20/export?year=2027'
	])('leaves %s alone', (address) => {
		expect(rerouted(address)).toBeUndefined();
	});

	it('names a path that no route has', () => {
		expect(routes).toContain('/years/[[year]]');
		const [, first] = NO_ROUTE.split('/');
		expect(routes.filter((route) => route.split('/')[1] === first)).toEqual([]);
		// A route whose first part is a parameter would match any path.
		expect(routes.filter((route) => route.startsWith('/['))).toEqual([]);
	});
});
