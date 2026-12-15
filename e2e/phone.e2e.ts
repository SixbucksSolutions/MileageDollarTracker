// Fails when /pace or /years scrolls sideways on Terry's phone (card #74).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - A page scrolls sideways when `document.documentElement.scrollWidth` is greater than the
//   viewport's width, which `playwright.config.ts` sets to the iPhone 16 Pro's 402 CSS pixels. The
//   failure names the page and the widest element, so that the cause is not a hunt.
// - Only the page's own scroll counts: `overflow-x: clip` on html or body, or an inner
//   `overflow-x: auto` scroller, hides an overflow without the page scrolling sideways, and is not
//   counted, because the card's test is whether the page itself scrolls sideways.
// - The pages read the API, which reads the local database, which `npm run e2e:seed` fills with the
//   fictional rows of `e2e/seed.sql`. Neither page shows a flight's number, airport or carrier, or
//   an activity's description, so what the rows exercise is a paced year with PQP totals over
//   10,000. Each test requires the seed year's section and a figure that only the seed produces and
//   that does not move with the date, so that a database the seed missed fails instead of passing.
//   The seed year is the activity year that contains the time a day from now in UTC if it has
//   thresholds, and otherwise the earliest later one, or today's year when there is none, on
//   December 31 of the last year in the file (`scripts/seed-year.js`). The seed script
//   writes the year it used to `.cloudflare/e2e-seed-year.txt` and this file reads it, by
//   `seededYear` of scripts/page-paths.js, rather than work it out again. So a job that crosses
//   midnight UTC on December 31 does not seed one year and test the next, and the year it seeded,
//   the next one, has a pace on the server on both sides of midnight (card #134). The date makes
//   the guard fail only when no year from today on has thresholds. The seed's latest flight is
//   December 31, which pins the pace's date there on every day of the year. `/pace` says `As of
//   your latest flight, December 31:`, or `As of today, December 31:` on that day when the seed
//   is in the year that is ending, because it was put in on December 30 or no later year has
//   thresholds. An unseeded paced year says the latter that day too, so `/pace` also requires that
//   the section does not say `No PQP yet this year.`, which an unseeded year always says and the
//   seeded one never does. `/years` shows one year at a time, the year of today first (card #128),
//   so the test opens it at the seed year, `/years?year=<seed year>`, by `seededAddress` of
//   scripts/page-paths.js, and does not depend on today's date. There it says `10,700.6` for the
//   PQP in all. The thresholds alone give the seed year's section, so a heading proves nothing.
//   Each test also waits for the footer's `Latest backup:` line before it measures, because the
//   footer arrives by its own read, the status read, and not with the page's data, and then for
//   the page to be settled, shown and done fading in (`pageIsSettled` in src/lib/scheme.ts, card
//   #123), so that nothing is measured mid-fade.
// - Each page is checked in both colour schemes (v1.02, card #117), dark and light, chosen as the
//   toggle chooses them, by the scheme's key in `localStorage` before the page loads, and the
//   test requires the html element to carry that scheme before it measures.
// - On `/pace`, each verdict badge MUST sit on its own line under its sentence, at the body's size
//   or larger, and MUST NOT wrap (card #117). The seed year falls short of a tier, so the section
//   MUST show at least one badge, and a section with none fails.
// - Before the tests, a warm-up visits each page once and waits up to a minute for its footer, as
//   `e2e/schemes.e2e.ts` does, because `npm run dev` builds a page's modules on its first visit.
//   On a slow runner that first build outlasted the 5-second wait of a test's first check, which
//   then failed with "element(s) not found" (card #117). The tests themselves keep the 5 seconds.
import { expect, test, type Page } from '@playwright/test';
import { seededAddress, seededYear } from '../scripts/page-paths.js';
import { pageIsSettled, SCHEME_KEY, SETTLED_NAMES, type Scheme } from '../src/lib/scheme.ts';

interface Overflow {
	scrollWidth: number;
	viewportWidth: number;
	widest: string;
}

/** The page's scroll width and its viewport's width, and a description of the widest element. */
async function measure(page: Page): Promise<Overflow> {
	return page.evaluate(() => {
		const viewportWidth = document.documentElement.clientWidth;
		let widest = { right: 0, text: 'no element' };
		for (const element of document.body.querySelectorAll('*')) {
			const right = element.getBoundingClientRect().right + window.scrollX;
			if (right >= widest.right) {
				const id = element.id ? `#${element.id}` : '';
				const classes = [...element.classList].map((name) => `.${name}`).join('');
				const text = (element.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 60);
				widest = {
					right,
					text: `<${element.tagName.toLowerCase()}${id}${classes}> reaching ${Math.round(right)}px, text "${text}"`
				};
			}
		}
		return {
			scrollWidth: document.documentElement.scrollWidth,
			viewportWidth,
			widest: widest.text
		};
	});
}

/** Requires the seed year's section and a figure that only the seed produces. */
async function expectSeeded(page: Page, year: number, figure: string | RegExp): Promise<void> {
	const section = page.locator(`section[aria-labelledby="year-${year}"]`);
	await expect(
		section,
		`The ${year} section is missing, so the seed is not in the database that the app reads: run ` +
			'npm run db:migrate:local and npm run e2e:seed'
	).toBeVisible();
	await expect(
		section,
		`The ${year} section lacks ${String(figure)}, so the seed is not in the database that the app ` +
			'reads, or e2e/seed.sql and this figure disagree'
	).toContainText(figure);
}

