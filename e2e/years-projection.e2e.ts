// Checks how /years draws the year's projected PQP on a computer, and that a phone shows nothing of it,
// in WebKit (card #154).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - The years come from fictional reports on dates far in the future, served in place of the years
//   API's answer, so nothing here depends on today's date or on the seed. Between them they have both
//   projected lines, each one alone, neither, a finished year, and numbers of every length: a tenth, a
//   total below zero and one of seven figures.
// - From 1024 pixels the numbers as they are shown MUST add up to the last one. Their right edges MUST
//   be level, each number MUST stay on one line, right of its label, and the numbers alone MUST be in
//   tabular figures. There MUST be one rule, above the last row: one line under the labels and one
//   under the numbers, at one height, with a space between them, each as wide as its column.
//   It MUST be in `--mdt-muted`, the colour Terry was shown, and not the fainter `--mdt-rule`.
// - The list MUST stand under everything that is flown or booked, which the PQF and the United-operated
//   flights are, and above the rule over Silver.
// - With nothing to project, and in a finished year, the page MUST have no such list at all.
// - Under 1024 pixels the page MUST be the same to the pixel as the page without the list, and what a
//   screen reader is given MUST NOT name it.
import { expect, test, type Page } from '@playwright/test';
import { validateQualificationYears } from '../src/lib/qualification-years.ts';
import { pageIsSettled, SETTLED_NAMES } from '../src/lib/scheme.ts';
import { yearReportJson } from '../src/lib/server/years.ts';
import { yearReport } from '../src/lib/year-standing.ts';

const FOOTER_LINE = /^Latest backup:/;
const TODAY = '2098-06-16';

const check = validateQualificationYears({
	years: [2097, 2098].map((activityYear) => ({
		activityYear,
		statusYear: activityYear + 1,
		source: 'https://example.com/fictional-thresholds',
		checked: '2095-01-01',
		tiers: {
			silver: { pqp: 6000, combined: { pqp: 5000, pqf: 15 }, unitedFlights: 4 },
			gold: { pqp: 12000, combined: { pqp: 10000, pqf: 30 }, unitedFlights: 4 }
		}
	}))
});
if (!check.ok) throw new Error(check.errors.join('\n'));
const { years } = check;

/** A fictional year from made-up flights and activity, each a date and its PQP. */
function report(
	year: number,
	flights: [string, number][],
	activity: [string, number, 'annual'?][] = []
) {
	return yearReport(
		year,
		flights.map(([departureDate, pqp]) => ({ departureDate, pqp, pqf: true })),
		activity.map(([date, pqp, annual]) => ({
			date,
			description: 'Fictional activity',
			pqpTenths: Math.round(pqp * 10),
			pqf: 0,
			annualRecurring: annual !== undefined
		})),
		years.find((each) => each.activityYear === year) ?? null,
		TODAY
	);
}

const CASES = [
	{
		what: 'both projected lines',
		report: report(
			2098,
			[
				['2098-02-03', 2700],
				['2098-09-14', 1500]
			],
			[['2098-03-01', 300]]
		),
		rows: [
			['Current total as of 2098-06-16:', '4,500'],
			['Projected flight PQP with 3.5 months remaining:', '798'],
			['Projected activity PQP with 6.5 months remaining:', '162'],
			['Estimated PQP by Dec 31:', '5,460']
		]
	},
	{
		what: 'a small flight booked late, which leaves the months before it projected',
		report: report(2098, [
			['2098-02-03', 2700],
			['2098-12-01', 200]
		]),
		rows: [
			['Current total as of 2098-06-16:', '2,900'],
			['Projected flight PQP with 6.5 months remaining:', '1,264'],
			['Estimated PQP by Dec 31:', '4,164']
		]
	},
	{
		what: 'no activity to project',
		report: report(2098, [['2098-02-03', 2700]], [['2098-01-01', 300, 'annual']]),
		rows: [
			['Current total as of 2098-06-16:', '3,000'],
			['Projected flight PQP with 6.5 months remaining:', '1,464'],
			['Estimated PQP by Dec 31:', '4,464']
		]
	},
	{
		what: 'no flights to project',
		report: report(2098, [['2098-12-31', 2700]], [['2098-03-01', 300.5]]),
		rows: [
			['Current total as of 2098-06-16:', '3,000.5'],
			['Projected activity PQP with 6.5 months remaining:', '163'],
			['Estimated PQP by Dec 31:', '3,163.5']
		]
	},
	{
		what: 'a total below zero',
		report: report(2098, [['2098-02-03', 2700]], [['2098-03-01', -12345.5]]),
		rows: [
			['Current total as of 2098-06-16:', '−9,645.5'],
			['Projected flight PQP with 6.5 months remaining:', '1,464'],
			['Estimated PQP by Dec 31:', '−8,181.5']
		]
	},
	{
		what: 'a total of seven figures',
		report: report(2098, [['2098-02-03', 900]], [['2098-03-01', 2345678.5]]),
		rows: [
			['Current total as of 2098-06-16:', '2,346,578.5'],
			['Projected flight PQP with 6.5 months remaining:', '488'],
			['Projected activity PQP with 6.5 months remaining:', '1,272,450'],
			['Estimated PQP by Dec 31:', '3,619,516.5']
		]
	}
];

