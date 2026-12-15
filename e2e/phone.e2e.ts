// Fails when /pace or /years scrolls sideways on Terry's phone (card #74), or when a burndown rate's
// badge wraps or is missing there (cards #117 and #137).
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
// - On both pages, each burndown rate MUST have exactly one verdict badge, which MUST sit on its own
//   line under the rate's number, above the words that follow, at the body's size or larger, and
//   MUST NOT wrap (cards #117 and #137). Every badge in the year's section is read, not only those
//   in a rate, and one outside a rate fails. The seed year falls short of a tier, so the section
//   MUST show at least one rate and its badge, and a section with none fails.
// - The seed gives only Gold a rate, so a second set of tests serves fictional years, on dates far in
//   the future, in place of the years API's answer: usual rates, and rates of 12.34 and 0.00, far
//   from the usual. At 402 and at 1280 CSS pixels, on both pages, no rate MAY make the page scroll
//   sideways, and no number or badge MAY wrap; Silver's number MUST be larger than Gold's, and both
//   MUST be in the text colour and in Inter's own figures, not tabular ones. A screen reader MUST be
//   given each rate as one paragraph that says its name, number and verdict once. At 1280 the badge
//   MUST sit beside the number.
// - With enlarged text, neither page MAY scroll sideways: 150% of the usual size at 402 pixels, and
//   125% at 320. A badge is then wider than its column, so it wraps instead, and the test requires
//   one that does, so that text that did not grow fails instead of passing.
// - Before the tests, a warm-up visits each page once and waits up to a minute for its footer, as
//   `e2e/schemes.e2e.ts` does, because `npm run dev` builds a page's modules on its first visit.
//   On a slow runner that first build outlasted the 5-second wait of a test's first check, which
//   then failed with "element(s) not found" (card #117). The tests themselves keep the 5 seconds.
import { expect, test, type Page } from '@playwright/test';
import { seededAddress, seededYear } from '../scripts/page-paths.js';
import { RATE_NOTE, VERDICT_TEXT } from '../src/lib/pace-display.ts';
import { validateQualificationYears } from '../src/lib/qualification-years.ts';
import { pageIsSettled, SCHEME_KEY, SETTLED_NAMES, type Scheme } from '../src/lib/scheme.ts';
import { yearReportJson } from '../src/lib/server/years.ts';
import { yearReport } from '../src/lib/year-standing.ts';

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

/** A verdict badge of a burndown rate: whether it wraps, where it sits, and its text's size. */
interface Badge {
	text: string;
	/** The place in the section of the rate it belongs to, from 0, or -1 when it is in none. */
	rate: number;
	/** The number of lines its text is drawn on. */
	lines: number;
	/** True when it is a block at the left edge of its rate, under the number. */
	ownLine: boolean;
	/** True when it starts after the number's right edge, level with it. */
	beside: boolean;
	/** True when it ends above the words that come after the rate. */
	aboveWords: boolean;
	fontSize: number;
	bodyFontSize: number;
}

/** A burndown rate as it is drawn. */
interface Rate {
	/** Its whole text: its name, number and verdict. */
	text: string;
	number: { lines: number; fontSize: number; inkColour: boolean; figures: string };
}

/** What a year's section draws, in the page's order. */
interface Drawn {
	rates: Rate[];
	/** Every verdict badge in the section, whether or not a rate holds it. */
	badges: Badge[];
}

