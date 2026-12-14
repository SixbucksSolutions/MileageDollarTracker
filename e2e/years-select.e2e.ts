// Checks /years's Year select in WebKit: one year at a time, chosen without a reload (card #128).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - It runs with the phone guard under `npm run e2e`, against `npm run dev` with the local database
//   migrated and seeded with the fictional rows of `e2e/seed.sql`, and reads no secret. Its years
//   are those of the thresholds file and the seed's year, so it does not fix them: it reads today
//   from the page's own line `Booked: flights dated after YYYY-MM-DD, which is today in UTC.`, and
//   the years from the select. Each test that chooses a year requires at least two, so that a
//   choice can change the year shown.
// - The year shown first MUST be the year of today when the page has it, and otherwise the newest.
//   A choice MUST show the chosen year's section, keep it in the address as `?year=`, leave the
//   focus on the select, and tell a screen reader the new heading through the page's polite live
//   region. It MUST NOT reload the page, which a mark left on `window` would not survive, and MUST
//   NOT read the API, which the test counts by every request whose path starts `/api/`.
// - A reload and a return by the back button MUST show the chosen year, and the back button MUST
//   leave the page rather than step back through the years chosen. A `?year=` the page lacks MUST
//   show the year it would show first, with no error.
// - The select MUST be at least 44 CSS pixels tall, and its border MUST be at least 3:1 against the
//   page (WCAG 1.4.11), in both schemes. The page MUST NOT scroll sideways at 320, 402 or 1280.
// - Each test waits for the footer's `Latest backup:` line and for the page to be settled, as
//   `e2e/phone.e2e.ts` does, and a warm-up first builds the page's modules, as it does too.
import { expect, test, type Page, type Request } from '@playwright/test';
import { pageIsSettled, SCHEME_KEY, SETTLED_NAMES, type Scheme } from '../src/lib/scheme.ts';

const FOOTER_LINE = /^Latest backup:/;

const TODAY_LINE = /Booked: flights dated after (\d{4})-\d{2}-\d{2}, which is today in UTC\./;

const SCHEMES: readonly Scheme[] = ['dark', 'light'];

/** Opens a page and waits until it is settled, with its footer drawn. */
async function open(page: Page, path: string): Promise<void> {
	const response = await page.goto(path);
	expect(response?.status(), `${path} did not answer 200`).toBe(200);
	await settle(page);
}

async function settle(page: Page): Promise<void> {
	await expect(page.getByText(FOOTER_LINE)).toBeVisible();
	await page.waitForFunction(pageIsSettled, SETTLED_NAMES);
}

/** The select's options, as year and text, in the page's order. */
async function options(page: Page): Promise<{ year: number; label: string }[]> {
	return page.locator('#year-choice option').evaluateAll((all) =>
		all.map((option) => ({
			year: Number((option as HTMLOptionElement).value),
			label: (option.textContent ?? '').trim()
		}))
	);
}

/** The year that the page's line about today names. */
async function todayYear(page: Page): Promise<number> {
	const line = await page.getByText(TODAY_LINE).textContent();
	const match = TODAY_LINE.exec(line ?? '');
	if (!match) throw new Error('The page does not say which day is today.');
	return Number(match[1]);
}

/** The year the page MUST show first: today's year when it has it, else the newest. */
async function defaultYear(page: Page): Promise<number> {
	const years = (await options(page)).map((option) => option.year);
	const today = await todayYear(page);
	return years.includes(today) ? today : Math.max(...years);
}

/** Requires the page to show `year`'s section alone, under its heading, with it selected. */
async function expectShown(page: Page, year: number): Promise<void> {
	await expect(
		page.locator(`#year-choice option[value="${year}"]`),
		`The select has no option for ${year}`
	).toBeAttached();
	const label = (await options(page)).find((option) => option.year === year)?.label;
	expect(label, `The select has no option for ${year}`).toBeDefined();
	await expect(page.locator('section')).toHaveCount(1);
	await expect(page.locator(`section[aria-labelledby="year-${year}"] h2`)).toHaveText(label ?? '');
	await expect(page.getByLabel('Year')).toHaveValue(String(year));
}

