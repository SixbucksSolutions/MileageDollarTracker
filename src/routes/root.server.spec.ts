import { describe, expect, it } from 'vitest';
import { GET } from './+server.ts';

describe('the root address', () => {
	it('answers a temporary redirect (307) to /flights', async () => {
		let thrown: unknown;
		try {
			await GET({} as Parameters<typeof GET>[0]);
		} catch (error) {
			thrown = error;
		}
		// The exact string: `resolve()` would give `./flights` during a real request.
		expect(thrown).toMatchObject({ status: 307, location: '/flights' });
		expect((thrown as { location: string }).location).toBe('/flights');
	});
});
