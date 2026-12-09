import { env } from 'cloudflare:workers';
import { readSchemaVersion } from '#lib/server/schema-version.ts';
import type { LayoutServerLoad } from './$types';

// The layout MUST NOT be prerendered (RFC 2119 keywords; the capitals are load-bearing), because the
// schema version is read from the database on every request, behind the Access token check.
export const prerender = false;

// One SELECT per server render. `readSchemaVersion` catches its own failures, so the layout never throws.
export const load: LayoutServerLoad = async () => {
	return { schema: await readSchemaVersion(env.DB) };
};