const NOTHING = [
	{
		what: 'nothing to project',
		report: report(2098, [['2098-12-31', 2700]], [['2098-01-01', 300, 'annual']])
	},
	{ what: 'a finished year', report: report(2097, [['2097-12-01', 2700]], [['2097-11-01', 300]]) }
];

/** Opens /years on one fictional year and waits until it is settled, with its footer drawn. */
async function open(page: Page, only: ReturnType<typeof report>): Promise<void> {
	await page.route('**/api/*/years', (route) => route.fulfill({ json: [yearReportJson(only)] }));
	await page.goto(`/years/${only.year}`);
	await expect(page.locator('section').first()).toBeVisible();
	await expect(page.getByText(FOOTER_LINE)).toBeVisible();
	await page.waitForFunction(pageIsSettled, SETTLED_NAMES);
}

/** The projected list as it is drawn: each row's texts and their edges, and the rules of its cells. */
async function drawnList(page: Page) {
	return page.locator('.projection').evaluate((list) => {
		const text = (element: Element) => {
			const range = document.createRange();
			range.selectNodeContents(element);
			const { left, right, top } = range.getBoundingClientRect();
			const tops = [...range.getClientRects()].map((line) => Math.round(line.top));
			return { says: element.textContent, left, right, top, lines: new Set(tops).size };
		};
		const rule = (element: Element) => {
			const { left, right, top } = element.getBoundingClientRect();
			const style = getComputedStyle(element);
			return {
				left,
				right,
				top,
				width: style.borderTopWidth,
				below: style.borderBottomWidth,
				drawn: `${style.borderTopStyle} ${style.borderTopColor}`
			};
		};
		return [...list.querySelectorAll('dl > dt')]
			.filter((label) => label.closest('.numbers') !== null)
			.map((label) => {
				const number = label.nextElementSibling!.querySelector('.number')!;
				return {
					label: text(label),
					number: text(number),
					rules: [rule(label), rule(number)],
					figures: [label, number].map((each) => getComputedStyle(each).fontVariantNumeric)
				};
			});
	});
}

/** A number as it is shown, in tenths, so that a sum of them is exact. */
function tenths(shown: string): number {
	return Math.round(Number(shown.replaceAll(',', '').replace('−', '-')) * 10);
}

// The warm-up, so that no test pays for the dev server's first build of a page.
test.beforeAll(async ({ browser }) => {
	test.setTimeout(90_000);
	const page = await browser.newPage();
	await page.goto('/years');
	await expect(page.getByText(FOOTER_LINE)).toBeAttached({ timeout: 60_000 });
	await page.close();
});

