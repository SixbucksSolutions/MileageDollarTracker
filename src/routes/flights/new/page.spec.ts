import { describe, expect, it } from 'vitest';
import { emptyFlightFormValues } from '#lib/flight-form.ts';
import * as pageModule from './+page.ts';

describe('the add-flight page', () => {
	it('is not prerendered', () => {
		expect(pageModule.prerender).toBe(false);
	});

	it('starts with an empty form, and reads nothing', async () => {
		// The load takes no event at all, so it cannot call `fetch`.
		const data = await (pageModule.load as unknown as () => Promise<unknown>)();
		expect(data).toEqual({ values: emptyFlightFormValues() });
	});

	it('starts with the PQF box ticked', async () => {
		const data = (await (pageModule.load as unknown as () => Promise<unknown>)()) as {
			values: { pqf: string };
		};
		expect(data.values.pqf).toBe('on');
	});

	it('exports no actions, so SvelteKit answers a POST to the page with 405', () => {
		expect(Object.keys(pageModule).sort()).toEqual(['load', 'prerender']);
		expect('actions' in pageModule).toBe(false);
	});
});
