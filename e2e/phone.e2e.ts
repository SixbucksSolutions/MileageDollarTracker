// Fails when /pace or /years scrolls sideways on Terry's phone (card #74), when a tier's badge wraps,
// is missing or is out of place there (cards #117 and #141), or when the phone shows what only a
// computer MAY show (card #141).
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
//   the guard fail only when no year from today on has thresholds. `/pace` says that Silver is met
//   as of April 17 of the seed year, the date of the seed's fourth flight, with a safety margin of
//   78%, the seed's total over Silver's 6,000 PQP. An unseeded paced year has no PQP, so it says
//   neither. `/years` shows one year at a time, the year of today first (card #128),
//   so the test opens it at the seed year, `/years?year=<seed year>`, by `seededAddress` of
//   scripts/page-paths.js, and does not depend on today's date. There it says `10,700.6` for the
//   year's total PQP. The thresholds alone give the seed year's section, so a heading proves nothing.
//   Each test also waits for the footer's `Latest backup:` line before it measures, because the
//   footer arrives by its own read, the status read, and not with the page's data, and then for
//   the page to be settled, shown and done fading in (`pageIsSettled` in src/lib/scheme.ts, card
//   #123), so that nothing is measured mid-fade.
// - Each page is checked in both colour schemes (v1.02, card #117), dark and light, chosen as the
//   toggle chooses them, by the scheme's key in `localStorage` before the page loads, and the
//   test requires the html element to carry that scheme before it measures.
// - On both pages, each tier MUST have exactly one badge, which MUST NOT wrap and MUST be at the
//   body's size or larger (cards #117 and #141). It MUST stand beside its tier's name, at one place
//   from the left for every tier, and on /years the two are the tier's heading, over its line and
//   its detail (card #143). A met tier's date MUST stand beside the badge, and a tier's line MUST
//   start under it, at the left, and MUST NOT wrap at the usual text size (card #142). Every badge in
//   the year's section is read, and one outside a tier fails. The seed year MUST show Met and
//   Impossible, so that the contrast check, which opens the same year, sees both.
// - A second set of tests serves fictional years, on dates far in the future, in place of the years
//   API's answer, which have every badge and every line between them, the longest margins included,
//   and a projected share of 0%, 85%, 105%, 110% and 119%, the largest there is. At 402 and at 1280
//   CSS pixels, on both pages, each tier MUST say what card #141's table says, with card #142's
//   share of the required PQP under `Fly more`, and a screen reader MUST be given its paragraphs in
//   that order, in normal case, once.
// - With enlarged text, neither page MAY scroll sideways: 150% of the usual size at 402 pixels, and
//   125% at 320. A met tier's date is then too wide for its place beside the badge, so it drops under,
//   and the test requires that, so that text that did not grow fails instead of passing. /years
//   MUST NOT scroll at 175% at 402 pixels either (card #143). At 250% at 320 pixels the badge
//   `Impossible` is wider than the page's column, and it MUST break rather than scroll /pace
//   sideways.
// - Under 1024 CSS pixels, /years MUST show no United-operated flights, no words about what is
//   booked after a total, no tier's PQP against its threshold and no standing without the booked
//   flights, to the eye or to a screen reader, and MUST NOT leave a rule, a gap or words about them
//   behind, and from 1024 it MUST show them all (cards #141 and #143). Both sides of the
//   breakpoint are checked. /pace MUST NOT name the flights at any width.
// - Before the tests, a warm-up visits each page once and waits up to a minute for its footer, as
//   `e2e/schemes.e2e.ts` does, because `npm run dev` builds a page's modules on its first visit.
//   On a slow runner that first build outlasted the 5-second wait of a test's first check, which
//   then failed with "element(s) not found" (card #117). The tests themselves keep the 5 seconds.
import { expect, test, type Page } from '@playwright/test';
import { seededAddress, seededYear } from '../scripts/page-paths.js';
import { BADGE_TEXT } from '../src/lib/pace-display.ts';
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

/** A tier's badge, where it sits and the size of its text. */
interface Badge {
	text: string;
	/** The place in the section of the tier it belongs to, from 0, or -1 when it is in none. */
	tier: number;
	/** The number of lines its text is drawn on. */
	lines: number;
	capitals: boolean;
	left: number;
	fontSize: number;
	bodyFontSize: number;
}

