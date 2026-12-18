// Checks the list of what is still to book under a FLY MORE or an ON PACE tier of /years on a computer,
// and that a phone shows nothing of it, in WebKit (cards #164 and #166).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - The years come from fictional reports on dates far in the future, served in place of the years
//   API's answer, so nothing here depends on today's date or on the seed. Between them they have each of
//   the four badges, a list of three rows, of two and of one under each of the two badges that have it, a
//   FLY MORE tier with no past trip to list, one with no PQP, a year with the list under both tiers, a
//   finished year and a year with no thresholds.
// - Only a tier whose badge is Fly more or On pace MAY have the list, which says `to reach Safe` for the
//   first and `to stay Safe` for the second. An Impossible Gold MUST have none, though the pace gives what
//   to book for it, which the test requires of its own years first. Nor MAY an On pace tier whose Safe is
//   covered, exactly or past it, or whose PQP is reached.
// - From 1024 pixels the list MUST say the PQP to book and each cabin's trips in the words the card
//   gives, and a screen reader MUST be given the heading as a term, and in its definition each row as a
//   term with its count and words.
// - The counts' right edges MUST be level, with a count of two digits or more beside one of a single
//   digit, and the counts alone MUST be in tabular figures. The words after the counts MUST start level.
// - Each row's typical PQP MUST stand in a column of its own: the right edges of a list's typical PQP
//   MUST be level, with figures of one, three and four digits and a row of one trip among them, the
//   words before it MUST start level, and it alone of the words MUST be in tabular figures (card #176).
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
const LIST_WORDS =
	/\bBook \d|(?:reach|stay) Safe|typically|\btrips?\b|Economy Plus|Premium Plus|Polaris/;

// Fictional thresholds: Silver is 6,000 PQP, so its Safe is 7,200, and Gold is 12,000, with 14,400.
const check = validateQualificationYears({
	years: [2097, 2099, 2100, 2101, 2102, 2103, 2104, 2105, 2106, 2107, 2108, 2109, 2110].map(
		(activityYear) => ({
			activityYear,
			statusYear: activityYear + 1,
			source: 'https://example.com/fictional-thresholds',
			checked: '2095-01-01',
			tiers: {
				silver: { pqp: 6000, unitedFlights: 4 },
				gold: { pqp: 12000, unitedFlights: 4 }
			}
		})
	)
});
if (!check.ok) throw new Error(check.errors.join('\n'));
const { years: thresholds } = check;

/**
 * A fictional year with so many made-up flights of so much PQP each, so much PQP from activity in the
 * last 12 months but before the year, the typical PQP of a past trip in each cabin, and so much PQP from a
 * flight in those 12 months. A year after 2098 has all its months left for activity, so all of that
 * activity's PQP is projected for it. The flight's is projected for the days after the year's last flight.
 */
