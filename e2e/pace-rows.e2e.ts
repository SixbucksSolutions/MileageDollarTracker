// Fails when the years on /pace come out of their rows on a computer (card #124).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - Where years sit side by side, 1024 CSS pixels and wider, each part of a year MUST start at the
//   same height as the same part of the year beside it: the heading, and each tier's badge and the
//   line under it by its tier (card #141; Terry, 2026-12-14: "Silver should start at same y for all
//   years"). A tier is found by its name in bold, never by its place in the year.
// - A year whose tier has no line MUST leave that line's row empty, so that the next tier's badge
//   still starts where the badge of the year beside it does.
// - The years come from fictional reports, served in place of the years API's answer, so that the
//   test chooses years whose tiers differ. Every flight and threshold here is made up, on dates far
//   in the future. Each test requires the difference it rests on, such as a line that one year has
//   and the other lacks, or a badge's row that is taller in one year, so that a test whose data
//   stopped differing fails instead of passing.
// - The test MUST also serve a year whose tiers come in another order than `TIERS`, beside one in
//   that order, because a part placed by its position in the year lands in the right row whenever
//   the tiers come in `TIERS` order.
// - With more than two years, they MUST wrap two to a row, and below 1024 pixels the years MUST
//   stay one above the next, with no row left empty for a line that a tier lacks.
// - Each test waits for the footer's `Latest backup:` line, as `e2e/phone.e2e.ts` does, so it
//   needs the local database migrated and seeded, and it runs with the phone guard.
import { expect, test, type Page } from '@playwright/test';
import { validateQualificationYears } from '../src/lib/qualification-years.ts';
import { yearReportJson } from '../src/lib/server/years.ts';
import { yearReport, type YearReport } from '../src/lib/year-standing.ts';

const FOOTER_LINE = /^Latest backup:/;

// Fictional thresholds: Silver is 6,000 PQP and Gold 12,000, each with four United-operated flights.
const check = validateQualificationYears({
	years: [2097, 2098, 2100, 2101].map((activityYear) => ({
		activityYear,
		statusYear: activityYear + 1,
		source: 'https://example.com/fictional-thresholds',
		checked: '2096-01-01',
		tiers: {
			silver: { pqp: 6000, unitedFlights: 4 },
			gold: { pqp: 12000, unitedFlights: 4 }
		}
	}))
});
if (!check.ok) throw new Error(check.errors.join('\n'));
const thresholds = (year: number) => check.years.find((each) => each.activityYear === year) ?? null;

const flight = (departureDate: string, pqp: number) => ({ departureDate, pqp, pqf: false });

// 2097 has no PQP yet, so neither tier has a line: Fly more and Impossible.
const noPqp = yearReport(2097, [], [], thresholds(2097), '2097-02-01');

// 2098 is behind: Silver is Fly more with a line, and Gold Impossible.
const behind = yearReport(
	2098,
	[flight('2098-02-01', 1000), flight('2098-08-14', 3000)],
	[],
	thresholds(2098),
	'2098-03-03'
);

/** Four flights of so many PQP each, the last on April 5. */
const four = (year: number, pqp: number) =>
	['01', '02', '03', '04'].map((month) => flight(`${year}-${month}-05`, pqp));

// 2100 has met both tiers, so each has a date beside its badge and a line.
const met = yearReport(2100, four(2100, 3000), [], thresholds(2100), '2100-06-15');

// 2101 has met Silver, and Gold is on pace. Some tests serve it with its tiers in the reverse of
// `TIERS`, Gold first.
const silverMet = yearReport(2101, four(2101, 1750), [], thresholds(2101), '2101-06-15');

/**
 * Serves the reports in place of the years API's answer, newest first as the API lists them, with
 * the pace's tiers of each year in `reverse` in the reverse order.
 */
async function serve(page: Page, reports: YearReport[], reverse: number[] = []): Promise<void> {
	const body = [...reports]
		.sort((a, b) => b.year - a.year)
		.map((report) => {
			const json = yearReportJson(report);
			if (reverse.includes(report.year) && json.pace !== null) json.pace.tiers.reverse();
			return json;
		});
	await page.route('**/api/*/years', (route) => route.fulfill({ json: body }));
}

/** Where a box sits on the page, to a tenth of a pixel. */
interface Box {
	top: number;
	bottom: number;
	left: number;
}