/** A tier of a year as it is drawn, with where its parts sit. A part it lacks is null. */
interface Tier {
	/** Its paragraphs' text: the badge's, with the name and date it has, and its line's. */
	says: string[];
	/** True when the badge starts after the tier's name, level with it. */
	besideName: boolean | null;
	/** True when the name, the badge and the date are an h3, with the line outside it. */
	headed: boolean;
	/** True when the tier's detail starts under its badge and its line, or is not shown or not there. */
	detailUnder: boolean;
	/** True when the date starts after the badge, level with it. */
	dateBeside: boolean | null;
	/** True when the line starts at the tier's left edge, below the whole badge. */
	lineUnder: boolean | null;
	/** The number of lines the line's text is drawn on. */
	lineLines: number | null;
}

/** What a year's section draws, in the page's order. */
interface Drawn {
	tiers: Tier[];
	/** Every badge in the section, whether or not a tier holds it. */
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
		const box = (element: Element | null | undefined) => element?.getBoundingClientRect();
		const level = (a: DOMRect, b: DOMRect) => {
			const middle = b.top + b.height / 2;
			return middle > a.top && middle < a.bottom;
		};
		const all = [...(section?.querySelectorAll('.status') ?? [])];
		return {
			tiers: all.map((status) => {
				const own = status.getBoundingClientRect();
				const badge = box(status.querySelector('.badge'));
				const name = box(status.querySelector('.name'));
				const date = box(status.querySelector('.as-of'));
				const next = status.nextElementSibling;
				const line = next?.matches('p.line') ? next : null;
				const under = box(line);
				const detail = status.parentElement?.querySelector('.detail');
				const detailTop = detail?.getClientRects()[0]?.top ?? Infinity;
				return {
					says: [status, line].flatMap((part) => (part === null ? [] : (part.textContent ?? ''))),
					besideName:
						name === undefined || badge === undefined
							? null
							: badge.left > name.right && level(name, badge),
					headed: status.tagName === 'H3',
					detailUnder: detailTop >= Math.max(own.bottom, under?.bottom ?? 0),
					dateBeside:
						date === undefined || badge === undefined
							? null
							: date.left > badge.right && level(badge, date),
					lineUnder:
						under === undefined || badge === undefined
							? null
							: Math.abs(under.left - own.left) < 1 && under.top >= badge.bottom,
					lineLines: line === null ? null : lines(line)
				};
			}),
			badges: [...(section?.querySelectorAll('.badge') ?? [])].map((badge) => {
				const status = badge.closest('.status');
				const style = getComputedStyle(badge);
				return {
					text: badge.textContent ?? '',
					tier: status === null ? -1 : all.indexOf(status),
					lines: lines(badge),
					capitals: style.textTransform === 'uppercase',
					left: badge.getBoundingClientRect().left,
					fontSize: parseFloat(style.fontSize),
					bodyFontSize: parseFloat(body.fontSize)
				};
			})
		};
	}, year);
}

/**
 * Requires a year's two tiers to have one badge each, on one line, in capitals, in its place and no
 * smaller than the body's text, with the date beside it and the line under it, on one line.
 */
