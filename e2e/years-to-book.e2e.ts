// Checks the list of what is still to book under a FLY MORE tier of /years on a computer, and that a
// phone shows nothing of it, in WebKit (card #164).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - The years come from fictional reports on dates far in the future, served in place of the years
//   API's answer, so nothing here depends on today's date or on the seed. Between them they have each of
//   the four badges, a list of three rows, of two and of one, a FLY MORE tier with no past trip to list,
//   one with no PQP, a FLY MORE Gold, a finished year and a year with no thresholds.
// - Only a tier whose badge is Fly more MAY have the list. An Impossible Gold MUST have none, though the
//   pace gives what to book for it, which the test requires of its own years first.
// - From 1024 pixels the list MUST say the PQP to book and each cabin's trips in the words the card
//   gives, and a screen reader MUST be given the heading as a term, and in its definition each row as a
//   term with its count and words.
// - The counts' right edges MUST be level, with a count of two digits or more beside one of a single
//   digit, and the counts alone MUST be in tabular figures. The words after the counts MUST start level.
// - The list MUST stand between the tier's bar and its detail, as far from each as the bar is from the
//   badge's line.
// - Under 1024 pixels the page MUST be the same to the pixel as the page without the list, and neither
//   its text nor what a screen reader is given MAY name it.
// - /years MUST NOT scroll sideways at any of the widths, with the text at 100% or at 200%.
import { expect, test, type Page } from '@playwright/test';
import { validateQualificationYears } from '../src/lib/qualification-years.ts';
import { pageIsSettled, SETTLED_NAMES } from '../src/lib/scheme.ts';
import { yearReportJson } from '../src/lib/server/years.ts';
import type { TripCabin } from '../src/lib/trips.ts';
import { yearReport } from '../src/lib/year-standing.ts';

const FOOTER_LINE = /^Latest backup:/;
const TODAY = '2098-06-01';

/** What the list MUST NOT leave behind where it does not show. */
const LIST_WORDS = /\bBook \d|reach Safe|typically|\btrips?\b|Premium Plus|Polaris/;

// Fictional thresholds: Silver is 6,000 PQP, so its Safe is 7,200, and Gold is 12,000, with 14,400.
const check = validateQualificationYears({
	years: [2097, 2099, 2100, 2101, 2102, 2103, 2104].map((activityYear) => ({
		activityYear,
		statusYear: activityYear + 1,
		source: 'https://example.com/fictional-thresholds',
		checked: '2095-01-01',
		tiers: {
			silver: { pqp: 6000, unitedFlights: 4 },
			gold: { pqp: 12000, unitedFlights: 4 }
		}
	}))
});
if (!check.ok) throw new Error(check.errors.join('\n'));
const { years: thresholds } = check;

/**
 * A fictional year with so many made-up flights of so much PQP each, so much PQP from activity in the
 * last 12 months but before the year, and the typical PQP of a past trip in each cabin. A year after 2098
 * has all its months left for activity, so all of that activity's PQP is projected for it.
 */
function report(
	year: number,
	flights: number,
	pqp: number,
	history: number,
	typical: [TripCabin, number][]
) {
	return yearReport(
		year,
		Array.from({ length: flights }, (_, index) => ({
			departureDate: `${year}-02-${index + 10}`,
			pqp,
			pqf: true
		})),
		[
			{
				date: '2097-12-01',
				description: 'Fictional activity',
				pqpTenths: history * 10,
				pqf: 0,
				annualRecurring: false
			}
		].filter((row) => row.pqpTenths !== 0),
		thresholds.find((each) => each.activityYear === year) ?? null,
		TODAY,
		typical.map(([cabin, typicalPqp]) => ({ cabin, typicalPqp }))
	);
}

const THREE: [TripCabin, number][] = [
	['premium_economy', 190],
	['first', 710],
	['business', 1450]
];

/** A list as it reads: its heading, then each row's cabin, count and words. */
interface Listed {
	heading: string;
	rows: [string, string, string][];
}