async function drawn(page: Page, year: number): Promise<Drawn> {
	return page.evaluate((year) => {
		const section = document.querySelector(`section[aria-labelledby="year-${year}"]`);
		const body = getComputedStyle(document.body);
		const lines = (element: Element) => {
			const range = document.createRange();
			range.selectNodeContents(element);
			return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
		};
		const numberOf = (rate: Element) => {
			const number = rate.querySelector('.number');
			if (number === null) throw new Error(`A rate of ${year} has no number.`);
			return number;
		};
		const all = [...(section?.querySelectorAll('.burndown') ?? [])];
		return {
			rates: all.map((rate) => {
				const number = numberOf(rate);
				const style = getComputedStyle(number);
				return {
					text: rate.textContent ?? '',
					number: {
						lines: lines(number),
						fontSize: parseFloat(style.fontSize),
						inkColour: style.color === body.color,
						figures: style.fontVariantNumeric
					}
				};
			}),
			badges: [...(section?.querySelectorAll('.verdict') ?? [])].map((badge) => {
				const rate = badge.closest('.burndown');
				const own = badge.getBoundingClientRect();
				const left = rate?.getBoundingClientRect().left;
				const digits = rate === null ? undefined : numberOf(rate).getBoundingClientRect();
				// The sentence on /pace, and the list of lines on /years.
				const words = rate?.parentElement?.nextElementSibling?.getBoundingClientRect();
				return {
					text: (badge.textContent ?? '').trim(),
					rate: rate === null ? -1 : all.indexOf(rate),
					lines: lines(badge),
					// A block of its own, at the rate's left edge, below the whole number.
					ownLine:
						getComputedStyle(badge).display === 'block' &&
						left !== undefined &&
						digits !== undefined &&
						Math.abs(own.left - left) < 1 &&
						own.top >= digits.bottom,
					beside:
						digits !== undefined &&
						own.left > digits.right &&
						own.top >= digits.top &&
						own.bottom <= digits.bottom,
					aboveWords: words !== undefined && own.bottom <= words.top,
					fontSize: parseFloat(getComputedStyle(badge).fontSize),
					bodyFontSize: parseFloat(body.fontSize)
				};
			})
		};
	}, year);
}

/**
 * Requires every badge in the section to be on one line, in its place by a rate's number and no
 * smaller than the body's text, and each rate to have exactly one.
 */
function expectBadges({ rates, badges }: Drawn, place: 'ownLine' | 'beside'): void {
	for (const badge of badges) {
		expect(Object.values(VERDICT_TEXT), 'A badge does not say a verdict').toContain(badge.text);
		expect(badge.lines, `The badge "${badge.text}" wraps`).toBe(1);
		expect(
			badge.rate,
			`A badge "${badge.text}" is outside every burndown rate`
		).toBeGreaterThanOrEqual(0);
		expect(
			badge[place],
			place === 'ownLine'
				? `The badge "${badge.text}" does not sit on its own line under its number`
				: `The badge "${badge.text}" does not sit beside its number`
		).toBe(true);
		expect(badge.aboveWords, `The badge "${badge.text}" is not above the tier's words`).toBe(true);
		expect(
			badge.fontSize,
			`The badge "${badge.text}" is smaller than the body's text`
		).toBeGreaterThanOrEqual(badge.bodyFontSize);
	}
	for (const [index, rate] of rates.entries()) {
		expect(
			badges.filter((badge) => badge.rate === index),
			`"${rate.text}" does not have exactly one verdict badge`
		).toHaveLength(1);
	}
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

			const shown = await drawn(page, year);
			expect(
				shown.rates.length,
				`The ${year} section shows no burndown rate, so the seed no longer falls short of a tier`
			).toBeGreaterThan(0);
			expectBadges(shown, 'ownLine');
		});
	}
}

// Fictional years, as of 2098-01-02. Silver is 6,000 PQP and Gold 12,000.
const fictional = validateQualificationYears({
	years: [2098, 2099, 2100].map((activityYear) => ({
		activityYear,
		statusYear: activityYear + 1,
		source: 'https://example.com/fictional-thresholds',
		checked: '2097-01-01',
		tiers: {
			silver: { pqp: 6000, unitedFlights: 4 },
			gold: { pqp: 12000, unitedFlights: 4 }
		}
	}))
});
if (!fictional.ok) throw new Error(fictional.errors.join('\n'));
const { years: fictionalYears } = fictional;

/** A fictional year with one made-up flight. */
function report(year: number, departureDate: string, pqp: number) {
	const entry = fictionalYears.find((each) => each.activityYear === year) ?? null;
	return yearReport(year, [{ departureDate, pqp, pqf: false }], [], entry, '2098-01-02');
}

// 2098's rates are far over the usual, 2099's are the usual, and 2100's are as low as they go.
const REPORTS = [
	report(2098, '2098-01-02', 406),
	report(2099, '2099-08-14', 4087),
	report(2100, '2100-12-30', 1)
];

/** What each fictional year's rates say, Silver's and then Gold's. */
const SAYS: Readonly<Record<number, string[]>> = {
	2098: ['Silver burndown rate 12.34 On pace.', 'Gold burndown rate 6.17 On pace.'],
	2099: [
		'Silver burndown rate 1.10 Behind pace: book more travel.',
		'Gold burndown rate 0.55 Behind pace: book more travel.'
	],
	2100: [
		'Silver burndown rate 0.00 Behind pace: book more travel.',
		'Gold burndown rate 0.00 Behind pace: book more travel.'
	]
};

