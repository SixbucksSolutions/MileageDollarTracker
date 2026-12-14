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
//   back to blank. A download that cannot start, here because the browser is offline, MUST say so
//   and MUST leave the choice as it was.
// - The controls MUST each be at least 44 CSS pixels high, side by side on a wide window and the
//   button under the select on the phone, and the page MUST NOT scroll sideways at 320, 402 or
//   1280 pixels.
import { expect, test, type Download, type Page } from '@playwright/test';
import { EXPORT_PATHS } from '../src/lib/api.ts';

const FOOTER_LINE = /^Latest backup:/;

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
	await expect(button).toHaveAccessibleDescription('Choose an export type first.');

	for (const choice of EXPORTS) {
		await select.selectOption({ label: choice.label });
		await expect(button, choice.label).toBeEnabled();
		const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
		const seen = await discard(download);
		expect(seen.path, choice.label).toBe(choice.path);
		expect(seen.file, choice.label).toMatch(choice.file);
		// The page stayed, and went back to blank and disabled.
		expect(new URL(page.url()).pathname).toBe('/export');
		await expect(select, choice.label).toHaveValue('');
		await expect(button, choice.label).toBeDisabled();
		await expect(page.getByRole('alert')).toHaveCount(0);
	}
	const clicked = await page.evaluate(
		() => (window as unknown as { __clickedLinks: { download: boolean }[] }).__clickedLinks
	);
	expect(clicked).toEqual(EXPORTS.map(() => ({ download: true })));
});

test('a download that cannot start says so and keeps the choice', async ({ page, context }) => {
	await open(page);
	const select = page.getByLabel('Export type');
	const button = page.getByRole('button', { name: 'Create Export' });
	await select.selectOption({ label: EXPORTS[1].label });
	const downloads: Download[] = [];
	page.on('download', (download) => downloads.push(download));
	await context.setOffline(true);
	try {
		await button.click();
		await expect(page.getByRole('alert')).toHaveText(/^The export could not start/);
	} finally {
		await context.setOffline(false);
	}
	await expect(select).toHaveValue(EXPORTS[1].path);
	await expect(button).toBeEnabled();
	expect(downloads).toHaveLength(0);

	// Once online, the same choice downloads, and the message goes.
	const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
	expect((await discard(download)).path).toBe(EXPORTS[1].path);
	await expect(page.getByRole('alert')).toHaveCount(0);
	await expect(select).toHaveValue('');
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
