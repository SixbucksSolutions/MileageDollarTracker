// Fails when the header on a phone links anything but Pace and Years, when a link that /pace or
// /years shows there leads to another page, or when the header on a computer lacks one of its five
// links (E1.08-T01-S01, card #189; Terry, 2026-12-18: "Phone is a funnel to PC", "Just make it so I
// can't on the phone").
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - A phone is a window narrower than 1024 CSS pixels (64rem), the width at which /years already
//   leaves out its computer-only parts. The tests run at the iPhone 16 Pro's 402 pixels, which
//   `playwright.config.ts` sets, at 1023 as the widest phone, and at 1024 and 1280 as a computer.
// - What a screen reader is given is read through roles: `getByRole('link')` finds only links that
//   are neither `display: none` nor hidden from the accessibility tree, so a link hidden to the eye
//   but not to a screen reader would fail here. A second test presses Tab through the page and
//   requires that no hidden link takes the focus.
// - Under 1024 pixels the header's navigation MUST give exactly Pace and Years, in that order, and
//   every link that the page gives, in the header or elsewhere, MUST lead to /pace or to /years.
//   From 1024 pixels it MUST give Pace, Flights, Activity, Years and Export.
// - Each width is checked on /pace and on /years, which opens at the seeded year, and in both colour
//   schemes, dark and light, chosen as the toggle chooses them, by the scheme's key in
//   `localStorage` before the page loads. The test requires the html element to carry that scheme.
// - The pages read the API, which reads the local database that `npm run e2e:seed` fills with the
//   fictional rows of `e2e/seed.sql`, so each test waits for the footer's `Latest backup:` line and
//   for the page to be settled (`pageIsSettled` in src/lib/scheme.ts) before it reads the header.
import { expect, test, type Page } from '@playwright/test';
import { seededAddress, seededYear } from '../scripts/page-paths.js';
import { pageIsSettled, SCHEME_KEY, SETTLED_NAMES, type Scheme } from '../src/lib/scheme.ts';

const year = seededYear();

const PATHS = ['/pace', '/years'];

const SCHEMES: readonly Scheme[] = ['dark', 'light'];

const FOOTER_LINE = /^Latest backup:/;

const PHONE_LINKS = ['Pace', 'Years'];

const COMPUTER_LINKS = ['Pace', 'Flights', 'Activity', 'Years', 'Export'];

/** A link that a phone MAY have: /pace, and /years with or without a year. */
const PHONE_HREF = /^\/(pace|years(\/\d{4})?)$/;

/** Opens a page in a scheme and waits until it is drawn, shown and settled. */
async function open(page: Page, path: string, scheme: Scheme): Promise<void> {
	await page.addInitScript(
		([key, value]) => {
			localStorage.setItem(key, value);
		},
		[SCHEME_KEY, scheme] as const
	);
	const response = await page.goto(seededAddress(path, () => year));
	expect(response?.status(), `${path} did not answer 200`).toBe(200);
	await expect(
		page.locator('html'),
		`${path} is not drawn in the ${scheme} scheme`
	).toHaveAttribute('data-theme', scheme);
	await expect(
		page.getByText(FOOTER_LINE),
		`${path} never showed the footer's "Latest backup:" line`
	).toBeVisible();
	await page.waitForFunction(pageIsSettled, SETTLED_NAMES);
}

/** The text of the links in the header's navigation that a screen reader is given, in order. */
async function navLinks(page: Page): Promise<string[]> {
	const links = page.getByRole('navigation', { name: 'Main' }).getByRole('link');
	return (await links.allInnerTexts()).map((text) => text.trim());
}

/** The `href` of every link that the page gives to a screen reader, header and all. */
async function everyHref(page: Page): Promise<string[]> {
	const links = await page.getByRole('link').all();
	return Promise.all(links.map(async (link) => (await link.getAttribute('href')) ?? ''));
}

function phoneTests(width: number): void {
	for (const scheme of SCHEMES) {
		for (const path of PATHS) {
			test(`${path} at ${width} pixels links only Pace and Years in its header, in the ${scheme} scheme`, async ({
				page
			}) => {
				await page.setViewportSize({ width, height: 874 });
				await open(page, path, scheme);

				expect(
					await navLinks(page),
					`The header's navigation at ${width} pixels does not give exactly Pace and Years`
				).toEqual(PHONE_LINKS);

				// The hidden three are not in the page for the eye either.
				for (const name of ['Flights', 'Activity', 'Export']) {
					await expect(
						page.locator('nav[aria-label="Main"] a', { hasText: name }),
						`${name} is shown at ${width} pixels`
					).toBeHidden();
				}

				// Every link that the page gives, the header's included, leads to a phone page.
				const hrefs = await everyHref(page);
				expect(hrefs.length, `${path} gave no links at all`).toBeGreaterThanOrEqual(2);
				for (const href of hrefs) {
					expect(
						href,
						`${path} gives a link to ${href} at ${width} pixels, which is not /pace or /years`
					).toMatch(PHONE_HREF);
				}

				// The current page keeps its mark: the header says so to a screen reader, and the
				// underline is the link's bottom border.
				const current = page
					.getByRole('navigation', { name: 'Main' })
					.getByRole('link', { name: path === '/pace' ? 'Pace' : 'Years' });
				await expect(current).toHaveAttribute('aria-current', 'page');
				const border = await current.evaluate((link) => {
					const style = getComputedStyle(link);
					return { width: style.borderBottomWidth, style: style.borderBottomStyle };
				});
				expect(border, 'The current page lost its underline').toEqual({
					width: '4px',
					style: 'solid'
				});
			});
		}
	}

	test(`No hidden link takes the focus at ${width} pixels`, async ({ page }) => {
		await page.setViewportSize({ width, height: 874 });
		await open(page, '/pace', 'dark');
		const focused = new Set<string>();
		for (let press = 0; press < 12; press += 1) {
			await page.keyboard.press('Tab');
			const href = await page.evaluate(() => document.activeElement?.getAttribute('href') ?? '');
			if (href) focused.add(href);
		}
		expect([...focused].sort(), 'Tab reached a link that is not Pace or Years').toEqual(
			[...focused].filter((href) => PHONE_HREF.test(href)).sort()
		);
		expect(focused.size, 'Tab reached neither Pace nor Years').toBeGreaterThan(0);
	});
}

function computerTests(width: number): void {
	for (const scheme of SCHEMES) {
		for (const path of PATHS) {
			test(`${path} at ${width} pixels links all five pages in its header, in the ${scheme} scheme`, async ({
				page
			}) => {
				await page.setViewportSize({ width, height: 900 });
				await open(page, path, scheme);
				expect(
					await navLinks(page),
					`The header's navigation at ${width} pixels does not give all five links`
				).toEqual(COMPUTER_LINKS);
			});
		}
	}
}

test.describe('on a phone', () => {
	phoneTests(402);
	phoneTests(1023);
});

test.describe('on a computer', () => {
	test.use({ isMobile: false, hasTouch: false });
	computerTests(1024);
	computerTests(1280);
});
