// Checks in WebKit that /export downloads each export from its own path by a select and a button,
// and goes back to blank after (card #131).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - It runs under the phone guard's configuration, `playwright.config.ts`, against `npm run dev`,
//   with the local database migrated and seeded from the fictional `e2e/seed.sql`, and reads no
//   secret.
// - A test MUST NOT print, save or attach a downloaded export. It reads only the download's URL
//   and suggested file name, then cancels and deletes the download.
// - The page MUST start the download by clicking a link that carries `download`, so that it never
//   leaves the page, even on an answer that lacks `Content-Disposition: attachment`.
// - The button MUST be disabled while the blank option is chosen; a click on it MUST start a
//   download from the chosen export's path, without leaving the page; and the choice MUST then go
//   back to blank. Before the download the page makes the status read: a download that cannot
//   start, because that read is redirected to another origin (an expired sign-in), answers 500, is
//   aborted or finds the browser offline, MUST say so, MUST leave the choice as it was and MUST
//   start no download, and a second such failure MUST put a new alert in place of the first, so
//   that a screen reader says it again. A double click MUST start one download. After a download,
//   the focus MUST be on the select, not lost to the page.
// - The controls MUST each be at least 44 CSS pixels high, side by side on a wide window and the
//   button under the select on the phone, and the page MUST NOT scroll sideways at 320, 402 or
//   1280 pixels.
import { expect, test, type BrowserContext, type Download, type Page } from '@playwright/test';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { EXPORT_PATHS, statusPath } from '../src/lib/api.ts';

const FOOTER_LINE = /^Latest backup:/;

/** The hint that describes the button, which is true whether or not a type is chosen. */
const HINT = 'Create Export works once an export type is chosen.';

/** The API's status read, which the page makes before each download. */
const STATUS = `**${statusPath()}`;

/** Each export's words in the select, its path and the file name it is saved under. */
const EXPORTS = [
	{
		label: 'Flights and PQP activity as JSON',
		path: EXPORT_PATHS[0],
		file: /^mileage-dollar-tracker-\d{4}-\d{2}-\d{2}\.json$/
	},
	{
		label: 'Flights as CSV',
		path: EXPORT_PATHS[1],
		file: /^mileage-dollar-tracker-flights-\d{4}-\d{2}-\d{2}\.csv$/
	},
	{
		label: 'PQP activity as CSV',
		path: EXPORT_PATHS[2],
		file: /^mileage-dollar-tracker-pqp-activity-\d{4}-\d{2}-\d{2}\.csv$/
	}
] as const;

/** Opens /export and waits until it is shown, with its footer drawn. */
async function open(page: Page, timeout = 5_000): Promise<void> {
	await page.goto('/export');
	await expect(page.getByText(FOOTER_LINE)).toBeAttached({ timeout });
	await expect(page.locator('html')).not.toHaveClass(/\bmdt-loading\b/);
}

/**
 * Records each link the page clicks from a script, with whether it carries `download`, so that a
 * download does not rest on the server's `Content-Disposition` alone.
 */
async function recordClickedLinks(page: Page): Promise<void> {
	await page.addInitScript(() => {
		const clicked: { download: boolean }[] = [];
		Object.assign(window, { __clickedLinks: clicked });
		document.addEventListener(
			'click',
			(event) => {
				if (event.target instanceof HTMLAnchorElement) {
					clicked.push({ download: event.target.hasAttribute('download') });
				}
			},
			true
		);
	});
}

/** Reads what the test needs of a download, its URL and file name, and throws the file away. */
async function discard(download: Download): Promise<{ path: string; file: string }> {
	const seen = { path: new URL(download.url()).pathname, file: download.suggestedFilename() };
	await download.cancel();
	// A download cancelled in time left no file; one that finished first is deleted.
	if ((await download.failure()) === null) await download.delete();
	return seen;
}

// The warm-up, so that no test pays for the dev server's first build of the page.
test.beforeAll(async ({ browser }) => {
	test.setTimeout(90_000);
	const page = await browser.newPage();
	await open(page, 60_000);
	await page.close();
});

test('the button is disabled until a type is chosen, and each type downloads its own file', async ({
	page
}) => {
	await recordClickedLinks(page);
	await open(page);
	const select = page.getByLabel('Export type');
	const button = page.getByRole('button', { name: 'Create Export' });
	await expect(select).toHaveValue('');
	await expect(button).toBeDisabled();
	await expect(button).toHaveAccessibleDescription(HINT);

	for (const choice of EXPORTS) {
		await select.selectOption({ label: choice.label });
		await expect(button, choice.label).toBeEnabled();
		await expect(button, choice.label).toHaveAccessibleDescription(HINT);
		const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
		const seen = await discard(download);
		expect(seen.path, choice.label).toBe(choice.path);
		expect(seen.file, choice.label).toMatch(choice.file);
		// The page stayed, and went back to blank and disabled.
		expect(new URL(page.url()).pathname).toBe('/export');
		await expect(select, choice.label).toHaveValue('');
		await expect(button, choice.label).toBeDisabled();
		// The button that had the focus is disabled, so the focus is on the select, not the page.
		await expect(select, choice.label).toBeFocused();
		await expect(page.getByRole('alert')).toHaveCount(0);
	}
	const clicked = await page.evaluate(
		() => (window as unknown as { __clickedLinks: { download: boolean }[] }).__clickedLinks
	);
	expect(clicked).toEqual(EXPORTS.map(() => ({ download: true })));
});

