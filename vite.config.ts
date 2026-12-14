import { defineConfig } from 'vitest/config';
import adapter from '@sveltejs/adapter-cloudflare';
import { sveltekit } from '@sveltejs/kit/vite';
import { fileURLToPath } from 'node:url';
import { withScheduled } from './scripts/scheduled-adapter.ts';
import { withShellPreloads } from './scripts/shell-preloads.ts';
// Checks src/lib/qualification-years.json as the config loads, so that a bad file fails dev, test
// and build with a message naming the year and the field.
import './src/lib/qualification-years.ts';
import { VERSION_POLL_INTERVAL_MS } from './src/lib/new-version.ts';

export default defineConfig({
	build: {
		// ECMAScript 2025, so that nothing is down-levelled. src/app.html refuses a browser without it.
		// Vite's cssTarget follows this target, so CSS is not prefixed or lowered for older browsers.
		target: 'es2025',
		rolldownOptions: {
			output: {
				// The airport table in a chunk of its own, so that its file name changes only when the data does.
				codeSplitting: { groups: [{ name: 'airports-data', test: /src\/lib\/airports-data\.ts$/ }] }
			}
		}
	},
	// Vite's dev and preview servers send CORS headers by default, which the deployed Worker does not.
	// The API sends none, so Vite's are turned off here and `npm run dev` answers as the Worker does.
	server: { cors: false },
	preview: { cors: false },
	plugins: [
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in Svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},

			// The Worker exports the daily backup's `scheduled` beside SvelteKit's `fetch`; see
			// scripts/scheduled-adapter.ts. Its shell then preloads the root error page's module; see
			// scripts/shell-preloads.ts.
			adapter: withShellPreloads(
				withScheduled(adapter(), {
					root: fileURLToPath(new URL('.', import.meta.url)),
					entry: 'src/scheduled.ts',
					allowedModules: [
						'src/scheduled.ts',
						'src/lib/server/backup.ts',
						'src/lib/server/backup-format.ts'
					]
				}),
				{ root: fileURLToPath(new URL('.', import.meta.url)) }
			),

			// How often an open tab asks `/_app/version.json` for the deployed version. The version name is
			// left at SvelteKit's default, a timestamp of the build, so every deploy has a new one. See
			// src/lib/new-version.ts.
			version: { pollInterval: VERSION_POLL_INTERVAL_MS }
		})
	],
	test: {
		expect: { requireAssertions: true },
		projects: [
			{
				extends: './vite.config.ts',
				test: {
					name: 'server',
					environment: 'node',
					include: ['src/**/*.{test,spec}.{js,ts}', 'scripts/**/*.{test,spec}.{js,ts}'],
					exclude: ['src/**/*.svelte.{test,spec}.{js,ts}']
				}
			}
		]
	}
});