/** Where a tier's badge and its line sit. A line the tier does not have is null. */
interface TierBoxes {
	name: Box;
	badge: Box;
	/** The paragraph of the badge, with the tier's name and the date it was met. */
	status: Box;
	line: Box | null;
}

/** Where each part of one year sits. */
interface Parts {
	section: Box;
	heading: Box;
	/** Each tier, found by its name, such as `Silver`. */
	tiers: Record<'Silver' | 'Gold', TierBoxes>;
	/** The tiers' names in the order of the page. */
	order: string[];
}

async function parts(page: Page, year: number): Promise<Parts> {
	return page.evaluate((year) => {
		const box = (element: Element) => {
			const rect = element.getBoundingClientRect();
			const round = (value: number) => Math.round((value + window.scrollY) * 10) / 10;
			return { top: round(rect.top), bottom: round(rect.bottom), left: Math.round(rect.left) };
		};
		const section = document.querySelector(`section[aria-labelledby="year-${year}"]`);
		const heading = section?.querySelector('h2');
		if (!section || !heading) throw new Error(`The ${year} section lacks a part.`);
		const all = [...section.querySelectorAll('p.status')];
		const nameOf = (status: Element) => status.querySelector('strong')?.textContent ?? '';
		const tier = (name: string) => {
			const status = all.find((each) => nameOf(each) === `${name}:`);
			const strong = status?.querySelector('strong');
			const badge = status?.querySelector('.badge');
			if (!status || !strong || !badge) throw new Error(`${year} lacks ${name}'s badge.`);
			const next = status.nextElementSibling;
			return {
				name: box(strong),
				badge: box(badge),
				status: box(status),
				line: next?.matches('p.line') ? box(next) : null
			};
		};
		return {
			section: box(section),
			heading: box(heading),
			tiers: { Silver: tier('Silver'), Gold: tier('Gold') },
			order: all.map(nameOf)
		};
	}, year);
}

/** Opens /pace on the reports at the window's width, and waits for every year and the footer. */
async function open(
	page: Page,
	reports: YearReport[],
	width: number,
	reverse: number[] = []
): Promise<void> {
	await page.setViewportSize({ width, height: 900 });
	await serve(page, reports, reverse);
	await page.goto('/pace');
	for (const report of reports) {
		await expect(page.locator(`section[aria-labelledby="year-${report.year}"]`)).toBeVisible();
	}
	await expect(page.getByText(FOOTER_LINE)).toBeVisible();
}

/** Requires the same part of two years to start at the same height. */
function sameTop(part: string, a: Box | null | undefined, b: Box | null | undefined): void {
	expect(a, `${part} is missing in the first year`).toBeTruthy();
	expect(b, `${part} is missing in the second year`).toBeTruthy();
	expect(
		Math.abs((a?.top ?? 0) - (b?.top ?? 0)),
		`${part} starts at ${a?.top}px in one year and ${b?.top}px in the other`
	).toBeLessThanOrEqual(0.5);
}

/**
 * Requires two years side by side, the first on the left, each with its parts in order, and their
 * headings, their badges and the lines that both have each at one height.
 */
function sideBySide(a: Parts, b: Parts): void {
	expect(b.section.left, 'The years do not sit side by side').toBeGreaterThan(a.section.left);
	inOrder(a);
	inOrder(b);
	sameTop('The heading', a.heading, b.heading);
	for (const tier of ['Silver', 'Gold'] as const) {
		sameTop(`${tier}'s name`, a.tiers[tier].name, b.tiers[tier].name);
		sameTop(`${tier}'s badge`, a.tiers[tier].badge, b.tiers[tier].badge);
		if (a.tiers[tier].line !== null && b.tiers[tier].line !== null) {
			sameTop(`${tier}'s line`, a.tiers[tier].line, b.tiers[tier].line);
		}
	}
}

/**
 * Requires a year's parts one below the other, in `TIERS` order, with none over another, so that
 * parts piled on one line cannot pass for parts in their rows.
 */
function inOrder(year: Parts): void {
	const { Silver, Gold } = year.tiers;
	const boxes = [year.heading, Silver.status, Silver.line, Gold.status, Gold.line].filter(
		(box) => box !== null
	);
	for (let index = 1; index < boxes.length; index += 1) {
		expect(
			boxes[index].top,
			`A part starts at ${boxes[index].top}px, above the end of the part before it`
		).toBeGreaterThanOrEqual(boxes[index - 1].bottom - 0.5);
	}
}

