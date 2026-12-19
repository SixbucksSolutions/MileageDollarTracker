// Fails when a page for a computer shows a phone more than its heading, a line and a link, or shows a
// computer less than its page (E1.08-T01-S02, card #190).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - Every page of `PATHS` in scripts/page-paths.js except `/pace` and `/years` is for a computer: the
//   pages under `/flights`, `/activity`, `/tickets` and `/export`. Each is opened in both colour
//   schemes, chosen as the toggle chooses them, by the scheme's key in `localStorage` before the page
//   loads, with the same page, and the test requires the html element to carry that scheme.
// - At 402 CSS pixels, the phone, the page MUST show its `h1`, then `This page is for a computer.`,
//   then a link `Go to Pace` to `/pace`, and nothing else of the page, to the eye, to the keyboard or
//   to a screen reader (Terry, 2026-12-18). So the visible text of the `main` element is those three
//   lines, the link is the only element in it that takes focus, and its accessibility tree holds the
//   heading, the line and the link alone. The page MUST NOT scroll sideways, at 402 pixels with the
//   text enlarged to 150%, or at 320 pixels with it at 125%, as e2e/phone.e2e.ts tests /pace and
//   /years.
// - At 1280 pixels, a computer, the page MUST be as it was: it shows its own content, which a text
//   of each page names in `SHOWS`, and not the line.
// - A page added to `PATHS` MUST have an entry in `SHOWS`, or this file fails on it, so that a new page
//   cannot go unchecked.
// - The seeded rows are the fictional ones of `e2e/seed.sql`, and a page that has an id uses the id
//   that scripts/page-paths.js gives it.
import { expect, test, type Page } from '@playwright/test';
import { PATHS, seededAddress } from '../scripts/page-paths.js';
import { pageIsSettled, SCHEME_KEY, SETTLED_NAMES, type Scheme } from '../src/lib/scheme.ts';

const LINE = 'This page is for a computer.';
const LINK = 'Go to Pace';

const FOOTER_LINE = /^Latest backup:/;

const SCHEMES: readonly Scheme[] = ['dark', 'light'];

/** The pages for a computer: every page of `PATHS` but the two for a phone. */
const COMPUTER_PAGES = PATHS.filter((path) => path !== '/pace' && path !== '/years');

/** Each page's own `h1`, as scripts/check-contrast.js has them in `HEADINGS`. */
const HEADINGS: Readonly<Record<string, string>> = {
	'/flights': 'Flights',
	'/flights/new': 'Add a flight',
	'/flights/import': 'Import flights',
	'/activity': 'PQP activity',
	'/activity/new': 'Add PQP activity',
	'/tickets/new': 'New ticket',
	'/export': 'Export'
};

/** The heading of a page of `PATHS`: the edit pages each have one for their kind. */
function headingOf(path: string): string {
	if (path in HEADINGS) return HEADINGS[path];
	if (path.startsWith('/flights/')) return 'Edit flight';
	if (path.startsWith('/activity/')) return 'Edit PQP activity';
	if (path.startsWith('/tickets/')) return 'Edit ticket';
	throw new Error(`No heading is recorded for ${path} in e2e/computer-pages.e2e.ts.`);
}

/** A text that a computer sees on each page and a phone does not: a label, a button or a link. */
function showsOf(path: string): RegExp {
	if (path === '/flights' || path === '/flights/new') return /Add a flight|Departure date/;
	if (path.startsWith('/flights/')) return /Departure date|Activity CSV/;
	if (path === '/activity') return /Add PQP activity/;
	if (path.startsWith('/activity/')) return /Activity date/;
	if (path.startsWith('/tickets/')) return /Base airfare/;
	if (path === '/export') return /Create Export/;
	throw new Error(`No page text is recorded for ${path} in e2e/computer-pages.e2e.ts.`);
}

/** Opens a page in a scheme and waits until it is drawn, with its footer, and settled. */
async function open(page: Page, path: string, scheme: Scheme): Promise<void> {
	await page.addInitScript(
		([key, value]) => {
			localStorage.setItem(key, value);
		},
		[SCHEME_KEY, scheme] as const
	);
	const response = await page.goto(seededAddress(path));
	expect(response?.status(), `${path} did not answer 200`).toBe(200);
	await expect(
		page.locator('html'),
		`${path} is not drawn in the ${scheme} scheme`
	).toHaveAttribute('data-theme', scheme);
	await expect(page.getByText(FOOTER_LINE), `${path} never showed the footer`).toBeVisible();
	await expect(page.locator('main h1')).toHaveCount(1);
	await page.waitForFunction(pageIsSettled, SETTLED_NAMES);
}

