// RFC 2119 keywords; the capitals are load-bearing.
//
// Every request that reaches SvelteKit MUST carry a valid Cloudflare Access token; see
// src/lib/server/access.ts. `dev` from `$app/env` is true only under `vite dev`, whatever NODE_ENV
// says: SvelteKit defines it from the Vite command, and `vite build` makes it false. The build
// then drops the dev bypass, so `npm run preview` and a deploy check tokens.

import { env } from 'cloudflare:workers';
import { dev } from '$app/env';
import type { Handle } from '@sveltejs/kit/hooks';
import { createAccessHandle } from '#lib/server/access.ts';
import { createDevAccessHandle } from '#lib/server/dev-access.ts';

export const handle: Handle = dev ? createDevAccessHandle() : createAccessHandle({ env });
