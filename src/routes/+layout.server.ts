import { env } from 'cloudflare:workers';
import { readLatestBackup } from '#lib/server/backup.ts';
import { readSchemaVersion } from '#lib/server/schema-version.ts';
import type { LayoutServerLoad } from './$types';

// The layout MUST NOT be prerendered (RFC 2119 keywords; the capitals are load-bearing), because the
// schema version and the latest backup's date are read on every request, behind the Access token check.
export const prerender = false;

// One SELECT and one R2 list per server render, side by side. Each reader catches its own failures,
// so the layout never throws. The backup's date comes from its object's name; nothing inside a
// backup is read.
export const load: LayoutServerLoad = async () => {
	const [schema, backup] = await Promise.all([
		readSchemaVersion(env.DB),
		readLatestBackup(env.BACKUPS, new Date())
	]);
	return { schema, backup };
};
