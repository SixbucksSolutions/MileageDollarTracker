// Checks the bar that /years draws under a tier's badge, in WebKit (v1.04, card #155): which tiers have
// one, what it says, and where it stands.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - The years come from fictional reports on dates far in the future, served in place of the years
//   API's answer. Between them they have each of the four badges, a tier met by its combined path too,
//   a tier short only of United-operated flights, with something to project and without, a tier with no
//   PQP, a tier with a threshold of zero, a finished year and a year with no thresholds.
// - A tier whose badge is Met, On pace or Fly more MUST have one bar. An Impossible tier, a tier whose
//   bar is null in the pace, and every tier of a year with no pace MUST have none.
// - A screen reader MUST be given the tier's name and badge, its line, the bar's two labels and then its
//   key, each once and in that order, and on a computer the tier's detail after them.
// - An On pace tier's margin MUST be the last share of its bar's key less 100%, and a met tier's the share
//   flown or booked less 100%. /pace draws no bar, so its line is held to the key that /years draws for
//   the same year (card #161).
// - The bar MUST start at the tier's left edge, under the badge and the line, and be as wide as the
//   year, up to 640 CSS pixels, the approved mockup's width. On a computer it MUST be over the detail.
// - /years MUST NOT scroll sideways at 320 or 402 pixels, at 100% or at 200% text.
// - The seed year MUST show Silver's bar, because the contrast check (`scripts/check-contrast.js`) opens
//   that year and judges only what it shows. The seed projects nothing, so its key has one entry. The
//   check sees the other, `Projected`, in a fictional year of its own.
// - `e2e/pace-bar.e2e.ts` measures the inside of the bar, and `e2e/years-sum.e2e.ts` the whole reading
//   order of a year.
import { expect, test, type Page } from '@playwright/test';
import { seededAddress, seededYear } from '../scripts/page-paths.js';
import { validateQualificationYears } from '../src/lib/qualification-years.ts';
import { pageIsSettled, SETTLED_NAMES } from '../src/lib/scheme.ts';
import { yearReportJson } from '../src/lib/server/years.ts';
import { yearReport } from '../src/lib/year-standing.ts';

const FOOTER_LINE = /^Latest backup:/;

/** The widest that the bar may be, in CSS pixels: the approved mockup's width. */
const WIDEST = 640;

const TODAY = '2098-06-01';

// Fictional thresholds: Silver is 6,000 PQP and Gold 12,000. 2102 has a combined path for both, and in
// 2104 Silver needs no PQP.
const check = validateQualificationYears({
	years: [2097, 2099, 2100, 2101, 2102, 2103, 2104, 2105, 2106].map((activityYear) => {
		const combined = activityYear === 2102;
		return {
			activityYear,
			statusYear: activityYear + 1,
			source: 'https://example.com/fictional-thresholds',
			checked: '2095-01-01',
			tiers: {
				silver: {
					pqp: activityYear === 2104 ? 0 : 6000,
					...(combined && { combined: { pqp: 5000, pqf: 15 } }),
					unitedFlights: 4
				},
				gold: {
					pqp: 12000,
					...(combined && { combined: { pqp: 10000, pqf: 30 } }),
					unitedFlights: 4
				}
			}
		};
	})
});
if (!check.ok) throw new Error(check.errors.join('\n'));
const { years: thresholds } = check;

/**
 * A fictional year with so many made-up flights of so much PQP each, and so much PQP from activity in
 * the last 12 months but before the year. A year after 2098 has no flight flown to project and all its
 * months left for activity, so its estimate is the sum of the two.
 */
function report(year: number, flights: number, pqp: number, history: number) {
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
		TODAY
	);
}

const REPORTS = [
	report(2095, 1, 1234, 0),
	report(2097, 4, 1750, 0),
	report(2099, 1, 4500, 2100),
	report(2100, 4, 1620, 1620),
	report(2101, 1, 5700, 8700),
	report(2102, 15, 500, 6000),
	report(2103, 1, 0, 0),
	report(2104, 1, 2500, 0),
	report(2105, 3, 3320, 3600),
	report(2106, 3, 3320, 0)
];

