// Checks each tier's chance, the likely range and the what-ifs on /years on a computer, and that a phone
// shows nothing of them, in WebKit, in both schemes (card #173).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - The years come from fictional reports on dates far in the future, each with a made-up simulation,
//   served in place of the years API's answer, so nothing here depends on today's date, the seed or the
//   runs. Between them they have each of the four badges with and without a chance, what-ifs under the
//   list of what to book and under the bar, a what-if row whose chance is null, a year with no what-if
//   row, a year with no simulation, a year with nothing to project, which still has a range, and a year
//   11 days from its end whose range is partly, and then wholly, below its current total.
// - From 1024 pixels, a tier's chance MUST stand right after its badge, on its line, as `91% chance`,
//   beside `On pace` and `Fly more` only, and MUST be left out where the API gives it as null.
// - The range MUST stand under `Estimated PQP by Dec 31`, as `Likely PQP by Dec 31, 8 years in 10:` and
//   `6,900 to 8,800`, and MUST be left out where it is null, and where the year has nothing to project
//   (architect, 2026-12-17), though the API still gives it then. Each end MUST be raised to the current
//   total where it is below it, and the range MUST be left out where its two ends are then the same
//   (Terry, 2026-12-18; card #175).
// - The what-ifs MUST be `Chance of Gold with one more trip:` and a row per cabin with its chance, under
//   the list of what to book where the tier has one and otherwise under the bar and its key, and before
//   the tier's detail. A row whose chance is null MUST be left out, and a list with no row with it.
// - Every number MUST be in tabular figures, and nothing else of these, and the percentages' right edges
//   MUST be level.
// - Under 1024 pixels the page MUST be the same to the pixel as the page served the same years without
//   the simulation, which is the page before this card, and neither its text nor what a screen reader
//   is given MAY name any of it.
// - /years MUST NOT scroll sideways at any of the widths.
import { expect, test, type Page } from '@playwright/test';
import type { PaceWhatIf, YearPace } from '../src/lib/pace.ts';
import { validateQualificationYears } from '../src/lib/qualification-years.ts';
import { pageIsSettled, SCHEME_KEY, SETTLED_NAMES } from '../src/lib/scheme.ts';
import { yearReportJson } from '../src/lib/server/years.ts';
import { simulatedPace } from '../src/lib/simulate.ts';
import type { TripCabin } from '../src/lib/trips.ts';
import { yearReport, type YearReport } from '../src/lib/year-standing.ts';

const FOOTER_LINE = /^Latest backup:/;
const TODAY = '2098-06-01';
const SCHEMES = ['dark', 'light'] as const;

/** What the page MUST NOT leave behind where none of it shows. */
const NEW_WORDS = /chance|Likely PQP|one more trip|years in 10/i;

