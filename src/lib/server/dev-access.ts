// The stand-in for the Access check under `npm run dev`, where no Access sits in front.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - This module MUST be used only when `import.meta.env.DEV` is true, as hooks.server.ts does.
//   `vite build` replaces that with `false`, so this module is left out of the built Worker.

import type { Handle } from '@sveltejs/kit/hooks';
import type { AccessIdentity } from './access.ts';

/** The identity put on `locals` when the check is skipped. It is fictional on purpose. */
export const DEV_IDENTITY: AccessIdentity = { subject: 'dev', email: 'dev@example.invalid' };

/** Makes a `handle` hook that lets every request through as DEV_IDENTITY, and says so once. */
export function createDevAccessHandle(): Handle {
	let logged = false;

	return ({ event, resolve }) => {
		if (!logged) {
			logged = true;
			console.warn('Access: the token check is skipped because this is npm run dev.');
		}
		event.locals.identity = DEV_IDENTITY;
		return resolve(event);
	};
}
