import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Adapter, Builder } from '@sveltejs/kit';
import {
	bundleScheduled,
	checkAdapterOutput,
	isPlainFetchEntry,
	WORKER_DIR,
	withScheduled,
	WRAPPED_ENTRY
} from './scheduled-adapter.ts';

/** The adapter's entry template, with its placeholders filled in as the adapter fills them. */
const adapterEntry = readFileSync(
	new URL('../node_modules/@sveltejs/adapter-cloudflare/files/worker.js', import.meta.url),
	'utf8'
)
	.replace('SERVER', './server.js')
	.replace('BASE_PATH', '""')
	.replace('APP_PATH', '"_app"')
	.replace('MANIFEST_ASSETS', 'new Set([])')
	.replace('PRERENDERED', 'new Set([])')
	.replaceAll('ASSETS_BINDING', 'ASSETS');

/** What the adapter writes in place of the entry when a server instrumentation file exists. */
const instrumentedEntry =
	"import './instrumentation-init.js';\nimport './server/instrumentation.server.js';\n" +
	"export { default } from './entry.js';\n";

const validConfig = {
	name: 'fictional-worker',
	triggers: [{ type: 'scheduled', schedule: '17 9 * * *' }],
	manifest: { type: 'partial', mainModule: 'index.js', modules: {} }
};

const dirs: string[] = [];

/** Makes a worker output directory with the given entry and config. */
function workerDir(entry: string | null, config: unknown = validConfig): string {
	const dir = mkdtempSync(join(tmpdir(), 'scheduled-adapter-'));
	dirs.push(dir);
	mkdirSync(join(dir, 'bundle'));
	if (entry !== null) writeFileSync(join(dir, 'bundle', 'index.js'), entry);
	writeFileSync(join(dir, 'worker.config.json'), JSON.stringify(config));
	return dir;
}

afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('the check of the adapter entry', () => {
	it("accepts the adapter's own fetch entry", () => {
		expect(isPlainFetchEntry(adapterEntry)).toBe(true);
	});

	it('refuses the instrumented entry, the wrapped entry and one that already has scheduled', () => {
		expect(isPlainFetchEntry(instrumentedEntry)).toBe(false);
		expect(isPlainFetchEntry(WRAPPED_ENTRY)).toBe(false);
		expect(
			isPlainFetchEntry(
				adapterEntry.replace('async fetch(', 'async scheduled() {},\n\tasync fetch(')
			)
		).toBe(false);
		expect(isPlainFetchEntry(`${adapterEntry}\nexport const extra = 1;\n`)).toBe(false);
	});
});

describe('the check of the adapter output', () => {
	it('passes the adapter entry with a partial manifest and a cron', () => {
		expect(() => checkAdapterOutput(workerDir(adapterEntry))).not.toThrow();
	});

	it('fails when the entry is missing or is not the plain fetch entry', () => {
		expect(() => checkAdapterOutput(workerDir(null))).toThrow(/no index\.js/);
		expect(() => checkAdapterOutput(workerDir(instrumentedEntry))).toThrow(/plain fetch entry/);
	});

	it('fails when the main module is not index.js', () => {
		const config = { ...validConfig, manifest: { type: 'partial', mainModule: 'main.js' } };
		expect(() => checkAdapterOutput(workerDir(adapterEntry, config))).toThrow(/main module/);
		const complete = { ...validConfig, manifest: { type: 'complete', mainModule: 'index.js' } };
		expect(() => checkAdapterOutput(workerDir(adapterEntry, complete))).toThrow(/main module/);
	});

	it('fails when the Worker config has no cron', () => {
		expect(() =>
			checkAdapterOutput(workerDir(adapterEntry, { ...validConfig, triggers: [] }))
		).toThrow(/cron/);
		const fetchOnly = { ...validConfig, triggers: [{ type: 'fetch', pattern: 'example.test/*' }] };
		expect(() => checkAdapterOutput(workerDir(adapterEntry, fetchOnly))).toThrow(/cron/);
	});

	it('fails when a file it would write is already there', () => {
		const dir = workerDir(adapterEntry);
		writeFileSync(join(dir, 'bundle', 'sveltekit.js'), '');
		expect(() => checkAdapterOutput(dir)).toThrow(/sveltekit\.js is already/);
	});
});