function expectBadges({ tiers, badges }: Drawn, path: string): void {
	expect(tiers, 'The year does not show two tiers').toHaveLength(2);
	for (const badge of badges) {
		expect(Object.values(BADGE_TEXT), 'A badge does not say a status').toContain(badge.text);
		expect(badge.lines, `The badge "${badge.text}" wraps`).toBe(1);
		expect(badge.tier, `A badge "${badge.text}" is outside every tier`).toBeGreaterThanOrEqual(0);
		expect(badge.capitals, `The badge "${badge.text}" is not in capitals`).toBe(true);
		expect(
			badge.fontSize,
			`The badge "${badge.text}" is smaller than the body's text`
		).toBeGreaterThanOrEqual(badge.bodyFontSize);
		expect(
			Math.abs(badge.left - badges[0].left),
			`The badge "${badge.text}" does not start where the one above it does`
		).toBeLessThan(0.5);
	}
	for (const [index, tier] of tiers.entries()) {
		const says = tier.says.join(' / ');
		expect(
			badges.filter((badge) => badge.tier === index),
			`"${says}" does not have exactly one badge`
		).toHaveLength(1);
		expect(tier.besideName, `The badge of "${says}" is not beside the tier's name`).toBe(true);
		expect(tier.headed, `"${says}" is a heading on /years alone`).toBe(path === '/years');
		expect(tier.detailUnder, `The detail of "${says}" is not under its badge and line`).toBe(true);
		expect(tier.dateBeside, `The date of "${says}" is not beside its badge`).not.toBe(false);
		expect(tier.lineUnder, `The line of "${says}" is not under its badge`).not.toBe(false);
		expect(tier.lineLines ?? 1, `The line of "${says}" wraps`).toBe(1);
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
				await expectSeeded(page, year, `as of ${year}-04-17`);
				// `scripts/shell-verdict.js` looks for this text in the shell, as the one value `/pace`
				// shows from the seed.
				await expect(
					page.locator(`section[aria-labelledby="year-${year}"]`),
					`The ${year} section lacks "Safety margin: 78%", which scripts/shell-verdict.js relies on ` +
						'to find the seed on /pace: the seed total or Silver may have changed, so the shell ' +
						'check would pass in silence. Choose another seeded value there.'
				).toContainText('Safety margin: 78%');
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
				shown.badges.map((badge) => badge.text),
				`The ${year} section does not show Met and Impossible, so the contrast check misses one`
			).toEqual(['Met', 'Impossible']);
			expectBadges(shown, path);
		});
	}
}