for (const { width, percent } of [
	{ width: 1280, percent: 100 },
	{ width: 1024, percent: 100 },
	{ width: 1024, percent: 200 }
]) {
	for (const { what, report, rows } of CASES) {
		test(`draws the projected PQP with ${what} at ${width} pixels with ${percent}% text`, async ({
			page
		}) => {
			await page.setViewportSize({ width, height: 900 });
			await open(page, report);
			await page.addStyleTag({ content: `html { font-size: ${percent}%; }` });

			const drawn = await drawnList(page);
			expect(drawn.map(({ label, number }) => [label.says, number.says])).toEqual(rows);
			const numbers = drawn.map(({ number }) => tenths(number.says ?? ''));
			expect(
				numbers.slice(0, -1).reduce((sum, each) => sum + each, 0),
				'The numbers do not add up to the last one'
			).toBe(numbers.at(-1));

			const rights = drawn.map(({ number }) => number.right);
			expect(Math.max(...rights) - Math.min(...rights), 'The right edges').toBeLessThanOrEqual(1);
			for (const { label, number, figures } of drawn) {
				expect(number.lines, `The lines of ${number.says}`).toBe(1);
				expect(number.left, `${number.says} is not after its label`).toBeGreaterThan(label.right);
				expect(figures).toEqual(['normal', 'tabular-nums']);
			}

			// The one rule, in two parts, above the last row.
			const last = drawn.at(-1)!;
			const above = drawn.at(-2)!;
			expect(drawn.map(({ rules }) => rules.map((rule) => [rule.width, rule.below]))).toEqual(
				drawn.map((row) => [0, 1].map(() => [row === last ? '1px' : '0px', '0px']))
			);
			const muted = await page.locator('section').evaluate((section) => {
				const probe = section.appendChild(document.createElement('span'));
				probe.style.color = 'var(--mdt-muted)';
				const { color } = getComputedStyle(probe);
				probe.remove();
				return color;
			});
			const [underLabels, underNumbers] = last.rules;
			for (const { drawn } of last.rules) {
				expect(drawn, 'The rule is not in the muted colour').toBe(`solid ${muted}`);
			}
			expect(Math.abs(underLabels.top - underNumbers.top)).toBeLessThan(0.1);
			expect(underLabels.top).toBeGreaterThan(above.number.top);
			expect(underLabels.top).toBeLessThan(last.number.top);
			expect(underNumbers.left - underLabels.right, 'The space in the rule').toBeGreaterThan(8);
			expect(underLabels.right).toBeGreaterThanOrEqual(
				Math.max(...drawn.map(({ label }) => label.right)) - 1
			);
			expect(underNumbers.left).toBeLessThanOrEqual(
				Math.min(...drawn.map(({ number }) => number.left)) + 1
			);
			expect(Math.abs(underNumbers.right - last.number.right)).toBeLessThanOrEqual(1);

			// It stands between what is flown or booked and the rule over Silver.
			const places = await page.locator('section').evaluate((section) => {
				const box = (selector: string) =>
					[...section.querySelectorAll(selector)].map((each) => each.getBoundingClientRect());
				const [list] = box('.projection');
				const before = [...box('.count'), ...box('.flights')];
				return {
					before: before.length,
					over: list.top - Math.max(...before.map(({ bottom }) => bottom)),
					under: box('.part')[0].top - list.bottom
				};
			});
			const space = (16 * percent) / 100;
			expect(places.before, 'The PQF and the flights').toBe(2);
			expect(places.over, 'The space above the list').toBeCloseTo(space, 0);
			expect(places.under, 'The space under the list').toBeCloseTo(space, 0);

			expect(
				await page.evaluate(() => document.documentElement.scrollWidth),
				'/years scrolls sideways'
			).toBeLessThanOrEqual(width);
		});
	}
}

test('has no list, heading or gap of it with nothing to project or in a finished year', async ({
	page
}) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	for (const { what, report } of NOTHING) {
		await open(page, report);
		await expect(page.locator('.projection, .ruled'), what).toHaveCount(0);
		expect(await page.locator('body').innerText(), what).not.toMatch(
			/Projected PQP|Current total|Estimated PQP/
		);
		const gap = await page.locator('section').evaluate((section) => {
			const flights = section.querySelector('.flights')!.getBoundingClientRect();
			return section.querySelector('.part')!.getBoundingClientRect().top - flights.bottom;
		});
		expect(gap, `The space over Silver's rule with ${what}`).toBeCloseTo(16, 0);
	}
});

for (const width of [320, 402, 1023]) {
	test(`shows nothing of the projected PQP at ${width} pixels, to the pixel`, async ({ page }) => {
		await page.setViewportSize({ width, height: 874 });
		const shot = () => page.screenshot({ fullPage: true, animations: 'disabled' });
		for (const { what, report } of CASES) {
			await open(page, report);
			await expect(page.locator('.projection')).toHaveCount(1);
			for (const given of [
				await page.locator('body').innerText(),
				await page.locator('body').ariaSnapshot()
			]) {
				expect(given, what).toContain('PQP Earned/Booked');
				expect(given, what).not.toMatch(
					/Projected (?:PQP|flight|activity)|Current total|Estimated PQP/
				);
			}
			const whole = await shot();
			await page.locator('.projection').evaluate((list) => {
				list.remove();
			});
			expect(whole.equals(await shot()), `The list leaves something behind with ${what}`).toBe(
				true
			);
		}
	});
}
