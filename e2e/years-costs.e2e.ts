// Checks the flight costs of /years on a computer, the cost that ends each cabin's line of the trips to
// book, and that a phone shows none of them, in WebKit (card #186).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - The years come from fictional reports on dates far in the future, served in place of the years
//   API's answer, so nothing here depends on today's date or on the seed, whose flights carry no price
//   to cost. Each flight's price, cabin and miles are made up too.
// - From 1024 pixels a year with a flight that has a price MUST have a table `Flight costs`, with a row for
//   all flights and one for each cabin that has a price, under the columns `PQP per $`, `$ per mile`,
//   `PQP per flight` and `Flights`. A figure that the API gives as null MUST leave its cell empty, and a
//   year with no price at all MUST have no table.
// - Each number column's right edges MUST be level, with figures of one length and another in it, and
//   only the cells of figures MUST be in tabular figures, never the labels, the headings or the
//   flights' counts. A column's heading MUST end where its figures end.
// - A cabin's line of what to book MUST end with its cost, `about $3,140`, under Fly more and under On
//   pace. The amounts' right edges MUST be level, with amounts of three, four and five digits, only the
//   amount MUST be in tabular figures, and the word `about` MUST start level. A cabin whose cost is null
//   MUST have neither.
// - Under 1024 pixels the page MUST be the same to the pixel as the page without the table, and neither
//   its text nor what a screen reader is given MAY name a cost, a figure of the table or its heading.
// - /years MUST NOT scroll sideways at any of the widths, with the text at 100% or at 200%.
import { expect, test, type Page } from '@playwright/test';
import type { CostFlight } from '../src/lib/flight-costs.ts';
import { validateQualificationYears } from '../src/lib/qualification-years.ts';
import { pageIsSettled, SETTLED_NAMES } from '../src/lib/scheme.ts';
import { yearReportJson } from '../src/lib/server/years.ts';
import type { TripCabin } from '../src/lib/trips.ts';
import { cabinHistoryTotals } from '../src/lib/year-costs.ts';
import { yearReport } from '../src/lib/year-standing.ts';
import { costed, costFlight } from '../src/lib/years-reads.fixtures.ts';

const FOOTER_LINE = /^Latest backup:/;
const TODAY = '2098-06-01';

/** What a phone MUST NOT be given of the costs. */
const COST_WORDS = /Flight costs|PQP per \$|\$ per mile|PQP per flight|\bpriced\b|\best\.|about \$/;

