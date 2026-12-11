import { describe, expect, it } from 'vitest';
import * as page from './+page.server.ts';

describe('the export page’s server module', () => {
	it('is not prerendered, and exports no actions and no load, so a POST to it is answered with 405', () => {
		expect(page.prerender).toBe(false);
		expect(Object.keys(page)).toEqual(['prerender']);
		expect('actions' in page).toBe(false);
	});
});