/** Requires the page not to scroll sideways, and names the widest element when it does. */
async function expectNoSidewaysScroll(page: Page, where: string): Promise<void> {
	const { scrollWidth, viewportWidth, widest } = await page.evaluate(() => {
		let widest = { right: 0, text: 'no element' };
		for (const element of document.body.querySelectorAll('*')) {
			const right = element.getBoundingClientRect().right + window.scrollX;
			if (right >= widest.right) {
				const text = (element.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 60);
				widest = { right, text: `<${element.tagName.toLowerCase()}> text "${text}"` };
			}
		}
		return {
			scrollWidth: document.documentElement.scrollWidth,
			viewportWidth: document.documentElement.clientWidth,
			widest: widest.text
		};
	});
	expect(
		scrollWidth,
		`${where} scrolls sideways: ${scrollWidth}px wide in a ${viewportWidth}px viewport; the widest element is ${widest}`
	).toBeLessThanOrEqual(viewportWidth);
}

/**
 * What the main element shows: its lines of visible text, and what a keyboard or reader reaches. The
 * heading of a list takes focus from a script, with `tabindex="-1"`, and a Tab never reaches it.
 */
async function shown(page: Page) {
	const main = page.locator('main');
	const lines = (await main.innerText())
		.split('\n')
		.map((line) => line.trim())
		.filter((line) => line !== '');
	const focusable = await main.evaluate((element) => {
		const selector =
			'a[href], button, input, select, textarea, summary, dialog, [tabindex]:not([tabindex="-1"]), [contenteditable]';
		return [...element.querySelectorAll(selector)]
			.filter((each) => each.getClientRects().length > 0)
			.map((each) => each.textContent?.trim());
	});
	const tree = (await main.ariaSnapshot())
		.split('\n')
		.map((line) => line.trim())
		.filter((line) => line !== '');
	return { lines, focusable, tree };
}

test('the list of pages for a computer is the pages of PATHS but /pace and /years', () => {
	expect(COMPUTER_PAGES.length).toBeGreaterThanOrEqual(11);
	for (const path of COMPUTER_PAGES) {
		// Each has a heading and a text recorded here, so that a new page cannot go unchecked.
		expect(headingOf(path)).not.toBe('');
		expect(showsOf(path).source).not.toBe('');
	}
});

for (const scheme of SCHEMES) {
	for (const path of COMPUTER_PAGES) {
		test(`${path} shows a phone only its heading, the line and the link, in the ${scheme} scheme`, async ({
			page
		}) => {
			expect(page.viewportSize()?.width).toBe(402);
			await open(page, path, scheme);
			const heading = headingOf(path);
			const { lines, focusable, tree } = await shown(page);
			expect(lines, `${path} shows more than its heading, the line and the link`).toEqual([
				heading,
				LINE,
				LINK
			]);
			expect(focusable, `${path} lets the keyboard reach more than the link`).toEqual([LINK]);
			// The accessibility tree: the heading, the line, and the link with its address.
			expect(tree, `${path} gives a screen reader more than the three`).toEqual([
				'- main:',
				`- heading "${heading}" [level=1]`,
				`- paragraph: ${LINE}`,
				'- paragraph:',
				`- link "${LINK}":`,
				'- /url: /pace'
			]);
			await expect(page.getByRole('link', { name: LINK })).toHaveAttribute('href', '/pace');
			await expectNoSidewaysScroll(page, path);
			// The page's own content is still there to a computer, so a phone that shows less is not
			// a page that failed to draw: the header and the footer are the root layout's.
			await expect(page.getByText(FOOTER_LINE)).toBeVisible();

			await page.getByRole('link', { name: LINK }).click();
			await expect(page).toHaveURL(/\/pace$/);
		});

		test(`${path} shows a computer its page and not the line, in the ${scheme} scheme`, async ({
			page
		}) => {
			await page.setViewportSize({ width: 1280, height: 800 });
			await open(page, path, scheme);
			await expect(page.locator('main h1')).toHaveText(headingOf(path));
			await expect(
				page.locator('main').getByText(showsOf(path)).first(),
				`${path} lacks its own content at 1280 pixels`
			).toBeVisible();
			await expect(page.getByText(LINE)).toBeHidden();
			await expect(page.getByRole('link', { name: LINK })).toBeHidden();
			expect((await page.locator('main').innerText()).includes(LINE)).toBe(false);
		});
	}
}

// Text enlarged by the reader, at the phone's width and at the narrowest a page is checked at.
for (const { width, percent } of [
	{ width: 402, percent: 150 },
	{ width: 320, percent: 125 }
]) {
	for (const path of COMPUTER_PAGES) {
		test(`${path} does not scroll sideways at ${width} pixels with ${percent}% text`, async ({
			page
		}) => {
			await page.setViewportSize({ width, height: 874 });
			await open(page, path, 'dark');
			await page.addStyleTag({ content: `html { font-size: ${percent}%; }` });
			await expectNoSidewaysScroll(page, `${path} at ${width} pixels with ${percent}% text`);
			const size = await page
				.getByText(LINE)
				.evaluate((element) => getComputedStyle(element).fontSize);
			expect(size, 'The text did not grow, so the test shows nothing').toBe(
				`${(16 * percent) / 100}px`
			);
		});
	}
}