const year = seededYear();

const PATHS = ['/pace', '/years'];

const SCHEMES: readonly Scheme[] = ['dark', 'light'];

const FOOTER_LINE = /^Latest backup:/;

/** Each verdict badge on the page: whether it wraps, sits on its own line, and its text's size. */
interface Badge {
	text: string;
	/** The number of lines its text is drawn on. */
	lines: number;
	/** True when it is a block at the left edge of its paragraph, under its sentence. */
	ownLine: boolean;
	fontSize: number;
	bodyFontSize: number;
}

async function badges(page: Page, year: number): Promise<Badge[]> {
	return page.evaluate((year) => {
		const section = document.querySelector(`section[aria-labelledby="year-${year}"]`);
		const bodyFontSize = parseFloat(getComputedStyle(document.body).fontSize);
		return [...(section?.querySelectorAll('.verdict') ?? [])].map((badge) => {
			const range = document.createRange();
			range.selectNodeContents(badge);
			const tops = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top)));
			const paragraph = badge.parentElement?.getBoundingClientRect();
			const own = badge.getBoundingClientRect();
			return {
				text: (badge.textContent ?? '').trim(),
				lines: tops.size,
				// A block of its own, at the paragraph's left edge, below the sentence's first line.
				ownLine:
					getComputedStyle(badge).display === 'block' &&
					paragraph !== undefined &&
					Math.abs(own.left - paragraph.left) < 1 &&
					own.top > paragraph.top + 1,
				fontSize: parseFloat(getComputedStyle(badge).fontSize),
				bodyFontSize
			};
		});
	}, year);
}

// The warm-up, so that no test pays for the dev server's first build of a page.
test.beforeAll(async ({ browser }) => {
	test.setTimeout(150_000);
	const page = await browser.newPage();
	for (const path of PATHS) {
		await page.goto(path);
		await expect(page.getByText(FOOTER_LINE)).toBeAttached({ timeout: 60_000 });
	}
	await page.close();
});

for (const scheme of SCHEMES) {
	for (const path of PATHS) {
		test(`${path} does not scroll sideways on the phone, in the ${scheme} scheme`, async ({
			page
		}) => {
			await page.addInitScript(
				([key, value]) => {
					localStorage.setItem(key, value);
				},
				[SCHEME_KEY, scheme] as const
			);
			// `/years` opens at the seeded year, which it need not show first (card #128).
			const response = await page.goto(seededAddress(path, () => year));
			expect(response?.status(), `${path} did not answer 200`).toBe(200);
			await expect(
				page.locator('html'),
				`${path} is not drawn in the ${scheme} scheme`
			).toHaveAttribute('data-theme', scheme);

			// The seeded content, so that an empty or failed page cannot pass.
			if (path === '/pace') {
				await expectSeeded(page, year, /As of (your latest flight|today), December 31:/);
				// `scripts/shell-verdict.js` relies on this line: it looks for `10,700 PQP` in the shell as
				// the one value `/pace` shows from the seed. A tier that the total reaches drops the line.
				await expect(
					page.locator(`section[aria-labelledby="year-${year}"]`),
					`The ${year} section lacks "10,700 PQP", which scripts/shell-verdict.js relies on to find the ` +
						'seed on /pace: a tier of the seed year may now be at or below the seed total, so the shell ' +
						'check would pass in silence. Choose another seeded value there.'
				).toContainText('10,700 PQP');
				await expect(
					page.locator(`section[aria-labelledby="year-${year}"]`),
					`The ${year} section says no PQP yet, so the seed is not in the database that the app reads`
				).not.toContainText('No PQP yet this year.');
			} else {
				await expectSeeded(page, year, '10,700.6');
			}

			// The footer comes from the status read, by its own read after the shell loads, and its
			// longest line could scroll the page sideways, so it MUST be drawn before the page is
			// measured.
			await expect(
				page.getByText(FOOTER_LINE),
				`${path} never showed the footer's "Latest backup:" line`
			).toBeVisible();
			await page.waitForFunction(pageIsSettled, SETTLED_NAMES);

			const { scrollWidth, viewportWidth, widest } = await measure(page);
			expect(viewportWidth, 'The viewport is not the iPhone 16 Pro width').toBe(402);
			expect(
				scrollWidth,
				`${path} scrolls sideways in the ${scheme} scheme: the page is ${scrollWidth}px wide in a ${viewportWidth}px viewport; the widest element is ${widest}`
			).toBeLessThanOrEqual(viewportWidth);

			if (path === '/pace') {
				const shown = await badges(page, year);
				expect(
					shown.length,
					`The ${year} section shows no verdict badge, so the seed no longer falls short of a tier`
				).toBeGreaterThan(0);
				for (const badge of shown) {
					expect(badge.lines, `The badge "${badge.text}" wraps on the phone`).toBe(1);
					expect(
						badge.ownLine,
						`The badge "${badge.text}" does not sit on its own line under its sentence`
					).toBe(true);
					expect(
						badge.fontSize,
						`The badge "${badge.text}" is smaller than the body's text`
					).toBeGreaterThanOrEqual(badge.bodyFontSize);
				}
			}
		});
	}
}