// Fictional thresholds: Silver is 6,000 PQP, so its Safe is 7,200, and Gold is 12,000, with 14,400.
const check = validateQualificationYears({
	years: [2100, 2105, 2106, 2107].map((activityYear) => ({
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

/** Made-up typical trips. Premium Plus has no flight in the history below, so its cost is null. */
const TYPICAL: [TripCabin, number][] = [
	['premium_economy', 190],
	['premium_plus', 520],
	['first', 710],
	['business', 1450]
];

/**
 * Made-up prices of every cabin's flights, which cost the trips: Economy Plus at about 13 PQP a dollar,
 * First at a tenth of one, so that its trips cost five figures, and Polaris at about one and a half.
 */
const HISTORY = cabinHistoryTotals([
	costFlight(400, 'premium_economy', 3_100),
	costFlight(900, 'first', 900_000),
	costFlight(1500, 'business', 98_000)
]);

/**
 * A fictional year with `flights`, each with its PQP, price, cabin and miles, so much PQP from activity in
 * the last 12 months, and one more flight of `flown` PQP in December of the year before, which is no part
 * of the year's costs.
 */
function report(year: number, flights: CostFlight[], history: number, flown = 0, prices = HISTORY) {
	return costed(
		yearReport(
			year,
			[
				...(flown > 0 ? [{ departureDate: '2097-12-02', pqp: flown, pqf: true }] : []),
				...flights.map(({ pqp }, index) => ({
					departureDate: `${year}-02-${index + 10}`,
					pqp,
					pqf: true
				}))
			],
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
			thresholds.find((each) => each.activityYear === year) ?? null,
			TODAY,
			TYPICAL.map(([cabin, typicalPqp]) => ({ cabin, typicalPqp }))
		),
		flights,
		prices
	);
}

/** One cabin's line of a list: its name, trips, words and cost, as the page reads them. */
type Line = [string, string, string, string | null];

/** The flights of the years below: priced, estimated, with no miles and with no price, in four cabins. */
const FLIGHTS = [
	costFlight(1000, 'premium_economy', 3_100, 1000),
	costFlight(400, 'premium_economy', 'estimate', 800),
	costFlight(1500, 'business', 98_000, null),
	costFlight(900, 'first', 'estimate', 1800),
	costFlight(90, 'economy', 15_000, 400),
	costFlight(300, 'first', null, null)
];

/** Flights of no price at all. */
const UNPRICED = [costFlight(1000, 'first', null, null), costFlight(600, null, null, null)];

const TABLE = [
	['All flights', '2.23', '$0.38', '698', '3 priced, 2 est.'],
	// An estimate has no PQP per dollar, and a flight with no miles has no dollars per mile.
	['Economy Plus', '32.25', '$0.24', '700', '1 priced, 1 est.'],
	['First', '', '$0.50', '600', '1 est.'],
	['Polaris', '1.53', '', '1,500', '1 priced']
];

const CASES: {
	what: string;
	report: ReturnType<typeof report>;
	table: string[][] | null;
	/** The lists of trips to book, each under its tier, with its heading and its lines. */
	lists: { tier: 'Silver:' | 'Gold:'; heading: string; lines: Line[] }[];
}[] = [
	{
		// 6,000 less 5,490 is 510 for Silver, which is Fly more: three trips of 190 PQP are $50.
		what: 'costs of two, four, three digits and one left out under a Fly more Silver',
		report: report(2105, FLIGHTS, 2500),
		table: TABLE,
		lists: [
			{
				tier: 'Silver:',
				heading: 'Book 510 PQP more to reach Safe, any one of:',
				lines: [
					['Economy Plus:', '3', 'trips, typically 190 PQP each', 'about $50'],
					['Premium Plus:', '1', 'trip, typically 520 PQP', null],
					['First:', '1', 'trip, typically 710 PQP', 'about $7,100'],
					['Polaris:', '1', 'trip, typically 1,450 PQP', 'about $950']
				]
			}
		]
	},
	{
		what: 'costs of three, five, four digits and one left out under an On pace Silver',
		report: report(2107, FLIGHTS, 0, 7300),
		table: TABLE,
		lists: [
			{
				tier: 'Silver:',
				heading: 'Book 3,010 PQP more to stay Safe, any one of:',
				lines: [
					['Economy Plus:', '16', 'trips, typically 190 PQP each', 'about $240'],
					['Premium Plus:', '6', 'trips, typically 520 PQP each', null],
					['First:', '5', 'trips, typically 710 PQP each', 'about $35,500'],
					['Polaris:', '3', 'trips, typically 1,450 PQP each', 'about $2,850']
				]
			}
		]
	},
	{
		what: 'costs under a Fly more Gold, and no list under an On pace Silver whose PQP is reached',
		report: report(2106, FLIGHTS, 6000, 3000),
		table: TABLE,
		lists: [
			{
				tier: 'Gold:',
				heading: 'Book 4,210 PQP more to reach Safe, any one of:',
				lines: [
					['Economy Plus:', '23', 'trips, typically 190 PQP each', 'about $340'],
					['Premium Plus:', '9', 'trips, typically 520 PQP each', null],
					['First:', '6', 'trips, typically 710 PQP each', 'about $42,600'],
					['Polaris:', '3', 'trips, typically 1,450 PQP each', 'about $2,850']
				]
			}
		]
	},
	{
		// The same year with no price in any cabin's history: no trip has a cost, and no flight has a price.
		what: 'no price anywhere, so no costs and no table',
		report: report(2100, UNPRICED, 2500, 0, cabinHistoryTotals([])),
		table: null,
		lists: [
			{
				tier: 'Silver:',
				// 7,200 less 1,600 of flights and 2,500 of activity is 3,100.
				heading: 'Book 3,100 PQP more to reach Safe, any one of:',
				lines: [
					['Economy Plus:', '17', 'trips, typically 190 PQP each', null],
					['Premium Plus:', '6', 'trips, typically 520 PQP each', null],
					['First:', '5', 'trips, typically 710 PQP each', null],
					['Polaris:', '3', 'trips, typically 1,450 PQP each', null]
				]
			}
		]
	}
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

test('has years whose pace gives costs for the cabins that have a price, and none where nothing does', () => {
	const costs = (index: number) =>
		CASES[index].report.pace?.tiers
			.find(({ tier }) => tier === 'silver')
			?.toBook?.cabins.map(({ cost }) => cost);
	expect(costs(0)).toEqual([50, null, 7100, 950]);
	expect(costs(3)).toEqual([null, null, null, null]);
	expect(CASES[3].report.flightCosts.all.priced + CASES[3].report.flightCosts.all.estimated).toBe(
		0
	);
});

for (const width of [1024, 1280]) {
	for (const percent of [100, 200]) {
		test(`draws the flight costs and each cabin's cost on a computer at ${width} pixels with ${percent}% text`, async ({
			page
		}) => {
			test.setTimeout(60_000);
			await page.setViewportSize({ width, height: 900 });
			for (const { what, report, table, lists } of CASES) {
				await open(page, report.year, percent);
				await expectNoSidewaysScroll(page, width, what);

				// The table: its heading, its columns, and its rows' cells.
				const costs = page.locator('.costs');
				if (table === null) {
					await expect(costs, what).toHaveCount(0);
					expect(await page.locator('body').innerText(), what).not.toMatch(
						/Flight costs|PQP per \$|\$ per mile|PQP per flight|\bpriced\b/
					);
				} else {
					await expect(costs, what).toHaveCount(1);
					expect(await costs.locator('h3').innerText(), what).toBe('Flight costs');
					expect(await costs.locator('thead th').allTextContents(), what).toEqual([
						'Which flights',
						'PQP per $',
						'$ per mile',
						'PQP per flight',
						'Flights'
					]);
					expect(
						await costs
							.locator('tbody tr')
							.evaluateAll((rows) =>
								rows.map((row) => [...row.children].map((cell) => (cell.textContent ?? '').trim()))
							),
						what
					).toEqual(table);
					// A screen reader is given a table named by its heading, with a header for each column.
					const heard = await costs.locator('table').ariaSnapshot();
					expect(heard, what).toContain('table "Flight costs"');
					for (const column of ['PQP per $', '$ per mile', 'PQP per flight', 'Flights']) {
						expect(heard, what).toContain(`columnheader "${column}"`);
					}

					// Each column's right edges are level, the headings' with them, and the labels' left edges.
					const cells = await costs.locator('table').evaluate((element) => {
						const rangeOf = (cell: Element) => {
							const range = document.createRange();
							range.selectNodeContents(cell);
							const { left, right } = range.getBoundingClientRect();
							return {
								says: (cell.textContent ?? '').trim(),
								left,
								right,
								figures: getComputedStyle(cell).fontVariantNumeric,
								align: getComputedStyle(cell).textAlign
							};
						};
						const rows = [...element.querySelectorAll('tbody tr')];
						return {
							head: [...element.querySelectorAll('thead th')].map(rangeOf),
							rows: rows.map((row) => [...row.children].map(rangeOf)),
							scroll: element.scrollWidth - element.clientWidth
						};
					});
					const spread = (edges: number[]) => Math.max(...edges) - Math.min(...edges);
					for (const column of [1, 2, 3, 4]) {
						const shown = cells.rows.map((row) => row[column]).filter(({ says }) => says !== '');
						expect(
							spread([cells.head[column].right, ...shown.map(({ right }) => right)]),
							`The right edges of column ${column} with ${what}`
						).toBeLessThanOrEqual(1);
						if (column < 4) {
							for (const cell of shown) expect(cell.figures).toBe('tabular-nums');
							if (column !== 2) {
								expect(new Set(shown.map(({ says }) => says.length)).size, what).toBeGreaterThan(1);
							}
						}
						for (const cell of [...shown, cells.head[column]]) expect(cell.align).toBe('end');
					}
					expect(spread(cells.rows.map((row) => row[0].left)), what).toBeLessThanOrEqual(1);
					for (const cell of [
						...cells.head,
						...cells.rows.map((row) => row[0]),
						...cells.rows.map((row) => row[4])
					]) {
						expect(cell.figures, `${cell.says} is in tabular figures`).toBe('normal');
					}
				}

				// The costs ending each cabin's line.
				const shown = await page.locator('.to-book').evaluateAll((all) =>
					all.map((list) => ({
						tier: list.closest('.part')!.querySelector('.name')!.textContent.trim(),
						heading: (list.querySelector('dt')!.textContent ?? '').trim(),
						rows: [...list.querySelectorAll('.numbers > dt')].map((label) => {
							const value = label.nextElementSibling!;
							const words = value.querySelector('.number + span')!;
							const parts = [...words.children].map((part) => {
								const range = document.createRange();
								range.selectNodeContents(part);
								const { left, right } = range.getBoundingClientRect();
								return {
									says: (part.textContent ?? '').trim(),
									className: part.className,
									left,
									right,
									figures: getComputedStyle(part).fontVariantNumeric
								};
							});
							return {
								cabin: (label.textContent ?? '').trim(),
								trips: (value.querySelector('.number')!.textContent ?? '').trim(),
								parts
							};
						})
					}))
				);
				expect(
					shown.map(({ tier, heading, rows }) => ({
						tier,
						heading,
						lines: rows.map(({ cabin, trips, parts }): Line => {
							const [before, figure, after, about, amount] = parts;
							return [
								cabin,
								trips,
								`${before.says} ${figure.says} ${after.says}`,
								about === undefined ? null : `${about.says} ${amount.says}`
							];
						})
					})),
					what
				).toEqual(lists);
				for (const { rows } of shown) {
					const costed = rows.filter(({ parts }) => parts.length === 5);
					for (const { parts } of rows) {
						// A cabin with no cost has no words and no amount, and not an empty place for them.
						expect([3, 5]).toContain(parts.length);
					}
					const amounts = costed.map(({ parts }) => parts[4]);
					const abouts = costed.map(({ parts }) => parts[3]);
					const spread = (edges: number[]) => Math.max(...edges) - Math.min(...edges);
					expect(spread(amounts.map(({ right }) => right)), what).toBeLessThanOrEqual(1);
					expect(spread(abouts.map(({ left }) => left)), what).toBeLessThanOrEqual(1);
					if (new Set(amounts.map(({ says }) => says.length)).size > 1) {
						expect(
							spread(amounts.map(({ left }) => left)),
							`The amounts with ${what} have one length, so they show no level right edge`
						).toBeGreaterThan(1);
					}
					for (const [index, { parts }] of costed.entries()) {
						const [, figure, after, about, amount] = parts;
						expect(about.left, `about is not after ${after.says}`).toBeGreaterThan(after.right);
						expect(amount.left, `${amount.says} is not after its words`).toBeGreaterThan(
							about.right
						);
						expect(figure.right).toBeLessThan(after.left);
						expect([about.figures, amount.figures], `${index}`).toEqual(['normal', 'tabular-nums']);
					}
				}
			}
		});
	}
}

for (const width of [402, 1023]) {
	for (const percent of [100, 200]) {
		test(`shows no cost and no table at ${width} pixels with ${percent}% text, to the pixel`, async ({
			page
		}) => {
			test.setTimeout(60_000);
			await page.setViewportSize({ width, height: 874 });
			const shot = () => page.screenshot({ fullPage: true, animations: 'disabled' });
			for (const { what, report, table } of CASES) {
				await open(page, report.year, percent);
				await expectNoSidewaysScroll(page, width, what);
				await expect(page.locator('.costs table'), what).toHaveCount(table === null ? 0 : 1);
				await expect(page.locator('.costs table'), what).toBeHidden();
				for (const given of [
					await page.locator('body').innerText(),
					await page.locator('body').ariaSnapshot()
				]) {
					expect(given, what).toContain('PQP Earned/Booked');
					expect(given, what).not.toMatch(COST_WORDS);
					expect(given, what).not.toMatch(/\$\d/);
				}
				if (table === null) continue;
				const whole = await shot();
				await page.locator('.costs').evaluateAll((all) => {
					for (const each of all) each.remove();
				});
				expect(whole.equals(await shot()), `The table leaves something behind with ${what}`).toBe(
					true
				);
			}
		});
	}
}