test.use({ viewport: { width: 1280, height: 900 }, isMobile: false, hasTouch: false });

// The warm-up, so that no test pays for the dev server's first build of the page.
test.beforeAll(async ({ browser }) => {
	test.setTimeout(150_000);
	const page = await browser.newPage();
	await page.goto('/pace');
	await expect(page.getByText(FOOTER_LINE)).toBeAttached({ timeout: 60_000 });
	await page.close();
});

for (const width of [1280, 1024]) {
	test(`keeps each tier's badge and line in their rows at ${width} pixels`, async ({ page }) => {
		await open(page, [behind, met], width);
		const [a, b] = [await parts(page, 2098), await parts(page, 2100)];
		// What the test rests on: Silver has a line in both, and Gold only in 2100.
		expect([a.tiers.Silver.line, b.tiers.Silver.line, b.tiers.Gold.line]).not.toContain(null);
		expect(a.tiers.Gold.line, '2098 has a line for Gold').toBeNull();
		sideBySide(a, b);
	});
}

test('leaves the row of a line that a tier lacks empty', async ({ page }) => {
	await open(page, [noPqp, met], 1280);
	const [a, b] = [await parts(page, 2097), await parts(page, 2100)];
	expect([a.tiers.Silver.line, a.tiers.Gold.line], '2097 has a line').toEqual([null, null]);
	sideBySide(a, b);
	// Gold's badge starts below where 2100's Silver line ends, though 2097 has nothing there.
	expect(a.tiers.Gold.badge.top).toBeGreaterThan(b.tiers.Silver.line?.bottom ?? Infinity);
	// Both years end at one height, below 2100's Gold line.
	expect(Math.abs(a.section.bottom - b.section.bottom)).toBeLessThanOrEqual(0.5);
});

test('keeps the rows when one year’s badge row is taller', async ({ page }) => {
	await open(page, [behind, silverMet], 1024);
	// Text at twice its size leaves no room beside 2101's Silver badge for its date, which drops
	// under, so that year's row is taller. Media queries do not follow this size, so the years stay
	// side by side.
	await page.addStyleTag({ content: 'html { font-size: 200%; }' });
	const [a, b] = [await parts(page, 2098), await parts(page, 2101)];
	const height = (box: Box) => box.bottom - box.top;
	expect(
		height(b.tiers.Silver.status),
		"2101's Silver badge row is no taller than 2098's, so the test shows nothing"
	).toBeGreaterThan(height(a.tiers.Silver.status) * 1.5);
	expect([a.tiers.Silver.line, b.tiers.Silver.line]).not.toContain(null);
	sideBySide(a, b);
});

test('wraps three years two to a row, and keeps each pair in its rows', async ({ page }) => {
	await open(page, [noPqp, behind, met], 1280);
	const [a, b, c] = [await parts(page, 2097), await parts(page, 2098), await parts(page, 2100)];
	sideBySide(a, b);
	inOrder(c);
	expect(c.section.left, 'The third year is not under the first').toBe(a.section.left);
	expect(c.heading.top, 'The third year starts before the first pair ends').toBeGreaterThanOrEqual(
		Math.max(a.section.bottom, b.section.bottom)
	);
});

test('keeps one year above the next below 1024 pixels, with no row left empty', async ({
	page
}) => {
	await open(page, [noPqp, met], 1023);
	const [a, b] = [await parts(page, 2097), await parts(page, 2100)];
	expect(b.section.left).toBe(a.section.left);
	expect(b.section.top).toBeGreaterThanOrEqual(a.section.bottom);
	inOrder(a);
	inOrder(b);
	// The space from one tier to the next is the same after a line as after a badge with no line.
	const after = ({ tiers: { Silver, Gold } }: Parts) =>
		Gold.status.top - (Silver.line ?? Silver.status).bottom;
	expect(Math.abs(after(a) - after(b))).toBeLessThanOrEqual(0.5);
});

test('places each tier by its tier when the tiers come in another order', async ({ page }) => {
	await open(page, [behind, silverMet], 1280, [2101]);
	const [a, b] = [await parts(page, 2098), await parts(page, 2101)];
	// What the test rests on: 2101 has Gold before Silver in the page.
	expect(b.order, '2101 does not come with Gold first, so the test shows nothing').toEqual([
		'Gold:',
		'Silver:'
	]);
	sideBySide(a, b);
});