describe('the wrapped entry', () => {
	it("exports SvelteKit's fetch and the backup's scheduled, and nothing else", () => {
		expect(WRAPPED_ENTRY).toContain("import sveltekit from './sveltekit.js';");
		expect(WRAPPED_ENTRY).toContain("import { scheduled } from './scheduled.js';");
		expect(WRAPPED_ENTRY.match(/^export .*$/gm)).toEqual([
			'export default { fetch: sveltekit.fetch, scheduled };'
		]);
	});
});

/** Makes a project root holding the given files, for a bundle of `entry.ts`. */
function project(files: Record<string, string>): string {
	const root = mkdtempSync(join(tmpdir(), 'scheduled-bundle-'));
	dirs.push(root);
	for (const [name, text] of Object.entries(files)) writeFileSync(join(root, name), text);
	return root;
}

describe('the scheduled bundle', () => {
	const allowed = ['entry.ts', 'helper.ts'];

	it('bundles allowed modules into one file with no imports', async () => {
		const root = project({
			'entry.ts':
				"import { twice } from './helper.ts';\nexport const scheduled = () => twice(2);\n",
			'helper.ts': 'export const twice = (n: number): number => n * 2;\n'
		});
		const code = await bundleScheduled({ root, entry: 'entry.ts', allowedModules: allowed });
		expect(code).toMatch(/export \{ scheduled \}/);
		expect(code).not.toMatch(/^import /m);
	});

	it('fails when the bundle holds a module that is not allowed', async () => {
		const root = project({
			'entry.ts': "import { other } from './other.ts';\nexport const scheduled = other;\n",
			'other.ts': 'export const other = 1;\n'
		});
		await expect(
			bundleScheduled({ root, entry: 'entry.ts', allowedModules: allowed })
		).rejects.toThrow(/holds modules it MUST NOT: other\.ts/);
	});

	it('fails when the bundle imports a Node built-in, statically or dynamically', async () => {
		const staticRoot = project({
			'entry.ts':
				"import { readFileSync } from 'node:fs';\nexport const scheduled = () => readFileSync;\n"
		});
		await expect(
			bundleScheduled({ root: staticRoot, entry: 'entry.ts', allowedModules: allowed })
		).rejects.toThrow(/MUST NOT: node:fs\./);
		const dynamicRoot = project({
			'entry.ts': "export const scheduled = () => import('node:fs');\n"
		});
		await expect(
			bundleScheduled({ root: dynamicRoot, entry: 'entry.ts', allowedModules: allowed })
		).rejects.toThrow(/MUST NOT: node:fs\./);
	});
});

describe('the wrapper', () => {
	const builder = {
		hasServerInstrumentationFile: () => false,
		log: { minor: () => {} }
	} as unknown as Builder;

	it('removes index.js when the adapter writes it and then throws', async () => {
		const root = project({});
		const bundleDir = join(root, WORKER_DIR, 'bundle');
		const failing = {
			name: 'fictional-adapter',
			adapt: () => {
				mkdirSync(bundleDir, { recursive: true });
				writeFileSync(join(bundleDir, 'index.js'), adapterEntry);
				throw new Error('Fictional adapter failure');
			}
		} as unknown as Adapter;
		const wrapped = withScheduled(failing, { root, entry: 'entry.ts', allowedModules: [] });
		await expect(wrapped.adapt(builder)).rejects.toThrow('Fictional adapter failure');
		expect(existsSync(join(bundleDir, 'index.js'))).toBe(false);
	});

	it('removes index.js when the check of the adapter output fails', async () => {
		const root = project({});
		const workerDirectory = join(root, WORKER_DIR);
		const instrumented = {
			name: 'fictional-adapter',
			adapt: () => {
				mkdirSync(join(workerDirectory, 'bundle'), { recursive: true });
				writeFileSync(join(workerDirectory, 'bundle', 'index.js'), instrumentedEntry);
				writeFileSync(join(workerDirectory, 'worker.config.json'), JSON.stringify(validConfig));
			}
		} as unknown as Adapter;
		const wrapped = withScheduled(instrumented, { root, entry: 'entry.ts', allowedModules: [] });
		await expect(wrapped.adapt(builder)).rejects.toThrow(/plain fetch entry/);
		expect(existsSync(join(workerDirectory, 'bundle', 'index.js'))).toBe(false);
	});
});