/** Opens a page on the fictional years and waits until it is settled, with its footer drawn. */
async function openFictional(page: Page, address: string): Promise<void> {
	const body = [...REPORTS].reverse().map(yearReportJson);
	await page.route('**/api/*/years', (route) => route.fulfill({ json: body }));
	await page.goto(address);
	await expect(page.getByText(RATE_NOTE)).toBeVisible();
	await expect(page.getByText(FOOTER_LINE)).toBeVisible();
	await page.waitForFunction(pageIsSettled, SETTLED_NAMES);
}

/** Requires the page not to scroll sideways in its viewport. */
async function expectNoSidewaysScroll(page: Page, address: string): Promise<void> {
	const { scrollWidth, viewportWidth, widest } = await measure(page);
	expect(viewportWidth).toBe(page.viewportSize()?.width);
	expect(
		scrollWidth,
		`${address} scrolls sideways: the page is ${scrollWidth}px wide in a ${viewportWidth}px viewport; the widest element is ${widest}`
	).toBeLessThanOrEqual(viewportWidth);
}

/** Opens a page on the fictional years and requires every rate of `years` as it should be drawn. */
async function expectRates(
	page: Page,
	address: string,
	years: number[],
	place: 'ownLine' | 'beside'
): Promise<void> {
	await openFictional(page, address);
	await expectNoSidewaysScroll(page, address);

	for (const year of years) {
		const shown = await drawn(page, year);
		expect(shown.rates.map((rate) => rate.text)).toEqual(SAYS[year]);
		expectBadges(shown, place);
		for (const { text, number } of shown.rates) {
			expect(number.lines, `The number of "${text}" wraps`).toBe(1);
			expect(number.inkColour, `The number of "${text}" is not in the text colour`).toBe(true);
			expect(number.figures, `The number of "${text}" is in tabular figures`).toBe('normal');
		}
		const [silver, gold] = shown.rates;
		expect(
			silver.number.fontSize,
			`${year}'s Silver number is not larger than its Gold one`
		).toBeGreaterThan(gold.number.fontSize);
		// What a screen reader is given: one paragraph, with each part once and no other name.
		const paragraphs = page.locator(`section[aria-labelledby="year-${year}"] .burndown`);
		for (const [index, says] of SAYS[year].entries()) {
			expect(await paragraphs.nth(index).ariaSnapshot()).toBe(
				`- paragraph: ${says.includes(': ') ? JSON.stringify(says) : says}`
			);
		}
	}
}

/** Both pages' checks of the fictional years, at the width that is set. */
function rateTests(width: number, place: 'ownLine' | 'beside'): void {
	test(`/pace draws every burndown rate and its badge at ${width} pixels`, async ({ page }) => {
		await expectRates(page, '/pace', [2098, 2099, 2100], place);
	});
	for (const year of [2098, 2099, 2100]) {
		test(`/years draws the burndown rates of ${year} at ${width} pixels`, async ({ page }) => {
			await expectRates(page, `/years?year=${year}`, [year], place);
		});
	}
}

rateTests(402, 'ownLine');

// Text enlarged by the reader, as a share of the root's usual size, at the phone's width and at the
// narrowest a page is checked at.
for (const { width, percent } of [
	{ width: 402, percent: 150 },
	{ width: 320, percent: 125 }
]) {
	for (const path of PATHS) {
		test(`${path} does not scroll sideways at ${width} pixels with ${percent}% text`, async ({
			page
		}) => {
			await page.setViewportSize({ width, height: 874 });
			const address = path === '/years' ? '/years?year=2099' : path;
			await openFictional(page, address);
			await page.addStyleTag({ content: `html { font-size: ${percent}%; }` });
			await expectNoSidewaysScroll(page, address);
			// What the test rests on: a badge too wide for its column, which wraps rather than widen it.
			const { badges } = await drawn(page, 2099);
			expect(
				badges.map((badge) => badge.lines > 1 && badge.bodyFontSize === (16 * percent) / 100),
				'No badge is too wide for its column, so the test shows nothing'
			).toEqual([true, true]);
		});
	}
}

test.describe('on a computer', () => {
	test.use({ viewport: { width: 1280, height: 900 }, isMobile: false, hasTouch: false });
	rateTests(1280, 'beside');
});