/** What each year's tiers say up to their detail, Silver's and then Gold's, each part on its own. */
const SAYS: { what: string; year: number; tiers: string[][] }[] = [
	{ what: 'a year with no thresholds', year: 2095, tiers: [] },
	{ what: 'a finished year', year: 2097, tiers: [['Silver: met'], ['Gold: not met']] },
	{
		what: 'Fly more and Impossible',
		year: 2099,
		tiers: [
			[
				'Silver: Fly more',
				'Projected: 110% of required PQP',
				'Silver 6,000',
				'Safe 7,200',
				'Flown or booked: 75%',
				'Projected: 110%'
			],
			['Gold: Impossible']
		]
	},
	{
		what: 'Met',
		year: 2100,
		tiers: [
			[
				'Silver: Met as of 2100-02-13',
				'Safety margin: 8%',
				'Silver 6,000',
				'Safe 7,200',
				'Flown or booked: 108%',
				'Projected: 135%'
			],
			['Gold: Impossible']
		]
	},
	{
		what: 'On pace',
		year: 2101,
		tiers: [
			[
				'Silver: On pace',
				'Projected safety margin: 140%',
				'Silver 6,000',
				'Safe 7,200',
				'Flown or booked: 95%',
				'Projected: 240%'
			],
			[
				'Gold: On pace',
				'Projected safety margin: 20%',
				'Gold 12,000',
				'Safe 14,400',
				'Flown or booked: 47%',
				'Projected: 120%'
			]
		]
	},
	{
		// 7,500 PQP is 150% of the combined path's 5,000, which Silver is measured over.
		what: 'Met over a combined path',
		year: 2102,
		tiers: [
			[
				'Silver: Met as of 2102-02-21',
				'Safety margin: 50%',
				'Silver 5,000',
				'Safe 6,000',
				'Flown or booked: 150%',
				'Projected: 270%'
			],
			[
				'Gold: Fly more',
				'Projected: 112% of required PQP',
				'Gold 12,000',
				'Safe 14,400',
				'Flown or booked: 62%',
				'Projected: 112%'
			]
		]
	},
	{
		what: 'no PQP',
		year: 2103,
		tiers: [
			['Silver: Fly more', 'Silver 6,000', 'Safe 7,200', 'Flown or booked: 0%'],
			['Gold: Impossible']
		]
	},
	{
		what: 'a threshold of zero',
		year: 2104,
		tiers: [['Silver: On pace'], ['Gold: Impossible']]
	},
	{
		// 9,960 PQP, and 13,560 with what is projected.
		what: 'On pace, short only of flights',
		year: 2105,
		tiers: [
			[
				'Silver: On pace',
				'Projected safety margin: 126%',
				'Silver 6,000',
				'Safe 7,200',
				'Flown or booked: 166%',
				'Projected: 226%'
			],
			[
				'Gold: Fly more',
				'Projected: 113% of required PQP',
				'Gold 12,000',
				'Safe 14,400',
				'Flown or booked: 83%',
				'Projected: 113%'
			]
		]
	},
	{
		what: 'On pace, short only of flights and with nothing to project',
		year: 2106,
		tiers: [
			[
				'Silver: On pace',
				'Projected safety margin: 66%',
				'Silver 6,000',
				'Safe 7,200',
				'Flown or booked: 166%'
			],
			['Gold: Impossible']
		]
	}
];

async function settled(page: Page): Promise<void> {
	await expect(page.locator('section').first()).toBeVisible();
	await expect(page.getByText(FOOTER_LINE)).toBeVisible();
	await page.waitForFunction(pageIsSettled, SETTLED_NAMES);
}

async function open(page: Page, year: number): Promise<void> {
	const body = [...REPORTS].reverse().map(yearReportJson);
	await page.route('**/api/*/years', (route) => route.fulfill({ json: body }));
	await page.goto(`/years/${year}`);
	await settled(page);
}

/** A tier as a screen reader is given it: its headings' names, its paragraphs, and its terms. */
async function heard(page: Page): Promise<string[][]> {
	const tiers: string[][] = [];
	for (const part of await page.locator('.part').all()) {
		const snapshot = await part.ariaSnapshot();
		// The standing without the booked flights, which a phone hides, is no tier.
		if (snapshot === '' || snapshot.includes('Without booked flights')) continue;
		tiers.push(
			snapshot.split('\n').flatMap((line) => {
				const heading = /^- '?heading "(.*)" \[level=3\]/.exec(line);
				if (heading !== null) return [heading[1]];
				// The parts of a heading, which its name has already given, are nested, as a list's are.
				if (line.startsWith(' ')) return [];
				const text = /^- (paragraph|term): (.*)$/.exec(line);
				if (text !== null) {
					const words = text[2].startsWith('"') ? (JSON.parse(text[2]) as string) : text[2];
					return [text[1] === 'term' ? `term ${words}` : words];
				}
				if (line === '- definition:') return [];
				throw new Error(`A tier is heard as more than its text: ${line}`);
			})
		);
	}
	return tiers;
}

/** Where each tier's bar stands among the parts of its tier. */
async function bars(page: Page) {
	return page.locator('.pace-bar').evaluateAll((all) =>
		all.map((bar) => {
			const part = bar.closest('.part')!;
			const track = bar.querySelector('.track')!.getBoundingClientRect();
			const own = bar.getBoundingClientRect();
			const above = part.querySelector('p.line') ?? part.querySelector('.status')!;
			const detail = part.querySelector('.detail')!.getClientRects()[0];
			const badge = part.querySelector('.name')!.getBoundingClientRect();
			return {
				left: track.left - badge.left,
				width: track.width,
				column: part.getBoundingClientRect().width,
				under: own.top - above.getBoundingClientRect().bottom,
				overDetail: detail === undefined ? null : detail.top >= own.bottom
			};
		})
	);
}

