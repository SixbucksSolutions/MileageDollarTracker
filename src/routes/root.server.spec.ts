import { describe, expect, it } from 'vitest';
import { GET } from './+server.ts';

describe('the root address', () => {
	it('answers a temporary redirect (307) to /pace', async () => {
		let thrown: unknown;
		try {
			await GET({} as Parameters<typeof GET>[0]);
		} catch (error) {
			thrown = error;
		}
		// The exact string: `resolve()` would give `./pace` during a real request.
		expect(thrown).toMatchObject({ status: 307, location: '/pace' });
		expect((thrown as { location: string }).location).toBe('/pace');
	});
});
