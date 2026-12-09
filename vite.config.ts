import { defineConfig } from 'vitest/config';
import adapter from '@sveltejs/adapter-cloudflare';
import { sveltekit } from '@sveltejs/kit/vite';

export default defineConfig({
	build: {
		// ECMAScript 2025, so that nothing is down-levelled. src/app.html refuses a browser without it.
		// Vite's cssTarget follows this target, so CSS is not prefixed or lowered for older browsers.
		target: 'es2025'
	},
	// Vite's dev and preview servers send CORS headers by default, which the deployed Worker does not.
	// The API MUST NOT send any, so they are turned off here and `npm run dev` answers as the Worker
	// does.
	server: { cors: false },
	preview: { cors: false },
	plugins: [
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in Svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},

			adapter: adapter()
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
