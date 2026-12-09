import { env } from 'cloudflare:workers';
import { readSchemaVersion } from '#lib/server/schema-version.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async () => {
	return { schema: await readSchemaVersion(env.DB) };
};