// Fictional years, as of 2098-06-01. Silver is 6,000 PQP and Gold 12,000.
const TODAY = '2098-06-01';
const YEARS = [2098, 2099, 2100, 2101, 2102, 2103, 2104, 2105];
const fictional = validateQualificationYears({
	years: YEARS.map((activityYear) => ({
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

/**
 * A fictional year with made-up flights, each a date and its PQP, and so much PQP from activity in the
 * months of 2097 that are in the last 12. In a year after 2098 the estimate is the sum of them all,
 * because such a year has all its months left for activity, and no flight was flown to project.
 */
function report(year: number, history: number, ...flights: [string, number][]) {
	const entry = fictionalYears.find((each) => each.activityYear === year) ?? null;
	return yearReport(
		year,
		flights.map(([day, pqp]) => ({ departureDate: `${year}-${day}`, pqp, pqf: true })),
		history === 0
			? []
			: [
					{
						date: '2097-12-01',
						description: 'Fictional activity',
						pqpTenths: history * 10,
						pqf: 0,
						annualRecurring: false
					}
				],
		entry,
		TODAY
	);
}

const REPORTS = [
	// A flight booked after today is the one that meets Silver, so the year has every part that only
	// a computer shows.
	report(2098, 0, ['01-10', 1900], ['02-20', 1900], ['04-05', 1900], ['09-14', 1800]),
	report(2099, 2513, ['08-14', 4087]),
	report(2100, 0, ['12-30', 1]),
	report(2101, 364_000, ['01-01', 1000]),
	report(2102, 0, ['03-14', 0]),
	report(2103, 10_080, ['03-14', 2520]),
	report(2104, 2550, ['07-01', 2550]),
	report(2105, 5712, ['03-14', 1428])
];

/** What each fictional year's tiers say, Silver's and then Gold's, without their names. */
const SAYS: Readonly<Record<number, string[][]>> = {
	2098: [['Met as of 2098-09-14', 'Safety margin: 25%'], ['Impossible']],
	2099: [['Fly more', 'Projected: 110% of required PQP'], ['Impossible']],
	2100: [['Fly more', 'Projected: 0% of required PQP'], ['Impossible']],
	2101: [
		['On pace', 'Projected safety margin: 5,983%'],
		['On pace', 'Projected safety margin: 2,941%']
	],
	2102: [['Fly more'], ['Impossible']],
	2103: [
		['On pace', 'Projected safety margin: 110%'],
		['Fly more', 'Projected: 105% of required PQP']
	],
	2104: [['Fly more', 'Projected: 85% of required PQP'], ['Impossible']],
	2105: [['Fly more', 'Projected: 119% of required PQP'], ['Impossible']]
};

/** Opens a page on the fictional years and waits until it is settled, with its footer drawn. */
async function openFictional(page: Page, address: string): Promise<void> {
	const body = [...REPORTS].reverse().map(yearReportJson);
	await page.route('**/api/*/years', (route) => route.fulfill({ json: body }));
	await page.goto(address);
	await expect(page.locator('section .badge').first()).toBeVisible();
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

/** Opens a page on the fictional years and requires every tier of `years` as it should be drawn. */
async function expectTiers(page: Page, path: string, years: number[]): Promise<void> {
	const address = path === '/years' ? `/years?year=${years[0]}` : path;
	await openFictional(page, address);
	await expectNoSidewaysScroll(page, address);

	for (const year of years) {
		const says = SAYS[year].map(([status, ...line], index) => [
			`${['Silver', 'Gold'][index]}: ${status}`,
			...line
		]);
		const shown = await drawn(page, year);
		expect(shown.tiers.map((tier) => tier.says)).toEqual(says);
		expectBadges(shown, path);
		// What a screen reader is given: each tier's parts in order, each part once.
		const parts = page.locator(`section[aria-labelledby="year-${year}"] :is(.status, p.line)`);
		const heard: string[] = [];
		for (const part of await parts.all()) heard.push(await part.ariaSnapshot());
		expect(heard.map(heardText)).toEqual(says.flat());
	}
}

/**
 * The text of a paragraph's or a heading's accessibility snapshot, in its order: one line for the
 * whole, which holds a paragraph's text when it has nothing else, and one line for each part inside
 * it, in quotes when the text has a colon. A part with a role of its own, such as an image, fails.
 */
function heardText(snapshot: string): string {
	return snapshot
		.split('\n')
		.flatMap((line, index) => {
			// A heading's own line has its name, which its parts then give again in this snapshot only.
			if (index === 0 && /^- '?heading ".*" \[level=3\]'?:$/.test(line)) return [];
			const match = /^\s*- (?:paragraph|strong|text):(?: (.*))?$/.exec(line);
			if (match === null) throw new Error(`A paragraph is heard as more than text: ${snapshot}`);
			const text = match[1] ?? '';
			return text.startsWith('"') ? [JSON.parse(text) as string] : text === '' ? [] : [text];
		})
		.join(' ');
}

/** Both pages' checks of the fictional years, at the width that is set. */
function tierTests(width: number): void {
	test(`/pace draws every tier's badge and line at ${width} pixels`, async ({ page }) => {
		await expectTiers(page, '/pace', YEARS);
	});
	test(`/pace never names the United-operated flights at ${width} pixels`, async ({ page }) => {
		await openFictional(page, '/pace');
		expect(await page.locator('body').innerText()).not.toMatch(/United|[Ww]ithout/);
		expect(await page.locator('body').ariaSnapshot()).not.toMatch(/United|[Ww]ithout/);
	});
	for (const year of YEARS) {
		test(`/years draws the badges and lines of ${year} at ${width} pixels`, async ({ page }) => {
			await expectTiers(page, '/years', [year]);
		});
	}
}

tierTests(402);

// Text enlarged by the reader, as a share of the root's usual size, at the phone's width and at the
// narrowest a page is checked at.
for (const { path, width, percent } of [
	{ path: '/pace', width: 402, percent: 150 },
	{ path: '/years', width: 402, percent: 150 },
	{ path: '/years', width: 402, percent: 175 },
	{ path: '/pace', width: 320, percent: 125 },
	{ path: '/years', width: 320, percent: 125 },
	{ path: '/pace', width: 320, percent: 250 }
]) {
	test(`${path} does not scroll sideways at ${width} pixels with ${percent}% text`, async ({
		page
	}) => {
		await page.setViewportSize({ width, height: 874 });
		const address = path === '/years' ? '/years?year=2098' : path;
		await openFictional(page, address);
		await page.addStyleTag({ content: `html { font-size: ${percent}%; }` });
		await expectNoSidewaysScroll(page, address);
		// What the test rests on: text that grew, and a date with no room beside its badge, or a badge
		// with no room in the column, which breaks rather than widen it.
		const { tiers, badges } = await drawn(page, 2098);
		expect(badges.map((badge) => badge.fontSize)).toEqual(
			[percent, percent].map((each) => (16 * each) / 100)
		);
		expect(tiers[0].dateBeside, 'The date fits beside its badge, so the test shows nothing').toBe(
			false
		);
		const impossible = badges.find((badge) => badge.text === 'Impossible');
		expect(impossible?.lines, 'The lines of the badge "Impossible"').toBe(percent === 250 ? 2 : 1);
	});
}

/** What /years shows of the parts that only a computer's width shows. */
async function computerParts(page: Page) {
	return page.evaluate(() => {
		const section = document.querySelector('section');
		if (section === null) throw new Error('No year is shown.');
		const shown = (element: Element | null | undefined) =>
			element !== null && element !== undefined && element.getClientRects().length > 0;
		const bottom = (element: Element) => element.getBoundingClientRect().bottom;
		const all = [...section.querySelectorAll('*')].filter(shown);
		// What names the United-operated flights among the totals and with the checks.
		const flights = [...section.querySelectorAll('dt, .label')].filter(
			(each) => shown(each) && each.textContent?.startsWith('United-operated')
		);
		const without = [...section.querySelectorAll('h3')].find((h3) =>
			h3.textContent?.startsWith('Without booked flights')
		);
		const list = section.querySelector('dl');
		const values = [...(list?.querySelectorAll('dd') ?? [])].filter(shown);
		if (list === null || values.length === 0) throw new Error('The totals are missing.');
		return {
			marked: section.ownerDocument.querySelectorAll('.computer-only').length,
			flights: flights.length,
			booked: [...section.querySelectorAll('.number + span')].filter(
				(each) => shown(each) && each.textContent?.startsWith('of which')
			).length,
			details: [...section.querySelectorAll('.detail')].filter(shown).length,
			checks: shown(section.querySelector('[role="img"]')),
			without: shown(without) && shown(without?.nextElementSibling),
			firstLine: (document.querySelector('h1 + p') as HTMLElement).innerText,
			/** The rules drawn in the year: one above each part, and the projected PQP's. */
			rules: all.filter((element) => parseFloat(getComputedStyle(element).borderTopWidth) > 0)
				.length,
			/** The space under the last value of the totals, inside their list. */
			underTotals: Math.round(bottom(list) - Math.max(...values.map(bottom))),
			/** The space under the last thing drawn in the year, inside the year. */
			underYear: Math.round(
				bottom(section) - Math.max(...all.filter((e) => e.childElementCount === 0).map(bottom))
			)
		};
	});
}

/** The test of those parts on one side of the breakpoint or the other. */
function computerOnlyTest(width: number): void {
	const computer = width >= 1024;
	test(`/years ${computer ? 'shows' : 'hides'} what is for planning at ${width} pixels`, async ({
		page
	}) => {
		await page.setViewportSize({ width, height: 900 });
		await openFictional(page, '/years?year=2098');
		expect(await computerParts(page)).toEqual({
			// The words of the first line and after the PQP from flights, the checks, the projected PQP,
			// each tier's detail and the words after its PQP earned, and the standing.
			marked: 9,
			flights: computer ? 1 : 0,
			booked: computer ? 1 : 0,
			details: computer ? 2 : 0,
			checks: computer,
			without: computer,
			firstLine:
				`Booked: flights dated after ${TODAY}, which is today in UTC. Booked flights count in ` +
				'every total and standing below' +
				(computer ? ', except under the heading that says without them.' : '.'),
			// Silver and Gold have a rule each, and so does the standing. The projected PQP has one above
			// its last row, in two parts.
			rules: computer ? 5 : 2,
			underTotals: 0,
			underYear: 0
		});
		const seen = await page.locator('body').innerText();
		const heard = await page.locator('body').ariaSnapshot();
		for (const text of [seen, heard]) {
			if (computer) {
				expect(text).toContain('United-operated flights');
				expect(text).toContain('Without booked flights: 5,700 PQP');
				expect(text).toContain('United-operated flights short by 1');
				expect(text).toContain('(125%, 1,500 PQP over)');
				// The label of a tier's row, and not the heading `PQP Earned/Booked`, which a phone shows.
				expect(text).toContain('Earned:');
			} else {
				expect(text).not.toMatch(/United|[Ww]ithout|is booked|Needed|Earned:/);
			}
		}
		if (computer) expect(heard).toContain('img "United-operated flights: 4 of 4, met"');
	});
}

computerOnlyTest(402);

test.describe('on a computer', () => {
	test.use({ viewport: { width: 1280, height: 900 }, isMobile: false, hasTouch: false });
	tierTests(1280);
	for (const width of [1023, 1024, 1280]) computerOnlyTest(width);
});
