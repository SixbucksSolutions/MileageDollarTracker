// For these interfaces, see https://svelte.dev/docs/kit/types#app.d.ts
import type { AccessIdentity } from '#lib/server/access.ts';

declare global {
	namespace App {
		// interface Error {}
		interface Locals {
			/** Who the Access token says is signed in, set by the hook in hooks.server.ts. */
			identity: AccessIdentity;
		}
		// interface PageData {}
		// interface PageState {}
		// interface Platform {}
	}
}

export {};
