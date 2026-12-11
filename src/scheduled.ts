// The Worker's `scheduled` handler, which the cron in cloudflare.config.ts runs once a day.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// vite.config.ts bundles this file on its own, beside SvelteKit's build, and writes the Worker's
// entry to export it with SvelteKit's `fetch`. It MUST import only src/lib/server/backup.ts, which
// imports only the pure backup-format.ts, never SvelteKit, a route or `cloudflare:workers`; the
// build fails if the bundle holds any other module.

import { runBackup } from './lib/server/backup.ts';

/** The bindings the backup uses, which the cron run passes as `env`. */
export interface ScheduledEnv {
	DB: D1Database;
	BACKUPS: R2Bucket;
}

/**
 * Takes the daily backup, named for the time the run was scheduled. An error is rethrown, so that
 * the run shows as failed in the Worker's logs.
 */
export async function scheduled(controller: ScheduledController, env: ScheduledEnv): Promise<void> {
	const time = Number.isFinite(controller.scheduledTime)
		? new Date(controller.scheduledTime)
		: new Date();
	try {
		const summary = await runBackup({ db: env.DB, bucket: env.BACKUPS, time });
		console.log(
			`Backup: wrote ${summary.key} (${summary.bytes} bytes, ${summary.tables} tables, ` +
				`${summary.rows} rows, schema version ${summary.schemaVersion}, sha256 ${summary.sha256}); ` +
				`deleted ${summary.deleted} older backups.`
		);
	} catch (error) {
		console.error('Backup: failed.', error);
		throw error;
	}
}
