import { describe, expect, it, vi } from 'vitest';
import { scheduled, type ScheduledEnv } from './scheduled.ts';

const controller = {
	scheduledTime: Date.parse('2099-01-01T09:17:00Z'),
	cron: '17 9 * * *',
	noRetry: () => {}
} as unknown as ScheduledController;

describe('the scheduled handler', () => {
	it('logs a failed backup and rethrows it, so the run shows as failed', async () => {
		const failing = {
			prepare: () => {
				throw new Error('Fictional D1 failure');
			}
		} as unknown as D1Database;
		const bucket = { put: vi.fn(), list: vi.fn(), delete: vi.fn() } as unknown as R2Bucket;
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		try {
			await expect(scheduled(controller, { DB: failing, BACKUPS: bucket })).rejects.toThrow(
				'Fictional D1 failure'
			);
			expect(log).toHaveBeenCalledWith('Backup: failed.', expect.any(Error));
			expect((bucket.put as unknown as ReturnType<typeof vi.fn>).mock.calls).toEqual([]);
		} finally {
			log.mockRestore();
		}
	});

	it('rethrows when a binding is missing', async () => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		try {
			await expect(scheduled(controller, {} as ScheduledEnv)).rejects.toThrow(/DB/);
		} finally {
			log.mockRestore();
		}
	});
});
