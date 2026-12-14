// What the page footer shows, made from the API's status read (card #98).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - The footer's wording MUST come from `FooterStatus` alone, so that a state has one wording and
//   the layout does not read the API's JSON.
// - This file MUST stay usable from the browser, so it MUST NOT import anything from
//   `src/lib/server/`. The states below repeat `BackupState` in `src/lib/server/backup.ts` for that
//   reason, and `footerFromStatus` throws on a state it does not know, so that a state added to the
//   API under this date, which its contract forbids, shows as unavailable and not as a wrong line.

/** The state of the latest backup that has a date, as the status read gives it. */
export type DatedBackupState = 'current' | 'stale' | 'future';

/** The footer's schema version line: the version, or why it is not shown. */
export type FooterSchema = { ok: true; version: number } | { ok: false; message: string };

/** The footer's latest backup line. */
export type FooterBackup =
	| { status: 'found'; date: string; state: DatedBackupState }
	| { status: 'none' }
	| { status: 'unknown' };

/** Everything the footer shows. */
export interface FooterStatus {
	schema: FooterSchema;
	backup: FooterBackup;
}

/** The footer when the status read failed in any way: both values are unavailable. */
export const FOOTER_UNAVAILABLE: FooterStatus = {
	schema: {
		ok: false,
		message: "The app's status could not be read. Reload the page to try again."
	},
	backup: { status: 'unknown' }
};

/** The footer's words for a schema version that the status read answered with null. */
export const SCHEMA_VERSION_UNREADABLE = 'The server could not read it.';

// The time of a backup, as the status read states it: ISO 8601 UTC to the second.
const TAKEN_AT = /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}:\d{2}Z$/;

/**
 * Makes the footer from the status read's JSON. It throws when the JSON is not the status read's,
 * for `readJson`'s `parse` to turn into a failed read.
 */
export function footerFromStatus(body: unknown): FooterStatus {
	if (typeof body !== 'object' || body === null) throw new Error('The status is not an object.');
	const { schemaVersion, latestBackup } = body as Record<string, unknown>;

	let schema: FooterSchema;
	if (schemaVersion === null) {
		schema = { ok: false, message: SCHEMA_VERSION_UNREADABLE };
	} else if (Number.isInteger(schemaVersion)) {
		schema = { ok: true, version: schemaVersion as number };
	} else {
		throw new Error('The status has no valid schemaVersion.');
	}

	if (typeof latestBackup !== 'object' || latestBackup === null) {
		throw new Error('The status has no latestBackup.');
	}
	const { state, takenAt } = latestBackup as Record<string, unknown>;
	if (state === 'none' || state === 'unknown') return { schema, backup: { status: state } };
	if (state === 'current' || state === 'stale' || state === 'future') {
		const date = typeof takenAt === 'string' ? TAKEN_AT.exec(takenAt)?.[1] : undefined;
		if (date === undefined) throw new Error('The latest backup has no valid takenAt.');
		return { schema, backup: { status: 'found', date, state } };
	}
	throw new Error('The latest backup has an unknown state.');
}
