import { env } from 'cloudflare:workers';
import type { Handle } from '@sveltejs/kit/hooks';
import { createAccessHandle } from '#lib/server/access.ts';
import { createDevAccessHandle } from '#lib/server/dev-access.ts';

// Every request MUST carry a valid Cloudflare Access token; see src/lib/server/access.ts.
// `import.meta.env.DEV` is true only under `npm run dev`. `vite build` replaces it with false,
// which drops the dev bypass from the built Worker, so `npm run preview` and a deploy check tokens.
export const handle: Handle = import.meta.env.DEV
	? createDevAccessHandle()
	: createAccessHandle({ env });