/** Counts the API reads from now on. */
function countApiReads(page: Page): { count: () => number } {
	let reads = 0;
	page.on('request', (request: Request) => {
		if (new URL(request.url()).pathname.startsWith('/api/')) reads += 1;
	});
	return { count: () => reads };
}

/** A year the page has that is not `year`: the oldest, or the newest when `year` is the oldest. */
async function another(page: Page, year: number): Promise<number> {
	const years = (await options(page)).map((option) => option.year);
	expect(years.length, 'The page has one year only, so no choice can change it').toBeGreaterThan(1);
	const oldest = Math.min(...years);
	return oldest === year ? Math.max(...years) : oldest;
}

/** The WCAG contrast ratio of two `rgb(...)` colours. */
function contrast(a: string, b: string): number {
	const luminance = (colour: string) => {
		const [r, g, b] = (colour.match(/[\d.]+/g) ?? []).slice(0, 3).map((part) => {
			const c = Number(part) / 255;
			return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
		});
		return 0.2126 * r + 0.7152 * g + 0.0722 * b;
	};
	const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
	return (light + 0.05) / (dark + 0.05);
}

// The warm-up, so that no test pays for the dev server's first build of the page.
test.beforeAll(async ({ browser }) => {
	test.setTimeout(150_000);
	const page = await browser.newPage();
	await page.goto('/years');
	await expect(page.getByText(FOOTER_LINE)).toBeAttached({ timeout: 60_000 });
	await page.close();
});

test('shows the year of today first, or the newest, with no ?year= in the address', async ({
	page
}) => {
	await open(page, '/years');
	const years = (await options(page)).map((option) => option.year);
	expect(years, 'The options are not newest first').toEqual([...years].sort((a, b) => b - a));
	await expectShown(page, await defaultYear(page));
	expect(new URL(page.url()).search).toBe('');
	await expect(page.getByRole('status')).toHaveText('');
});

test('a choice shows that year, keeps it in the address, and leaves the focus on the select', async ({
	page
}) => {
	await open(page, '/years');
	const chosen = await another(page, await defaultYear(page));
	const select = page.getByLabel('Year');
	await select.focus();
	await select.selectOption(String(chosen));
	await expectShown(page, chosen);
	await expect(page).toHaveURL(new RegExp(`/years\\?year=${chosen}$`));
	await expect(select).toBeFocused();
});

test('a choice neither reloads the page nor reads the API', async ({ page }) => {
	await open(page, '/years');
	await page.evaluate(() => {
		(window as unknown as { yearsMark: boolean }).yearsMark = true;
	});
	const reads = countApiReads(page);
	const first = await defaultYear(page);
	const chosen = await another(page, first);
	for (const year of [chosen, first, chosen]) {
		await page.getByLabel('Year').selectOption(String(year));
		await expectShown(page, year);
	}
	// Time for a read that a choice set off to be sent.
	await page.waitForTimeout(1000);
	expect(reads.count(), 'A choice of year read the API').toBe(0);
	expect(
		await page.evaluate(() => (window as unknown as { yearsMark?: boolean }).yearsMark),
		'A choice of year reloaded the page'
	).toBe(true);
});

test('a choice is announced: the live region says the new year’s heading', async ({ page }) => {
	await open(page, '/years');
	const status = page.getByRole('status');
	await expect(status).toHaveText('');
	await expect(status).toHaveAttribute('class', /visually-hidden/);
	const chosen = await another(page, await defaultYear(page));
	await page.getByLabel('Year').selectOption(String(chosen));
	await expectShown(page, chosen);
	const heading = (await page.locator(`#year-${chosen}`).textContent()) ?? '';
	expect(heading).toContain(String(chosen));
	await expect(status).toHaveText(heading);
});

