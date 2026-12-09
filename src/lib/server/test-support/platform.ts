// Test support: the Worker's variables and bindings, as a server module reads them from
// `import { env } from 'cloudflare:workers'` under Vitest.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - Under Vitest, adapter-cloudflare resolves `cloudflare:workers` to a virtual module, the file
//   `node_modules/@sveltejs/adapter-cloudflare/src/virtual-cloudflare-workers.js`. That module reads
//   `globalThis.__sveltekit_cloudflare_platform` when Vitest evaluates it, which happens again after
//   `vi.resetModules()`, and its `env` is a proxy onto the `env` of whatever object it found there,
//   which it keeps. `__sveltekit_cloudflare_platform` is an adapter-cloudflare internal, not a
//   documented interface, so an adapter upgrade can change it, and this file is the one place that
//   depends on it.
// - `vi.mock('cloudflare:workers')` has no effect, because the adapter resolves the module itself.
// - Because the module keeps the object it read, the object MUST be created once and MUST NOT be
//   replaced. A spec MUST change the variables it needs through `setWorkerEnv`, never by assigning
//   a new platform object, or a module that has already loaded keeps reading the old one. That is
//   what makes the specs pass with `--no-isolate`, where one process runs every file.
// - A spec MUST import this file before it imports the module under test, and MUST import that
//   module dynamically (`await import(...)`) or after this file in its static imports, so the
//   global is in place when the adapter's module loads. Static imports run in order, so importing
//   this file first is enough; no `vi.hoisted` or `setupFiles` entry is needed.
// - A spec MUST call `setWorkerEnv` with exactly the variables it needs, and SHOULD call
//   `setWorkerEnv({})` when it is done, so the next spec in the same process starts with none.
//
// This file MUST NOT be imported by code that ships in the Worker.

/** The Worker's variables and bindings, such as `DB` and `ACCESS_AUD`. */
export type WorkerEnv = Record<string, unknown>;

type Platform = { env: WorkerEnv };

const globals = globalThis as { __sveltekit_cloudflare_platform?: Platform };

// `??=` keeps the object that is already there, so a spec that resets Vitest's module registry
// and loads this file again still shares one platform with the adapter's module.
globals.__sveltekit_cloudflare_platform ??= { env: {} };

/** The platform the adapter's `cloudflare:workers` module reads. */
export const platform: Platform = globals.__sveltekit_cloudflare_platform;

/**
 * Replaces the Worker's variables with exactly `values`, in place: every earlier variable is
 * removed, and the object `cloudflare:workers` reads stays the same one.
 */
export function setWorkerEnv(values: WorkerEnv = {}): void {
	for (const key of Object.keys(platform.env)) delete platform.env[key];
	Object.assign(platform.env, values);
}