// Fictional thresholds: Silver is 6,000 PQP, so its Safe is 7,200, and Gold is 12,000, with 14,400.
const check = validateQualificationYears({
	years: [2098, 2099, 2100, 2101, 2102, 2103, 2104].map((activityYear) => ({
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
 * last 12 months but before the year, the typical PQP of a past trip in each cabin, and so much PQP from a
 * flight in those 12 months, as of `today`.
 */
function report(
	year: number,
	flights: number,
	pqp: number,
	history: number,
	typical: [TripCabin, number][],
	flown = 0,
	today = TODAY
): YearReport {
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
		today,
		typical.map(([cabin, typicalPqp]) => ({ cabin, typicalPqp }))
	);
}

/** Each tier's made-up chance, Silver's then Gold's. */
const chances = (silver: number | null, gold: number | null) => [
	{ tier: 'silver' as const, chancePercent: silver },
	{ tier: 'gold' as const, chancePercent: gold }
];

/**
 * The report with a made-up simulation: its chances, a range in whole PQP and a what-if for each cabin,
 * or none at all for `null`.
 */
function simulated(
	base: YearReport,
	simulation: {
		tiers: [number | null, number | null];
		range: [number, number];
		whatIfs: [TripCabin, number, number | null, number | null][];
	} | null
): YearReport {
	const pace = base.pace as YearPace;
	return {
		...base,
		pace: simulatedPace(
			pace,
			simulation && {
				runs: 100,
				tiers: chances(...simulation.tiers),
				range: { lowTenths: simulation.range[0] * 10, highTenths: simulation.range[1] * 10 },
				whatIfs: simulation.whatIfs.map(([cabin, typicalPqp, silver, gold]) => ({
					cabin,
					typicalPqp,
					tiers: chances(silver, gold)
				}))
			}
		)
	};
}

/** A day late in the year, with flights still to project, and the badges of a year on it (card #175). */
const LATE = '2098-12-20';
const BADGES_LATE = ['Fly more', 'Impossible'];

const THREE: [TripCabin, number][] = [
	['premium_economy', 190],
	['first', 710],
	['business', 1450]
];

/** A list of what-ifs as it reads, and what it stands under: the list of what to book, or the bar. */
interface WhatIfs {
	tier: 'Silver:' | 'Gold:';
	heading: string;
	rows: [string, string][];
	under: 'to-book' | 'bar';
}

const CASES: {
	what: string;
	report: YearReport;
	badges: string[];
	/** The text after each badge, or null for none, in the order of the badges. */
	chances: (string | null)[];
	range: string | null;
	whatIfs: WhatIfs[];
}[] = [
	{
		what: 'an On pace Silver and a Fly more Gold, each with what to book',
		report: simulated(report(2099, 1, 4000, 0, [['first', 710]], 9125), {
			tiers: [91, 22],
			range: [6900, 8800],
			whatIfs: [['first', 710, 96, 38]]
		}),
		badges: ['On pace', 'Fly more'],
		chances: ['91% chance', '22% chance'],
		range: '6,900 to 8,800',
		whatIfs: [
			{
				tier: 'Silver:',
				heading: 'Chance of Silver with one more trip:',
				rows: [['First:', '96%']],
				under: 'to-book'
			},
			{
				tier: 'Gold:',
				heading: 'Chance of Gold with one more trip:',
				rows: [['First:', '38%']],
				under: 'to-book'
			}
		]
	},
	{
		what: 'a Fly more Silver with three cabins, and an Impossible Gold that has a chance',
		report: simulated(report(2100, 1, 4500, 2100, THREE), {
			tiers: [8, 3],
			range: [4500, 5900],
			whatIfs: [
				['premium_economy', 190, 9, 3],
				['first', 710, 31, 4],
				['business', 1450, 100, 9]
			]
		}),
		badges: ['Fly more', 'Impossible'],
		chances: ['8% chance', null],
		range: '4,500 to 5,900',
		whatIfs: [
			{
				tier: 'Silver:',
				heading: 'Chance of Silver with one more trip:',
				rows: [
					['Economy Plus:', '9%'],
					['First:', '31%'],
					['Polaris:', '100%']
				],
				under: 'to-book'
			}
		]
	},
	{
		what: 'a Met Silver, whose what-if rows are null, and a Fly more Gold',
		report: simulated(
			report(2101, 4, 2500, 2500, [
				['first', 180],
				['business', 1900]
			]),
			{
				tiers: [null, 40],
				range: [11000, 13900],
				whatIfs: [
					['first', 180, null, 45],
					['business', 1900, null, 61]
				]
			}
		),
		badges: ['Met', 'Fly more'],
		chances: [null, '40% chance'],
		range: '11,000 to 13,900',
		whatIfs: [
			{
				tier: 'Gold:',
				heading: 'Chance of Gold with one more trip:',
				rows: [
					['First:', '45%'],
					['Polaris:', '61%']
				],
				under: 'to-book'
			}
		]
	},
	{
		what: 'both tiers On pace with Safe covered, so the what-ifs stand under the bar',
		report: simulated(report(2102, 1, 5700, 8700, THREE), {
			tiers: [100, 93],
			range: [13900, 15100],
			whatIfs: [
				['premium_economy', 190, 100, 94],
				['first', 710, 100, 96],
				['business', 1450, 100, 99]
			]
		}),
		badges: ['On pace', 'On pace'],
		chances: ['100% chance', '93% chance'],
		range: '13,900 to 15,100',
		whatIfs: [
			{
				tier: 'Silver:',
				heading: 'Chance of Silver with one more trip:',
				rows: [
					['Economy Plus:', '100%'],
					['First:', '100%'],
					['Polaris:', '100%']
				],
				under: 'bar'
			},
			{
				tier: 'Gold:',
				heading: 'Chance of Gold with one more trip:',
				rows: [
					['Economy Plus:', '94%'],
					['First:', '96%'],
					['Polaris:', '99%']
				],
				under: 'bar'
			}
		]
	},
	{
		what: 'no past trip, so no what-if row',
		report: simulated(report(2103, 1, 4500, 2100, []), {
			tiers: [12, 0],
			range: [6600, 7000],
			whatIfs: []
		}),
		badges: ['Fly more', 'Impossible'],
		chances: ['12% chance', null],
		range: '6,600 to 7,000',
		whatIfs: []
	},
	{
		what: 'no simulation',
		report: simulated(report(2104, 1, 4000, 0, [['first', 710]], 9125), null),
		badges: ['On pace', 'Fly more'],
		chances: [null, null],
		range: null,
		whatIfs: []
	},
	{
		what: 'nothing to project, on December 31, with a range',
		report: simulated(report(2098, 1, 4500, 0, THREE, 0, '2098-12-31'), {
			tiers: [5, 1],
			range: [4500, 4500],
			whatIfs: [
				['premium_economy', 190, 6, 2],
				['first', 710, 7, 2],
				['business', 1450, 8, 3]
			]
		}),
		badges: ['Fly more', 'Impossible'],
		chances: [null, null],
		range: null,
		whatIfs: []
	},
	{
		what: 'a range whose low end is below the current total (card #175)',
		report: simulated(report(2098, 1, 4537, 0, [], 0, LATE), {
			tiers: [2, 0],
			range: [4500, 4800],
			whatIfs: []
		}),
		badges: BADGES_LATE,
		chances: ['2% chance', null],
		range: '4,537 to 4,800',
		whatIfs: []
	},
	{
		what: 'a range wholly below the current total, so its ends are the same (card #175)',
		report: simulated(report(2098, 1, 4537, 0, [], 0, LATE), {
			tiers: [2, 0],
			range: [4400, 4500],
			whatIfs: []
		}),
		badges: BADGES_LATE,
		chances: ['2% chance', null],
		range: null,
		whatIfs: []
	}
];

/** The same report with no simulation, as the page was before card #173. */
const unsimulated = (each: YearReport): YearReport => simulated(each, null);

/**
 * Opens /years on one fictional year in a scheme, served alone, with or without its simulation, and waits
 * until it is settled.
 */
async function open(
	page: Page,
	shown: YearReport,
	scheme: (typeof SCHEMES)[number],
	withSimulation = true
): Promise<void> {
	const body = [yearReportJson(withSimulation ? shown : unsimulated(shown))];
	await page.unrouteAll();
	await page.route('**/api/*/years', (route) => route.fulfill({ json: body }));
	await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [
		SCHEME_KEY,
		scheme
	] as const);
	await page.goto(`/years/${shown.year}`);
	await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
	await expect(page.locator(`section[aria-labelledby="year-${shown.year}"]`)).toBeVisible();
	await expect(page.getByText(FOOTER_LINE)).toBeVisible();
	await page.waitForFunction(pageIsSettled, SETTLED_NAMES);
}

/** Requires the page to be no wider than its window. */
async function expectNoSidewaysScroll(page: Page, width: number, what: string): Promise<void> {
	expect(
		await page.evaluate(() => document.documentElement.scrollWidth),
		`/years scrolls sideways with ${what}`
	).toBeLessThanOrEqual(width);
}

/** What the page draws of the chances, the range and the what-ifs, with the edges of each text. */
async function drawn(page: Page) {
	return page.evaluate(() => {
		const text = (element: Element) => {
			const range = document.createRange();
			range.selectNodeContents(element);
			const { left, right, top, bottom } = range.getBoundingClientRect();
			return {
				says: (element.textContent ?? '').replace(/\s+/g, ' ').trim(),
				left,
				right,
				top,
				bottom,
				figures: getComputedStyle(element).fontVariantNumeric
			};
		};
		const parts = [...document.querySelectorAll('section .part')].filter((part) =>
			part.querySelector('.badge')
		);
		const projection = document.querySelector('.projection');
		const tail = projection?.querySelector('dt.tail');
		const estimated = [...(projection?.querySelectorAll('dt') ?? [])].find((each) =>
			each.textContent.startsWith('Estimated PQP by Dec 31')
		);
		return {
			chances: parts.map((part) => {
				const chance = part.querySelector('.chance');
				const badge = part.querySelector('.badge')!;
				if (chance === null) return null;
				return {
					...text(chance),
					// The figure alone, and the words after it, whose style is the chance's own.
					figure: text(chance.querySelector('.figure')!),
					wordsFigures: getComputedStyle(chance).fontVariantNumeric,
					badge: text(badge),
					inHeading: chance.closest('h3') === badge.closest('h3')
				};
			}),
			range:
				tail && estimated
					? {
							label: text(tail),
							value: text(tail.nextElementSibling!.querySelector('.number')!),
							estimated: text(estimated)
						}
					: null,
			whatIfs: parts.flatMap((part) => {
				const list = part.querySelector('.what-ifs');
				if (list === null) return [];
				const box = list.getBoundingClientRect();
				const toBook = part.querySelector('.to-book');
				const bar = part.querySelector('.pace-bar');
				return [
					{
						tier: part.querySelector('.name')!.textContent.trim(),
						heading: text(list.querySelector('dt')!),
						rows: [...list.querySelectorAll('.numbers > dt')].map((label) => ({
							label: text(label),
							value: text(label.nextElementSibling!.querySelector('.number')!)
						})),
						top: box.top,
						bottom: box.bottom,
						toBookBottom: toBook?.getBoundingClientRect().bottom ?? null,
						barBottom: bar?.getBoundingClientRect().bottom ?? null,
						detailTop: part.querySelector('.detail')!.getBoundingClientRect().top
					}
				];
			})
		};
	});
}

// The warm-up, so that no test pays for the dev server's first build of a page.
test.beforeAll(async ({ browser }) => {
	test.setTimeout(90_000);
	const page = await browser.newPage();
	await page.goto('/years');
	await expect(page.getByText(FOOTER_LINE)).toBeAttached({ timeout: 60_000 });
	await page.close();
});

test('has years whose API answer gives what the page MUST leave out', () => {
	const gold = CASES[1].report.pace?.tiers.find(({ tier }) => tier === 'gold');
	expect(gold?.chancePercent, 'The Impossible Gold has no chance to leave out').toBe(3);
	const last = CASES[6].report.pace!;
	expect(last.estimate.flights, 'The last day projects flights').toBeNull();
	expect(last.estimate.activity, 'The last day projects activity').toBeNull();
	expect(last.range, 'The last day has no range to leave out').not.toBeNull();
	for (const { report: late } of CASES.slice(-2)) {
		const { estimate, range } = late.pace!;
		expect(estimate.currentTenths, 'The late year has a current total of 4,537').toBe(45370);
		expect(estimate.flights, 'The late year projects no flights').not.toBeNull();
		expect(range!.lowTenths, 'The late year has no low end to raise').toBeLessThan(
			estimate.currentTenths
		);
	}
	const met = CASES[2].report.pace!.whatIfs as PaceWhatIf[];
	expect(met.map(({ tiers }) => tiers[0].chancePercent)).toEqual([null, null]);
});

for (const scheme of SCHEMES) {
	for (const width of [1024, 1280]) {
		test(`shows the chances, the range and the what-ifs at ${width} pixels in the ${scheme} scheme`, async ({
			page
		}) => {
			test.setTimeout(90_000);
			await page.setViewportSize({ width, height: 900 });
			for (const { what, report: shown, badges, chances: expected, range, whatIfs } of CASES) {
				await open(page, shown, scheme);
				expect(await page.locator('.badge').allTextContents(), what).toEqual(badges);
				await expectNoSidewaysScroll(page, width, what);
				const seen = await drawn(page);

				// The chance, right after the badge and on its line, in the badge's heading.
				expect(
					seen.chances.map((each) => each?.says ?? null),
					what
				).toEqual(expected);
				for (const chance of seen.chances) {
					if (chance === null) continue;
					expect(chance.left, `The chance is not after the badge with ${what}`).toBeGreaterThan(
						chance.badge.right
					);
					expect(chance.left - chance.badge.right, 'The chance is far from the badge').toBeLessThan(
						24
					);
					expect(chance.bottom > chance.badge.top && chance.top < chance.badge.bottom, what).toBe(
						true
					);
					expect(chance.inHeading, what).toBe(true);
					expect([chance.figure.figures, chance.wordsFigures], what).toEqual([
						'tabular-nums',
						'normal'
					]);
				}

				// The range, under the estimate by December 31.
				if (range === null) {
					expect(seen.range, what).toBeNull();
					expect(await page.locator('body').innerText(), what).not.toMatch(/Likely PQP/);
				} else {
					expect(seen.range?.label.says, what).toBe('Likely PQP by Dec 31, 8 years in 10:');
					expect(seen.range?.value.says, what).toBe(range);
					expect(seen.range!.label.top, what).toBeGreaterThanOrEqual(seen.range!.estimated.bottom);
					expect(Math.abs(seen.range!.label.left - seen.range!.estimated.left), what).toBeLessThan(
						1
					);
					expect(seen.range!.value.left, what).toBeGreaterThan(seen.range!.label.right);
					expect([seen.range!.label.figures, seen.range!.value.figures], what).toEqual([
						'normal',
						'tabular-nums'
					]);
				}

				// The what-ifs, under the list of what to book or under the bar, and before the detail.
				expect(
					seen.whatIfs.map(({ tier, heading, rows, toBookBottom }) => ({
						tier,
						heading: heading.says,
						rows: rows.map(({ label, value }) => [label.says, value.says]),
						under: toBookBottom === null ? 'bar' : 'to-book'
					})),
					what
				).toEqual(whatIfs);
				for (const list of seen.whatIfs) {
					const above = list.toBookBottom ?? list.barBottom!;
					expect(
						list.top,
						`The what-ifs are not under what is above them with ${what}`
					).toBeGreaterThan(above);
					expect(list.bottom, what).toBeLessThan(list.detailTop);
					const spread = (edges: number[]) => Math.max(...edges) - Math.min(...edges);
					expect(spread(list.rows.map(({ value }) => value.right)), what).toBeLessThanOrEqual(1);
					expect(list.heading.figures, what).toBe('normal');
					for (const { label, value } of list.rows) {
						expect(label.left, 'A cabin is not indented').toBeGreaterThan(list.heading.left + 16);
						expect(value.left, what).toBeGreaterThan(label.right);
						expect([label.figures, value.figures], what).toEqual(['normal', 'tabular-nums']);
					}
				}

				if (expected.every((each) => each === null) && whatIfs.length === 0 && range === null) {
					expect(await page.locator('body').innerText(), what).not.toMatch(NEW_WORDS);
				}
			}
		});
	}
}

test('has percentages of different lengths, so that a level right edge shows something', async ({
	page
}) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	await open(page, CASES[1].report, 'dark');
	const lefts = await page.locator('.what-ifs .number').evaluateAll((all) =>
		all.map((each) => {
			const range = document.createRange();
			range.selectNodeContents(each);
			return range.getBoundingClientRect().left;
		})
	);
	expect(Math.max(...lefts) - Math.min(...lefts)).toBeGreaterThan(1);
});

test('gives a screen reader the chance in the badge’s heading, and the what-ifs as terms', async ({
	page
}) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	await open(page, CASES[0].report, 'dark');
	await expect(
		page.getByRole('heading', { level: 3, name: 'Silver: On pace 91% chance' })
	).toBeVisible();
	const heard = (await page.locator('.what-ifs').first().ariaSnapshot())
		.split('\n')
		.map((line) => line.replaceAll('"', ''));
	expect(heard).toEqual([
		'- term: Chance of Silver with one more trip:',
		'- definition:',
		'  - term: First:',
		'  - definition: 96%'
	]);
});

for (const scheme of SCHEMES) {
	for (const width of [402, 1023]) {
		test(`shows nothing of it at ${width} pixels in the ${scheme} scheme, to the pixel`, async ({
			page
		}) => {
			test.setTimeout(90_000);
			await page.setViewportSize({ width, height: 874 });
			const shot = () => page.screenshot({ fullPage: true, animations: 'disabled' });
			for (const { what, report: shown, badges } of CASES) {
				await open(page, shown, scheme);
				expect(await page.locator('.badge').allTextContents(), what).toEqual(badges);
				await expectNoSidewaysScroll(page, width, what);
				for (const given of [
					await page.locator('body').innerText(),
					await page.locator('body').ariaSnapshot()
				]) {
					expect(given, what).toContain('PQP Earned/Booked');
					expect(given, what).not.toMatch(NEW_WORDS);
				}
				const withSimulation = await shot();
				await open(page, shown, scheme, false);
				expect(
					withSimulation.equals(await shot()),
					`The page is not the same as without the simulation with ${what}`
				).toBe(true);
			}
		});
	}
}
