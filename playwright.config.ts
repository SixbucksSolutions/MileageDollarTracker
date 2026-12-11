// The phone guard's Playwright configuration (card #74).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - The guard runs in WebKit, Safari's engine, because Terry's phone is an iPhone, at that phone's
//   size: 402 by 874 CSS pixels in portrait at 3 device pixels per CSS pixel (README, Stack).
// - It runs against `npm run dev`, which needs no Access token, so it MUST NOT read a secret. The
//   local database MUST be migrated and seeded first, as the README's Development section says.
// - The specs are `e2e/*.e2e.ts`, which Vitest's patterns do not match, so `npm test` never runs
//   them.
import { defineConfig } from '@playwright/test';

const PORT = 5199;

export default defineConfig({
	testDir: 'e2e',
	testMatch: '*.e2e.ts',
	forbidOnly: true,
	retries: 0,
	reporter: [['list']],
	use: {
		baseURL: `http://127.0.0.1:${PORT}`,
		browserName: 'webkit',
		viewport: { width: 402, height: 874 },
		deviceScaleFactor: 3,
		isMobile: true,
		hasTouch: true
	},
	webServer: {
		command: `npm run dev -- --host 127.0.0.1 --port ${PORT} --strictPort`,
		url: `http://127.0.0.1:${PORT}/pace`,
		// A server already on the port would be some other app, so the guard refuses to reuse it.
		reuseExistingServer: false,
		timeout: 120_000
	}
});
