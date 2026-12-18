import { describe, expect, it } from 'vitest';

// The route modules, as paths. The keys are read at build time, so this lists the routes that exist.
const modules = import.meta.glob('/src/routes/**/+{page,server}*.{ts,svelte}');
const routes = Object.keys(modules).map((path) =>
	path.replace('/src/routes', '').replace(/\/\+[^/]+$/, '')
);

describe('the routes', () => {
	it('have no home page, so the root address only redirects', () => {
		expect(Object.keys(modules).filter((path) => /^\/src\/routes\/\+page/.test(path))).toEqual([]);
	});

	it('include the flight list, the add page, the edit page and the import page', () => {
		expect(routes).toEqual(
			expect.arrayContaining(['/flights', '/flights/new', '/flights/[id]', '/flights/import'])
		);
	});

	it('include the activity list, the add page and the edit page', () => {
		expect(routes).toEqual(
			expect.arrayContaining(['/activity', '/activity/new', '/activity/[id]'])
		);
	});

	it('include the new ticket page and the ticket page', () => {
		expect(routes).toEqual(expect.arrayContaining(['/tickets/new', '/tickets/[id]']));
	});

	it('include the years page', () => {
		expect(routes).toEqual(expect.arrayContaining(['/years/[[year]]']));
	});

	it('include the pace page', () => {
		expect(routes).toEqual(expect.arrayContaining(['/pace']));
	});

	it('include the export page', () => {
		expect(routes).toEqual(expect.arrayContaining(['/export']));
	});

	it('have no delete route, so that /flights/<id>/delete answers 404', () => {
		expect(routes.filter((route) => /delete/.test(route))).toEqual([]);
	});
});
