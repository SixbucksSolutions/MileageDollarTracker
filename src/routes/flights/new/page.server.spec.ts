import { describe, expect, it } from 'vitest';
import { emptyFlightFormValues } from '#lib/flight-form.ts';

describe('the add-flight page', () => {
	it('is not prerendered', async () => {
		const { prerender } = await import('./+page.server.ts');
		expect(prerender).toBe(false);
	});

	it('starts with an empty form', async () => {
		const { load } = await import('./+page.server.ts');
		const data = (await (load as unknown as () => Promise<unknown>)()) as { values: unknown };
		expect(data.values).toEqual(emptyFlightFormValues());
	});

	it('starts with the PQF box ticked', async () => {
		const { load } = await import('./+page.server.ts');
		const data = (await (load as unknown as () => Promise<unknown>)()) as {
			values: { pqf: string };
		};
		expect(data.values.pqf).toBe('on');
	});

	it('exports no actions, so SvelteKit answers a POST to the page with 405', async () => {
		const pageServer = await import('./+page.server.ts');
		expect(Object.keys(pageServer).sort()).toEqual(['load', 'prerender']);
		expect('actions' in pageServer).toBe(false);
	});
});
