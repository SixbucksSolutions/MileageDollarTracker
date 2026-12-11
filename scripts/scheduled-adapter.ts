// Wraps @sveltejs/adapter-cloudflare so that the built Worker exports `scheduled` beside SvelteKit's
// `fetch`. The route was chosen by the architect on 2026-12-11 (card #75).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// After the adapter writes the Worker to .cloudflare/output/v1/workers/default/bundle/, the
// wrapper:
//   1. Checks the adapter's output: `index.js` MUST exist, MUST be the adapter's plain `fetch`
//      entry, and the manifest's `mainModule` MUST be `index.js`; the Worker config MUST carry the
//      cron. The adapter rewrites `index.js` when a server instrumentation file exists, so that
//      case fails too. Any failure fails the build and removes `index.js`, so that no entry is left.
//   2. Bundles src/scheduled.ts with Vite's own build, and fails if the bundle holds any module but
//      the allowed ones (the entry, backup.ts and backup-format.ts) or imports anything at all,
//      such as a Node built-in, so that it never pulls in SvelteKit, a route or anything else. It
//      writes the bundle as `scheduled.js` in the same directory.
//   3. Renames `index.js` to `sveltekit.js` and writes a new `index.js` exporting
//      `{ fetch: sveltekit.fetch, scheduled }`.
//
// `cf deploy --prebuilt` and `npm run preview` take every `.js` file in the bundle directory as a
// module (the partial manifest), so the two new files need no manifest entry.
//
// @sveltejs/adapter-cloudflare MUST stay pinned to an exact version in package.json, so that an
// upgrade, which could change the entry this checks, comes in its own pull request.

import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import type { Adapter } from '@sveltejs/kit';
import { build, type Rolldown } from 'vite';

/** Where the adapter writes the Worker, relative to the project root. */
export const WORKER_DIR = '.cloudflare/output/v1/workers/default';

/** The entry the adapter writes, which becomes `sveltekit.js`. */
const ENTRY = 'index.js';
const SVELTEKIT = 'sveltekit.js';
const SCHEDULED = 'scheduled.js';

/** The new Worker entry. */
export const WRAPPED_ENTRY = `// Written by scripts/scheduled-adapter.ts: SvelteKit's fetch, and the daily backup's scheduled.
import sveltekit from './${SVELTEKIT}';
import { scheduled } from './${SCHEDULED}';

export default { fetch: sveltekit.fetch, scheduled };
`;

export interface ScheduledAdapterOptions {
	/** The project root, where `.cloudflare/output` is. */
	root: string;
	/** The `scheduled` entry, relative to the root, such as `src/scheduled.ts`. */
	entry: string;
	/** Every module the `scheduled` bundle MAY hold, relative to the root, the entry included. */
	allowedModules: string[];
}

/**
 * Whether `text` is the adapter's own entry: one default export of an object with a `fetch`
 * method, which imports SvelteKit's server, and nothing else exported. The instrumented entry the
 * adapter writes when a server instrumentation file exists re-exports `default` instead, so it
 * fails, as does an entry that already has a `scheduled`.
 */
