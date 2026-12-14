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
//   The seed year is the activity year that contains today in UTC if it has thresholds, and
//   otherwise the earliest later one (`scripts/seed-year.js`). The seed script writes the year it used to
//   `.cloudflare/e2e-seed-year.txt` and this file reads it, rather than work it out again, so a
//   job that crosses midnight UTC on December 31 does not seed one year and test the next. The
//   date makes the guard fail only when no year from today on has thresholds. The seed's latest
//   flight is December 31, which pins the pace's date there on every day of the year. `/pace`
//   says `As of your latest flight, December 31:`, or `As of today, December 31:` on that day
//   itself, and an unseeded paced year says the latter that day too, so `/pace` also requires that
//   the section does not say `No PQP yet this year.`, which an unseeded year always says and the
//   seeded one never does. `/years` says `10,700.6` for the PQP in all. The thresholds alone give
//   the sections of the other years, and the seed year's section too, so a heading proves nothing.
//   Each test also waits for the footer's `Latest backup:` line before it measures, because the
//   footer arrives by its own read, the status read, and not with the page's data.
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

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

/** The year the seed script seeded, from the file it wrote, so that this run does not work it out again. */
function seededYear(): number {
	const file = new URL('../.cloudflare/e2e-seed-year.txt', import.meta.url);
	let text: string;
	try {
		text = readFileSync(file, 'utf8').trim();
	} catch {
		throw new Error(
			'The seed year file .cloudflare/e2e-seed-year.txt is missing: run npm run db:migrate:local and npm run e2e:seed first.'
		);
	}
	const value = Number(text);
	if (!Number.isInteger(value)) {
		throw new Error(
			`The seed year file holds ${JSON.stringify(text)}, not a year: run npm run e2e:seed.`
		);
	}
	return value;
}

const year = seededYear();

for (const path of ['/pace', '/years']) {
	test(`${path} does not scroll sideways on the phone`, async ({ page }) => {
		const response = await page.goto(path);
		expect(response?.status(), `${path} did not answer 200`).toBe(200);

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

		// The footer comes from the status read, by its own read after the shell loads, and its longest
		// line could scroll the page sideways, so it MUST be drawn before the page is measured.
		await expect(
			page.getByText(/^Latest backup:/),
			`${path} never showed the footer's "Latest backup:" line`
		).toBeVisible();

		const { scrollWidth, viewportWidth, widest } = await measure(page);
		expect(viewportWidth, 'The viewport is not the iPhone 16 Pro width').toBe(402);
		expect(
			scrollWidth,
			`${path} scrolls sideways: the page is ${scrollWidth}px wide in a ${viewportWidth}px viewport; the widest element is ${widest}`
		).toBeLessThanOrEqual(viewportWidth);
	});
}
