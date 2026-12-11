// Fails when /pace or /years scrolls sideways on Terry's phone (card #74).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - A page scrolls sideways when `document.documentElement.scrollWidth` is greater than the
//   viewport's width, which `playwright.config.ts` sets to the iPhone 16 Pro's 402 CSS pixels. The
//   failure names the page and the widest element, so that the cause is not a hunt.
// - The pages read the local database, which `npm run e2e` seeds with the fictional rows of
//   `e2e/seed.sql`, so the widest real values are on the page. A page that shows nothing would pass
//   vacuously, so each test also requires the seeded content, and fails loudly without it.
import { expect, test, type Page } from '@playwright/test';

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
			if (right > widest.right) {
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

for (const path of ['/pace', '/years']) {
	test(`${path} does not scroll sideways on the phone`, async ({ page }) => {
		const response = await page.goto(path);
		expect(response?.status(), `${path} did not answer 200`).toBe(200);

		// The seeded content, so that an empty or failed page cannot pass. 2027 is paced until 2027 ends
		// in UTC; after that, the pace page shows no year and this fails, and the seed's dates and the
		// thresholds in src/lib/qualification-years.json need the next year.
		if (path === '/pace') {
			await expect(
				page.locator('section[aria-labelledby^="year-"]').first(),
				'/pace shows no paced year'
			).toBeVisible();
		} else {
			await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
			await expect(page.locator('body')).toContainText('2027');
		}

		const { scrollWidth, viewportWidth, widest } = await measure(page);
		expect(viewportWidth, 'The viewport is not the iPhone 16 Pro width').toBe(402);
		expect(
			scrollWidth,
			`${path} scrolls sideways: the page is ${scrollWidth}px wide in a ${viewportWidth}px viewport; the widest element is ${widest}`
		).toBeLessThanOrEqual(viewportWidth);
	});
}