export function isPlainFetchEntry(text: string): boolean {
	const exports = text.match(/^\s*export\b.*$/gm) ?? [];
	return (
		exports.length === 1 &&
		/^export default \{$/.test(exports[0]) &&
		/^\s+async fetch\(req, env\) \{$/m.test(text) &&
		/^import \{ server \} from '\.\/server\.js';$/m.test(text) &&
		!text.includes('scheduled')
	);
}

/** Checks the adapter's output in `workerDir`, and throws with the reason if it is not as expected. */
export function checkAdapterOutput(workerDir: string): void {
	const bundleDir = join(workerDir, 'bundle');
	const entry = join(bundleDir, ENTRY);
	if (!existsSync(entry)) throw new Error(`The adapter wrote no ${ENTRY} in ${bundleDir}.`);
	if (!isPlainFetchEntry(readFileSync(entry, 'utf8'))) {
		throw new Error(
			`${entry} is not the adapter's plain fetch entry, so it cannot be wrapped. A server ` +
				'instrumentation file, or a change in the adapter, rewrites it.'
		);
	}
	for (const name of [SVELTEKIT, SCHEDULED]) {
		if (existsSync(join(bundleDir, name))) throw new Error(`${name} is already in ${bundleDir}.`);
	}

	const config = JSON.parse(readFileSync(join(workerDir, 'worker.config.json'), 'utf8')) as {
		manifest?: { type?: string; mainModule?: string };
		triggers?: unknown;
	};
	if (config.manifest?.type !== 'partial' || config.manifest.mainModule !== ENTRY) {
		throw new Error(`The Worker manifest's main module is not ${ENTRY} in a partial manifest.`);
	}
	const triggers = Array.isArray(config.triggers) ? (config.triggers as unknown[]) : [];
	const scheduled = triggers.filter(
		(trigger) =>
			typeof trigger === 'object' &&
			trigger !== null &&
			(trigger as { type?: unknown }).type === 'scheduled' &&
			typeof (trigger as { schedule?: unknown }).schedule === 'string'
	);
	if (scheduled.length === 0) {
		throw new Error('The Worker config has no cron trigger, so scheduled would never run.');
	}
}

/**
 * Bundles the `scheduled` entry and returns the code of `scheduled.js`. It writes nothing, and
 * throws if the bundle is not one file holding only the allowed modules, or if it imports anything
 * at all, such as a Node built-in or `cloudflare:workers`, which a bundle leaves as an import.
 */
export async function bundleScheduled(options: ScheduledAdapterOptions): Promise<string> {
	// Every module in the build's graph, including one whose code was tree-shaken or inlined
	// away, which the chunk's own list of modules leaves out.
	let graph: string[] = [];
	const output = await build({
		configFile: false,
		envDir: false,
		root: options.root,
		publicDir: false,
		logLevel: 'warn',
		plugins: [
			{
				name: 'mileage-dollar-tracker-scheduled-graph',
				generateBundle() {
					graph = [...this.getModuleIds()];
				}
			}
		],
		// Bundle everything: an import that is not a file of this project fails the check below.
		ssr: { noExternal: true, target: 'webworker' },
		build: {
			ssr: resolve(options.root, options.entry),
			write: false,
			copyPublicDir: false,
			target: 'es2025',
			minify: false,
			sourcemap: false,
			rolldownOptions: {
				output: { format: 'es', entryFileNames: SCHEDULED, codeSplitting: false }
			}
		}
	});

	const outputs = (Array.isArray(output) ? output : [output]) as Rolldown.RolldownOutput[];
	const chunks = outputs.flatMap((result) => result.output ?? []);
	const chunk = chunks[0];
	if (chunks.length !== 1 || chunk.type !== 'chunk' || chunk.fileName !== SCHEDULED) {
		throw new Error(`The scheduled bundle is not the one file ${SCHEDULED}.`);
	}
	const allowed = new Set(options.allowedModules.map((file) => resolve(options.root, file)));
	const extra = [...new Set([...graph, ...chunk.moduleIds])].filter((id) => !allowed.has(id));
	if (extra.length > 0) {
		throw new Error(
			`The scheduled bundle holds modules it MUST NOT: ${extra
				.map((id) => (isAbsolute(id) ? relative(options.root, id) : id))
				.join(', ')}.`
		);
	}
	if (chunk.imports.length > 0 || chunk.dynamicImports.length > 0) {
		throw new Error(
			`The scheduled bundle imports modules it MUST NOT: ${[
				...chunk.imports,
				...chunk.dynamicImports
			].join(', ')}.`
		);
	}
	return chunk.code;
}

/** Wraps the adapter so that the built Worker also exports `scheduled`. */
export function withScheduled(adapter: Adapter, options: ScheduledAdapterOptions): Adapter {
	return {
		...adapter,
		async adapt(builder) {
			if (builder.hasServerInstrumentationFile()) {
				throw new Error(
					'A server instrumentation file exists, so the adapter rewrites the Worker entry ' +
						'and scripts/scheduled-adapter.ts cannot add scheduled to it.'
				);
			}
			const workerDir = resolve(options.root, WORKER_DIR);
			const bundleDir = join(workerDir, 'bundle');
			try {
				await adapter.adapt(builder);
				checkAdapterOutput(workerDir);
				const code = await bundleScheduled(options);
				renameSync(join(bundleDir, ENTRY), join(bundleDir, SVELTEKIT));
				writeFileSync(join(bundleDir, SCHEDULED), code);
				writeFileSync(join(bundleDir, ENTRY), WRAPPED_ENTRY);
			} catch (error) {
				// Leave no entry behind, so that a failed build's output cannot be deployed by hand
				// as a Worker with fetch alone.
				rmSync(join(bundleDir, ENTRY), { force: true });
				throw error;
			}
			builder.log.minor(`Wrapped the Worker entry to export scheduled from ${options.entry}.`);
		}
	};
}