function report(
	year: number,
	flights: number,
	pqp: number,
	history: number,
	typical: [TripCabin, number][],
	flown = 0
) {
	return yearReport(
		year,
		[
			...(flown > 0 ? [{ departureDate: '2097-12-02', pqp: flown, pqf: true }] : []),
			...Array.from({ length: flights }, (_, index) => ({
				departureDate: `${year}-02-${index + 10}`,
				pqp,
				pqf: true
			}))
		],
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

/** Every cabin that a trip can be listed in, Premium Plus included (card #168). */
const FOUR: [TripCabin, number][] = [
	['premium_economy', 190],
	['premium_plus', 520],
	['first', 710],
	['business', 1450]
];

/** A list as it reads: the tier it is under, its heading, then each row's cabin, count and words. */
interface Listed {
	tier: 'Silver:' | 'Gold:';
	heading: string;
	rows: [string, string, string][];
}

/** Each year's badges, Silver's and then Gold's, and the lists that the year shows, in order. */
const CASES: {
	what: string;
	report: ReturnType<typeof report>;
	badges: string[];
	lists: Listed[];
}[] = [
	{
		// 7,200 less 4,500 is 2,700.
		what: 'four rows, Premium Plus among them, and an Impossible Gold',
		report: report(2099, 1, 4500, 0, FOUR),
		badges: ['Fly more', 'Impossible'],
		lists: [
			{
				tier: 'Silver:',
				heading: 'Book 2,700 PQP more to reach Safe, any one of:',
				rows: [
					['Economy Plus:', '15', 'trips, typically 190 PQP each'],
					['Premium Plus:', '6', 'trips, typically 520 PQP each'],
					['First:', '4', 'trips, typically 710 PQP each'],
					['Polaris:', '2', 'trips, typically 1,450 PQP each']
				]
			}
		]
	},
	{
		// 14,400 less 10,000 and less the 2,500 projected is 1,900.
		what: 'two rows under a Fly more Gold, one of them one trip, and a Met Silver',
		report: report(2100, 4, 2500, 2500, [
			['first', 180],
			['business', 1900]
		]),
		badges: ['Met', 'Fly more'],
		lists: [
			{
				tier: 'Gold:',
				heading: 'Book 1,900 PQP more to reach Safe, any one of:',
				rows: [
					['First:', '11', 'trips, typically 180 PQP each'],
					['Polaris:', '1', 'trip, typically 1,900 PQP']
				]
			}
		]
	},
	{
		// 7,200 less 4,500 and less the 2,100 projected is 600.
		what: 'one row',
		report: report(2101, 1, 4500, 2100, [['first', 310]]),
		badges: ['Fly more', 'Impossible'],
		lists: [
			{
				tier: 'Silver:',
				heading: 'Book 600 PQP more to reach Safe:',
				rows: [['First:', '2', 'trips, typically 310 PQP each']]
			}
		]
	},
	{
		what: 'no PQP, and a count of four digits',
		report: report(2103, 1, 0, 0, [
			['premium_economy', 5],
			['business', 7200]
		]),
		badges: ['Fly more', 'Impossible'],
		lists: [
			{
				tier: 'Silver:',
				heading: 'Book 7,200 PQP more to reach Safe, any one of:',
				rows: [
					['Economy Plus:', '1,440', 'trips, typically 5 PQP each'],
					['Polaris:', '1', 'trip, typically 7,200 PQP']
				]
			}
		]
	},
	{
		// 7,200 less 5,800 is 1,400.
		what: 'typical PQP of one, three and four digits, with a row of one trip',
		report: report(2108, 1, 5800, 0, [
			['premium_economy', 7],
			['first', 520],
			['business', 1450]
		]),
		badges: ['Fly more', 'Impossible'],
		lists: [
			{
				tier: 'Silver:',
				heading: 'Book 1,400 PQP more to reach Safe, any one of:',
				rows: [
					['Economy Plus:', '200', 'trips, typically 7 PQP each'],
					['First:', '3', 'trips, typically 520 PQP each'],
					['Polaris:', '1', 'trip, typically 1,450 PQP']
				]
			}
		]
	},
	{
		what: 'no past trip to list',
		report: report(2104, 1, 4500, 2100, []),
		badges: ['Fly more', 'Impossible'],
		lists: []
	},
	{
		// 5,700 and the 8,700 projected is exactly Gold's 14,400, and past Silver's 7,200.
		what: 'both tiers On pace with Safe covered',
		report: report(2102, 1, 5700, 8700, THREE),
		badges: ['On pace', 'On pace'],
		lists: []
	},
	{
		// 7,200 less 2,000 is 5,200. The flights project 324 of 365 days of 20 PQP, 6,480.
		what: 'three rows under an On pace Silver, and an Impossible Gold',
		report: report(2105, 1, 2000, 0, THREE, 7300),
		badges: ['On pace', 'Impossible'],
		lists: [
			{
				tier: 'Silver:',
				heading: 'Book 5,200 PQP more to stay Safe, any one of:',
				rows: [
					['Economy Plus:', '28', 'trips, typically 190 PQP each'],
					['First:', '8', 'trips, typically 710 PQP each'],
					['Polaris:', '4', 'trips, typically 1,450 PQP each']
				]
			}
		]
	},
	{
		// 7,200 and 14,400 less 4,000. The flights project 8,100, which puts Gold at 100%.
		what: 'one row under an On pace Silver, and one under a Fly more Gold',
		report: report(2106, 1, 4000, 0, [['first', 710]], 9125),
		badges: ['On pace', 'Fly more'],
		lists: [
			{
				tier: 'Silver:',
				heading: 'Book 3,200 PQP more to stay Safe:',
				rows: [['First:', '5', 'trips, typically 710 PQP each']]
			},
			{
				tier: 'Gold:',
				heading: 'Book 10,400 PQP more to reach Safe:',
				rows: [['First:', '15', 'trips, typically 710 PQP each']]
			}
		]
	},
	{
		// 7,200 and 14,400 less 5,000. The flights project 9,720, which puts Gold at 122%.
		what: 'two rows under an On pace Silver and an On pace Gold, one of them one trip',
		report: report(
			2107,
			1,
			5000,
			0,
			[
				['first', 180],
				['business', 2200]
			],
			10950
		),
		badges: ['On pace', 'On pace'],
		lists: [
			{
				tier: 'Silver:',
				heading: 'Book 2,200 PQP more to stay Safe, any one of:',
				rows: [
					['First:', '13', 'trips, typically 180 PQP each'],
					['Polaris:', '1', 'trip, typically 2,200 PQP']
				]
			},
			{
				tier: 'Gold:',
				heading: 'Book 9,400 PQP more to stay Safe, any one of:',
				rows: [
					['First:', '53', 'trips, typically 180 PQP each'],
					['Polaris:', '5', 'trips, typically 2,200 PQP each']
				]
			}
		]
	},
	{
		// 4,500 and the 2,700 projected from activity is exactly Silver's 7,200, with 6,480 from flights.
		what: 'an On pace Silver whose Safe is covered exactly, and a Fly more Gold',
		report: report(2109, 1, 4500, 2700, [['first', 710]], 7300),
		badges: ['On pace', 'Fly more'],
		lists: [
			{
				tier: 'Gold:',
				heading: 'Book 7,200 PQP more to reach Safe:',
				rows: [['First:', '11', 'trips, typically 710 PQP each']]
			}
		]
	},
	{
		// 7,500 PQP on three of Silver's four flights, and 8,050 projected for the 322 days after them.
		what: 'an On pace Silver whose PQP is reached, and an On pace Gold',
		report: report(2110, 3, 2500, 0, [['first', 710]], 9125),
		badges: ['On pace', 'On pace'],
		lists: [
			{
				tier: 'Gold:',
				heading: 'Book 6,900 PQP more to stay Safe:',
				rows: [['First:', '10', 'trips, typically 710 PQP each']]
			}
		]
	},
	{ what: 'a finished year', report: report(2097, 1, 4500, 0, THREE), badges: [], lists: [] },
	{ what: 'no thresholds', report: report(2095, 1, 4500, 0, THREE), badges: [], lists: [] }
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
				// The lines of its text alone: the boxes of the words' parts, which are grid items, are not
				// lines, and their tops differ from their text's.
				const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
				const tops: number[] = [];
				for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
					if ((node.textContent ?? '').trim() === '') continue;
					const each = document.createRange();
					each.selectNodeContents(node);
					tops.push(...[...each.getClientRects()].map((line) => Math.round(line.top)));
				}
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
					const words = value.querySelector('.number + span')!;
					const [before, figure, after] = [...words.children].map(text);
					return {
						label: text(label),
						count: text(value.querySelector('.number')!),
						words: text(words),
						before,
						figure,
						after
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
	expect(gold?.toBook?.cabins).toHaveLength(4);
});

for (const width of [1024, 1280]) {
	for (const percent of [100, 200]) {
		test(`lists what to book under a Fly more or On pace tier alone at ${width} pixels with ${percent}% text`, async ({
			page
		}) => {
			test.setTimeout(60_000);
			await page.setViewportSize({ width, height: 900 });
			const space = (8 * percent) / 100;
			for (const { what, report, badges, lists } of CASES) {
				await open(page, report.year, percent);
				expect(await page.locator('.badge').allTextContents(), what).toEqual(badges);
				await expectNoSidewaysScroll(page, width, what);

				const drawn = await drawnLists(page);
				expect(
					drawn.map(({ tier, heading, rows }) => ({
						tier,
						heading: heading.says,
						rows: rows.map(({ label, count, words }) => [label.says, count.says, words.says])
					})),
					what
				).toEqual(lists);
				if (lists.length === 0) {
					expect(await page.locator('body').innerText(), what).not.toMatch(LIST_WORDS);
				}
				for (const { heading, over, under, rows } of drawn) {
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
					expect(spread(rows.map(({ figure }) => figure.right)), what).toBeLessThanOrEqual(1);
					expect(spread(rows.map(({ before }) => before.left)), what).toBeLessThanOrEqual(1);
					if (new Set(rows.map(({ figure }) => figure.says.length)).size > 1) {
						expect(
							spread(rows.map(({ figure }) => figure.left)),
							`The typical PQP with ${what} have one length, so they show no level right edge`
						).toBeGreaterThan(1);
					}
					for (const { before, figure, after } of rows) {
						expect(
							before.left,
							'The words before the typical PQP do not start the words'
						).toBeCloseTo(rows[0].words.left, 0);
						expect(figure.left, `${figure.says} is not after its words`).toBeGreaterThan(
							before.right
						);
						expect(after.left, `The words after ${figure.says} are not after it`).toBeGreaterThan(
							figure.right
						);
						expect([before.figures, figure.figures, after.figures]).toEqual([
							'normal',
							'tabular-nums',
							'normal'
						]);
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
			}
		});
	}
}

test('gives a screen reader the heading as a term, and each row as a term with its count', async ({
	page
}) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	for (const { what, report, lists } of CASES) {
		if (lists.length === 0) continue;
		await open(page, report.year);
		const shown = page.locator('.to-book');
		await expect(shown, what).toHaveCount(lists.length);
		for (const [index, { heading, rows }] of lists.entries()) {
			const snapshot = await shown.nth(index).ariaSnapshot();
			const heard = snapshot.split('\n').map((line) => line.replaceAll('"', ''));
			expect(heard, what).toEqual([
				`- term: ${heading}`,
				'- definition:',
				...rows.flatMap(([cabin, count, words]) => [
					`  - term: ${cabin}`,
					`  - definition: ${count} ${words}`
				])
			]);
		}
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
			for (const { what, report, badges, lists } of CASES) {
				await open(page, report.year, percent);
				expect(await page.locator('.badge').allTextContents(), what).toEqual(badges);
				await expect(page.locator('.to-book')).toHaveCount(lists.length);
				await expectNoSidewaysScroll(page, width, what);
				for (const given of [
					await page.locator('body').innerText(),
					await page.locator('body').ariaSnapshot()
				]) {
					expect(given, what).toContain('PQP Earned/Booked');
					expect(given, what).not.toMatch(LIST_WORDS);
				}
				if (lists.length === 0) continue;
				const whole = await shot();
				await page.locator('.to-book').evaluateAll((all) => {
					for (const each of all) each.remove();
				});
				expect(whole.equals(await shot()), `The list leaves something behind with ${what}`).toBe(
					true
				);
			}
		});
	}
}