/** Each way the status read before the download can fail, and the start of what the page says. */
const FAILURES: {
	name: string;
	message: RegExp;
	arrange: (page: Page, context: BrowserContext) => Promise<unknown>;
}[] = [
	{
		name: 'an expired sign-in, a redirect to another origin',
		message: /^The export could not start, because the sign-in has ended\./,
		// Playwright cannot fulfil a redirect status in WebKit, so the read goes on to a server of the
		// test's own, which answers it as Access does for an expired session.
		arrange: (page) => page.route(STATUS, (route) => route.continue({ url: redirector.url }))
	},
	{
		name: 'a 500',
		message: /^The export could not start, because the server answered with status 500\./,
		arrange: (page) =>
			page.route(STATUS, (route) =>
				route.fulfill({ status: 500, contentType: 'text/plain', body: 'Fictional failure' })
			)
	},
	{
		name: 'an aborted request',
		message: /^The export could not start, because the server could not be reached\./,
		arrange: (page) => page.route(STATUS, (route) => route.abort())
	},
	{
		name: 'a browser that is offline',
		message: /^The export could not start, because the server could not be reached\./,
		arrange: (_page, context) => context.setOffline(true)
	}
];

/** A server on a free port that redirects every request to a login page on another origin. */
const redirector = { server: undefined as Server | undefined, url: '' };

test.beforeAll(async () => {
	const server = createServer((_request, response) => {
		// The read reaches this server from the page's origin, so it allows that origin, as the
		// Worker's own origin needs no allowing; the redirect itself is to yet another origin.
		response.writeHead(302, {
			location: 'http://127.0.0.2:9/login',
			'access-control-allow-origin': '*'
		});
		response.end();
	});
	await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
	const { port } = server.address() as AddressInfo;
	redirector.server = server;
	redirector.url = `http://127.0.0.1:${port}/`;
});

test.afterAll(async () => {
	await new Promise((done) => redirector.server?.close(done));
});

for (const failure of FAILURES) {
	test(`a download that cannot start, on ${failure.name}, says so and keeps the choice`, async ({
		page,
		context
	}) => {
		await open(page);
		const select = page.getByLabel('Export type');
		const button = page.getByRole('button', { name: 'Create Export' });
		await select.selectOption({ label: EXPORTS[1].label });
		const downloads: Download[] = [];
		const exportRequests: string[] = [];
		page.on('download', (download) => downloads.push(download));
		page.on('request', (request) => {
			const path = new URL(request.url()).pathname;
			if (EXPORT_PATHS.includes(path)) exportRequests.push(path);
		});
		// The page's own status read, for the footer, is done, so only the button's is routed.
		await failure.arrange(page, context);
		try {
			await button.click();
			const alert = page.getByRole('alert');
			await expect(alert).toHaveText(failure.message);
			// A second failure puts a new alert in place of the first, so that it is said again.
			const first = await alert.elementHandle();
			await button.click();
			await expect.poll(() => first?.evaluate((element) => element.isConnected)).toBe(false);
			await expect(alert).toHaveText(failure.message);
		} finally {
			await context.setOffline(false);
			await page.unroute(STATUS);
		}
		await expect(select).toHaveValue(EXPORTS[1].path);
		await expect(button).toBeEnabled();
		expect(downloads).toHaveLength(0);
		expect(exportRequests).toEqual([]);

		// Once the status read answers 200, the same choice downloads, and the message goes.
		const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
		expect((await discard(download)).path).toBe(EXPORTS[1].path);
		await expect(page.getByRole('alert')).toHaveCount(0);
		await expect(select).toHaveValue('');
	});
}

test('a double click starts one download', async ({ page }) => {
	await open(page);
	const downloads: Download[] = [];
	page.on('download', (download) => downloads.push(download));
	await page.getByLabel('Export type').selectOption({ label: EXPORTS[2].label });
	await page.getByRole('button', { name: 'Create Export' }).dblclick();
	await expect.poll(() => downloads.length).toBe(1);
	await page.waitForTimeout(1_000);
	expect(downloads).toHaveLength(1);
	for (const download of downloads) await discard(download);
});

for (const width of [320, 402, 1280]) {
	test(`the controls are 44px high, laid out to fit, with no sideways scroll at ${width}px`, async ({
		page
	}) => {
		await page.setViewportSize({ width, height: 874 });
		await open(page);
		const select = await page.getByLabel('Export type').boundingBox();
		const button = await page.getByRole('button', { name: 'Create Export' }).boundingBox();
		expect(select?.height).toBeGreaterThanOrEqual(44);
		expect(button?.height).toBeGreaterThanOrEqual(44);
		if (select === null || button === null) throw new Error('A control has no box');
		if (width >= 1280) {
			// Side by side: the button to the right of the select, on the same line.
			expect(button.x).toBeGreaterThanOrEqual(select.x + select.width);
			expect(Math.abs(button.y + button.height - (select.y + select.height))).toBeLessThan(1);
		} else {
			// Stacked: the button under the select.
			expect(button.y).toBeGreaterThanOrEqual(select.y + select.height);
		}
		const scroll = await page.evaluate(() => ({
			scrollWidth: document.documentElement.scrollWidth,
			clientWidth: document.documentElement.clientWidth
		}));
		expect(scroll.scrollWidth, `/export scrolls sideways at ${width}px`).toBeLessThanOrEqual(
			scroll.clientWidth
		);
	});
}