/** Each year's badges, Silver's and then Gold's, and the one list that the year shows, if any. */
const CASES: {
	what: string;
	report: ReturnType<typeof report>;
	badges: string[];
	list: Listed | null;
}[] = [
	{
		// 7,200 less 4,500 is 2,700.
		what: 'three rows, and an Impossible Gold',
		report: report(2099, 1, 4500, 0, THREE),
		badges: ['Fly more', 'Impossible'],
		list: {
			heading: 'Book 2,700 PQP more to reach Safe, any one of:',
			rows: [
				['Premium Plus:', '15', 'trips, typically 190 PQP each'],
				['First:', '4', 'trips, typically 710 PQP each'],
				['Polaris:', '2', 'trips, typically 1,450 PQP each']
			]
		}
	},
	{
		// 14,400 less 10,000 and less the 2,500 projected is 1,900.
		what: 'two rows under a Fly more Gold, one of them one trip, and a Met Silver',
		report: report(2100, 4, 2500, 2500, [
			['first', 180],
			['business', 1900]
		]),
		badges: ['Met', 'Fly more'],
		list: {
			heading: 'Book 1,900 PQP more to reach Safe, any one of:',
			rows: [
				['First:', '11', 'trips, typically 180 PQP each'],
				['Polaris:', '1', 'trip, typically 1,900 PQP']
			]
		}
	},
	{
		// 7,200 less 4,500 and less the 2,100 projected is 600.
		what: 'one row',
		report: report(2101, 1, 4500, 2100, [['first', 310]]),
		badges: ['Fly more', 'Impossible'],
		list: {
			heading: 'Book 600 PQP more to reach Safe:',
			rows: [['First:', '2', 'trips, typically 310 PQP each']]
		}
	},
	{
		what: 'no PQP, and a count of four digits',
		report: report(2103, 1, 0, 0, [
			['premium_economy', 5],
			['business', 7200]
		]),
		badges: ['Fly more', 'Impossible'],
		list: {
			heading: 'Book 7,200 PQP more to reach Safe, any one of:',
			rows: [
				['Premium Plus:', '1,440', 'trips, typically 5 PQP each'],
				['Polaris:', '1', 'trip, typically 7,200 PQP']
			]
		}
	},
	{
		what: 'no past trip to list',
		report: report(2104, 1, 4500, 2100, []),
		badges: ['Fly more', 'Impossible'],
		list: null
	},
	{
		what: 'both tiers On pace',
		report: report(2102, 1, 5700, 8700, THREE),
		badges: ['On pace', 'On pace'],
		list: null
	},
	{ what: 'a finished year', report: report(2097, 1, 4500, 0, THREE), badges: [], list: null },
	{ what: 'no thresholds', report: report(2095, 1, 4500, 0, THREE), badges: [], list: null }
];

/** Opens /years on one of the fictional years, with its text enlarged, and waits until it is settled. */
async function open(page: Page, year: number, percent = 100): Promise<void> {
	const body = CASES.map((each) => yearReportJson(each.report));
	await page.route('**/api/*/years', (route) => route.fulfill({ json: body }));
	await page.goto(`/years/${year}`);
	await expect(page.locator(`section[aria-labelledby="year-${year}"]`)).toBeVisible();
	await expect(page.getByText(FOOTER_LINE)).toBeVisible();
	await page.waitForFunction(pageIsSettled, SETTLED_NAMES);
	await page.addStyleTag({ content: `html { font-size: ${percent}%; }` });
	expect(
		await page.evaluate(() => getComputedStyle(document.body).fontSize),
		'The text did not grow, so this shows nothing'
	).toBe(`${(16 * percent) / 100}px`);
}

/** The lists as they are drawn: each text, its edges and its lines, and the space around the list. */
async function drawnLists(page: Page) {
	return page.locator('.to-book').evaluateAll((all) =>
		all.map((list) => {
			const text = (element: Element) => {
				const range = document.createRange();
				range.selectNodeContents(element);
				const { left, right } = range.getBoundingClientRect();
				const tops = [...range.getClientRects()].map((line) => Math.round(line.top));
				return {
					says: (element.textContent ?? '').trim(),
					left,
					right,
					lines: new Set(tops).size,
					figures: getComputedStyle(element).fontVariantNumeric
				};
			};
			const box = list.getBoundingClientRect();
			const part = list.closest('.part')!;
			return {
				tier: part.querySelector('.name')!.textContent.trim(),
				heading: text(list.querySelector('dt')!),
				over: box.top - part.querySelector('.pace-bar')!.getBoundingClientRect().bottom,
				under: part.querySelector('.detail')!.getBoundingClientRect().top - box.bottom,
				rows: [...list.querySelectorAll('.numbers > dt')].map((label) => {
					const value = label.nextElementSibling!;
					return {
						label: text(label),
						count: text(value.querySelector('.number')!),
						words: text(value.querySelector('.number + span')!)
					};
				})
			};
		})
	);
}

/** Requires the page to be no wider than its window. */
async function expectNoSidewaysScroll(page: Page, width: number, what: string): Promise<void> {
	expect(
		await page.evaluate(() => document.documentElement.scrollWidth),
		`/years scrolls sideways with ${what}`
	).toBeLessThanOrEqual(width);
}

// The warm-up, so that no test pays for the dev server's first build of a page.
test.beforeAll(async ({ browser }) => {
	test.setTimeout(90_000);
	const page = await browser.newPage();
	await page.goto('/years');
	await expect(page.getByText(FOOTER_LINE)).toBeAttached({ timeout: 60_000 });
	await page.close();
});

