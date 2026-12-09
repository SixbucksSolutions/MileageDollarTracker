import { describe, it, expect } from 'vitest';
import { APP_NAME } from './app-name';

describe('APP_NAME', () => {
	it('is the project name', () => {
		expect(APP_NAME).toBe('Mileage Dollar Tracker');
	});
});