// The warm-up, so that no test pays for the dev server's first build of a page.
test.beforeAll(async ({ browser }) => {
	test.setTimeout(150_000);
	const page = await browser.newPage();
	await page.goto('/years');
	await expect(page.getByText(FOOTER_LINE)).toBeAttached({ timeout: 60_000 });
	await page.close();
});

for (const width of [402, 1280]) {
	const computer = width >= 1024;
	for (const { what, year, tiers } of SAYS) {
		test(`gives a bar to the tiers that have one, with ${what}, at ${width} pixels`, async ({
			page
		}) => {
			await page.setViewportSize({ width, height: 874 });
			await open(page, year);
			const given = await heard(page);
			expect(given.map((tier) => tier.filter((each) => !each.startsWith('term ')))).toEqual(tiers);
			for (const tier of given) {
				const first = tier.findIndex((each) => each.startsWith('term '));
				expect(first === -1, 'A computer alone shows the detail').toBe(!computer);
				if (computer) {
					expect(
						tier.slice(first).every((each) => each.startsWith('term ')),
						'The bar is heard after the detail'
					).toBe(true);
				}
			}

			const drawn = await bars(page);
			const labelled = tiers.filter((tier) => tier.some((each) => each.startsWith('Safe ')));
			expect(drawn).toHaveLength(labelled.length);
			for (const { left, width, column, under, overDetail } of drawn) {
				expect(Math.abs(left), 'The bar does not start at the tier’s left edge').toBeLessThan(0.5);
				expect(width, 'The bar’s width').toBeCloseTo(Math.min(column, WIDEST), 0);
				expect(under, 'The space between the bar and what is over it').toBeCloseTo(8, 0);
				expect(overDetail).toBe(computer ? true : null);
			}
			if (computer) {
				for (const { column } of drawn) {
					expect(column, 'The year is too narrow to show the widest bar').toBeGreaterThan(WIDEST);
				}
			}
		});
	}
}

test('gives each margin as the bar’s key does, on /years and on /pace', async ({ page }) => {
	await page.setViewportSize({ width: 402, height: 874 });
	const percent = (text: string | undefined) => Number(/(-?[\d,]+)%/.exec(text ?? '')?.[1]);
	/** The margin of each tier that a page gives one, by year and tier, from the key on /years. */
	const keyed = new Map<string, { line: string; margin: number }>();
	for (const { year } of SAYS) {
		await open(page, year);
		for (const [name, ...rest] of await heard(page)) {
			const line = rest.find((each) => each.includes('afety margin: '));
			if (line === undefined) continue;
			const key = rest.filter((each) => /^(Flown or booked|Projected): -?[\d,]+%$/.test(each));
			const share = percent(name.includes(': Met') ? key[0] : key.at(-1));
			keyed.set(`${year} ${name}`, { line, margin: share - 100 });
			expect(percent(line), `${year} ${name} on /years`).toBe(share - 100);
		}
	}
	expect([...keyed.keys()]).toEqual(
		expect.arrayContaining(['2105 Silver: On pace', '2106 Silver: On pace'])
	);

	await page.goto('/pace');
	await settled(page);
	const lines = new Map<string, string>();
	for (const { year } of SAYS) {
		const section = page.locator(`section[aria-labelledby="year-${year}"]`);
		const texts = await section.locator('.status, p.line').allInnerTexts();
		const words = texts.map((text) => text.replace(/\s+/g, ' ').trim());
		words.forEach((text, index) => {
			if (text.includes('afety margin: ')) lines.set(`${year} ${words[index - 1]}`, text);
		});
	}
	const same = (name: string) => name.toLowerCase();
	expect([...lines].map(([name, line]) => [same(name), line])).toEqual(
		[...keyed].map(([name, { line }]) => [same(name), line])
	);
});

for (const width of [320, 402]) {
	for (const percent of [100, 200]) {
		test(`does not scroll sideways at ${width} pixels with ${percent}% text`, async ({ page }) => {
			await page.setViewportSize({ width, height: 874 });
			for (const { year } of SAYS) {
				await open(page, year);
				await page.addStyleTag({ content: `html { font-size: ${percent}%; }` });
				const { size, scrollWidth } = await page.evaluate(() => ({
					size: getComputedStyle(document.body).fontSize,
					scrollWidth: document.documentElement.scrollWidth
				}));
				expect(size, 'The text did not grow, so this shows nothing').toBe(
					`${(16 * percent) / 100}px`
				);
				expect(scrollWidth, `${year} scrolls sideways`).toBeLessThanOrEqual(width);
			}
		});
	}
}

test('shows Silver’s bar in the seed year, for the contrast check', async ({ page }) => {
	await page.goto(seededAddress('/years'));
	await settled(page);
	await expect(page.locator(`section[aria-labelledby="year-${seededYear()}"]`)).toBeVisible();
	await expect(page.locator('.pace-bar')).toHaveCount(1);
	// The seed's 10,700.6 PQP over Silver's 6,000, and nothing projected.
	const texts = (await heard(page))[0];
	expect(texts.slice(-4)).toEqual([
		'Safety margin: 78%',
		'Silver 6,000',
		'Safe 7,200',
		'Flown or booked: 178%'
	]);
});