test('has years whose pace gives what to book where the page does not show it', () => {
	const gold = CASES[0].report.pace?.tiers.find(({ tier }) => tier === 'gold');
	expect(gold?.toBook?.cabins).toHaveLength(3);
});

for (const width of [1024, 1280]) {
	for (const percent of [100, 200]) {
		test(`lists what to book under a Fly more tier alone at ${width} pixels with ${percent}% text`, async ({
			page
		}) => {
			test.setTimeout(60_000);
			await page.setViewportSize({ width, height: 900 });
			const space = (8 * percent) / 100;
			for (const { what, report, badges, list } of CASES) {
				await open(page, report.year, percent);
				expect(await page.locator('.badge').allTextContents(), what).toEqual(badges);
				await expectNoSidewaysScroll(page, width, what);

				const drawn = await drawnLists(page);
				expect(drawn, what).toHaveLength(list === null ? 0 : 1);
				if (list === null) {
					expect(await page.locator('body').innerText(), what).not.toMatch(LIST_WORDS);
					continue;
				}
				const [{ tier, heading, over, under, rows }] = drawn;
				expect(tier, what).toBe(badges[0] === 'Fly more' ? 'Silver:' : 'Gold:');
				expect(heading.says, what).toBe(list.heading);
				expect(
					rows.map(({ label, count, words }) => [label.says, count.says, words.says]),
					what
				).toEqual(list.rows);
				expect(over, `The space over the list with ${what}`).toBeCloseTo(space, 0);
				expect(under, `The space under the list with ${what}`).toBeCloseTo(space, 0);

				const spread = (edges: number[]) => Math.max(...edges) - Math.min(...edges);
				expect(spread(rows.map(({ count }) => count.right)), what).toBeLessThanOrEqual(1);
				expect(spread(rows.map(({ words }) => words.left)), what).toBeLessThanOrEqual(1);
				expect(spread(rows.map(({ label }) => label.left)), what).toBeLessThanOrEqual(1);
				if (rows.length > 1) {
					expect(
						spread(rows.map(({ count }) => count.left)),
						`The counts with ${what} have one length, so they show no level right edge`
					).toBeGreaterThan(1);
				}
				for (const { label, count, words } of rows) {
					expect(label.left, 'A cabin is not indented').toBeGreaterThan(heading.left + 16);
					expect(count.left, `${count.says} is not after its cabin`).toBeGreaterThan(label.right);
					expect(words.left, 'The words are not after the count').toBeGreaterThan(count.right);
					expect([label.lines, count.lines, words.lines], 'A row is broken').toEqual([1, 1, 1]);
					expect([label.figures, count.figures, words.figures]).toEqual([
						'normal',
						'tabular-nums',
						'normal'
					]);
				}
				expect(heading.figures, 'The heading is in tabular figures').toBe('normal');
			}
		});
	}
}

test('gives a screen reader the heading as a term, and each row as a term with its count', async ({
	page
}) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	for (const { what, report, list } of CASES) {
		if (list === null) continue;
		await open(page, report.year);
		const snapshot = await page.locator('.to-book').ariaSnapshot();
		const heard = snapshot.split('\n').map((line) => line.replaceAll('"', ''));
		expect(heard, what).toEqual([
			`- term: ${list.heading}`,
			'- definition:',
			...list.rows.flatMap(([cabin, count, words]) => [
				`  - term: ${cabin}`,
				`  - definition: ${count} ${words}`
			])
		]);
	}
});

for (const width of [402, 1023]) {
	for (const percent of [100, 200]) {
		test(`shows nothing of what to book at ${width} pixels with ${percent}% text, to the pixel`, async ({
			page
		}) => {
			test.setTimeout(60_000);
			await page.setViewportSize({ width, height: 874 });
			const shot = () => page.screenshot({ fullPage: true, animations: 'disabled' });
			for (const { what, report, badges, list } of CASES) {
				await open(page, report.year, percent);
				expect(await page.locator('.badge').allTextContents(), what).toEqual(badges);
				await expect(page.locator('.to-book')).toHaveCount(list === null ? 0 : 1);
				await expectNoSidewaysScroll(page, width, what);
				for (const given of [
					await page.locator('body').innerText(),
					await page.locator('body').ariaSnapshot()
				]) {
					expect(given, what).toContain('PQP Earned/Booked');
					expect(given, what).not.toMatch(LIST_WORDS);
				}
				if (list === null) continue;
				const whole = await shot();
				await page.locator('.to-book').evaluate((each) => {
					each.remove();
				});
				expect(whole.equals(await shot()), `The list leaves something behind with ${what}`).toBe(
					true
				);
			}
		});
	}
}