test('?year= keeps the year on a reload', async ({ page }) => {
	await open(page, '/years');
	const chosen = await another(page, await defaultYear(page));
	await page.getByLabel('Year').selectOption(String(chosen));
	await expect(page).toHaveURL(new RegExp(`\\?year=${chosen}$`));
	await page.reload();
	await settle(page);
	await expectShown(page, chosen);
	await expect(page).toHaveURL(new RegExp(`\\?year=${chosen}$`));
});

test('the back button leaves the page, and a return to it keeps the year chosen', async ({
	page
}) => {
	await open(page, '/pace');
	await page.getByRole('link', { name: 'Years' }).click();
	await expect(page).toHaveURL(/\/years$/);
	await settle(page);
	const first = await defaultYear(page);
	const chosen = await another(page, first);
	for (const year of [chosen, first, chosen]) {
		await page.getByLabel('Year').selectOption(String(year));
		await expectShown(page, year);
	}

	// Back leaves for /pace, rather than step back through the years chosen.
	await page.goBack();
	await expect(page).toHaveURL(/\/pace$/);
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Pace');

	// Forward, and back from another page, both return to the year chosen.
	await page.goForward();
	await expect(page).toHaveURL(new RegExp(`/years\\?year=${chosen}$`));
	await expectShown(page, chosen);
	await page.getByRole('link', { name: 'Flights' }).click();
	await expect(page).toHaveURL(/\/flights$/);
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Flights');
	await page.goBack();
	await expect(page).toHaveURL(new RegExp(`/years\\?year=${chosen}$`));
	await expectShown(page, chosen);
});

test('a ?year= the page lacks shows the year it would show first, with no error', async ({
	page
}) => {
	for (const value of ['1999', 'abc', '']) {
		await open(page, `/years?year=${value}`);
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Years');
		await expectShown(page, await defaultYear(page));
	}
});

for (const scheme of SCHEMES) {
	test(`the select is 44px tall with a 3:1 border, and /years fits 320, 402 and 1280, in the ${scheme} scheme`, async ({
		page
	}) => {
		await page.addInitScript(
			([key, value]) => {
				localStorage.setItem(key, value);
			},
			[SCHEME_KEY, scheme] as const
		);
		for (const width of [320, 402, 1280]) {
			await page.setViewportSize({ width, height: 874 });
			await open(page, '/years');
			await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
			const measured = await page.getByLabel('Year').evaluate((select) => {
				const style = getComputedStyle(select);
				// The colour the select sits on: its nearest ancestor with a background.
				let behind: Element | null = select.parentElement;
				let fill = '';
				while (behind && fill === '') {
					const background = getComputedStyle(behind).backgroundColor;
					if (!/^rgba\(.*,\s*0\)$/.test(background) && background !== 'transparent') {
						fill = background;
					}
					behind = behind.parentElement;
				}
				return {
					height: select.getBoundingClientRect().height,
					border: style.borderTopColor,
					borderWidth: parseFloat(style.borderTopWidth),
					fill,
					scrollWidth: document.documentElement.scrollWidth,
					viewportWidth: document.documentElement.clientWidth
				};
			});
			expect(measured.height, `The select is under 44px tall at ${width}`).toBeGreaterThanOrEqual(
				44
			);
			expect(measured.borderWidth, 'The select has no border').toBeGreaterThan(0);
			expect(measured.fill, 'Nothing behind the select has a background').not.toBe('');
			expect(
				contrast(measured.border, measured.fill),
				`The select's border ${measured.border} is under 3:1 against ${measured.fill}`
			).toBeGreaterThanOrEqual(3);
			expect(
				measured.scrollWidth,
				`/years scrolls sideways at ${width} in the ${scheme} scheme`
			).toBeLessThanOrEqual(measured.viewportWidth);
		}
	});
}
