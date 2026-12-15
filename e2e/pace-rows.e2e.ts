// Fails when the years on /pace come out of their rows on a computer (card #124).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - Where years sit side by side, 1024 CSS pixels and wider, each part of a year MUST start at the
//   same height as the same part of the year beside it: the heading, the date line, each tier's
//   burndown rate and line by its tier (card #137), and the United-operated flights rows (Terry,
//   2026-12-14: "Silver should start at same y for all years"). A tier's line is found by the
//   tier's name in bold, and its rate by the tier it names, never by its place in the year.
// - A year whose tier has no rate MUST leave that rate's row empty, so that the tier's line still
//   starts where the line of the year beside it does, under that year's rate.
// - The years come from fictional reports, served in place of the years API's answer, so that the
//   test chooses years whose lines wrap differently. Every flight and threshold here is made up,
//   on dates far in the future. Each test requires the difference it rests on, such as a Silver
//   line that is taller in one year than in the other, so that a test whose data stopped wrapping
//   fails instead of passing.
// - The test MUST also serve a year whose tiers come in another order than `TIERS`, beside one in
//   that order, because a part placed by its position in the year lands in the right row whenever
//   the tiers come in `TIERS` order.
// - With more than two years, they MUST wrap two to a row, and below 1024 pixels the years MUST
//   stay one above the next.
// - Each test waits for the footer's `Latest backup:` line, as `e2e/phone.e2e.ts` does, so it
//   needs the local database migrated and seeded, and it runs with the phone guard.
import { expect, test, type Page } from '@playwright/test';
import { validateQualificationYears } from '../src/lib/qualification-years.ts';
import { yearReportJson } from '../src/lib/server/years.ts';
import { yearReport, type YearReport } from '../src/lib/year-standing.ts';

const FOOTER_LINE = /^Latest backup:/;

// Fictional thresholds: Silver is 6,000 PQP and Gold 12,000, each with four United-operated
// flights, except that Gold in 2100 needs five, so that 2100 has a row of flights for each tier.
function entry(activityYear: number, goldFlights = 4) {
	return {
		activityYear,
		statusYear: activityYear + 1,
		source: 'https://example.com/fictional-thresholds',
		checked: '2096-01-01',
		tiers: {
			silver: { pqp: 6000, unitedFlights: 4 },
			gold: { pqp: 12000, unitedFlights: goldFlights }
		}
	};
}

const check = validateQualificationYears({
	years: [entry(2097), entry(2098), entry(2099), entry(2100, 5), entry(2101, 5)]
});
if (!check.ok) throw new Error(check.errors.join('\n'));
const thresholds = (year: number) => check.years.find((each) => each.activityYear === year) ?? null;

const flight = (departureDate: string, pqp: number) => ({ departureDate, pqp, pqf: false });

// 2097 has no PQP yet, so it says `No PQP yet this year.` once, in place of a line for each tier.
const noPqp = yearReport(2097, [], [], thresholds(2097), '2097-02-01');

// 2098 is behind on both tiers, so each has a rate with its badge, and each line runs long.
const behind = yearReport(
	2098,
	[flight('2098-02-01', 1000), flight('2098-08-14', 3000)],
	[],
	thresholds(2098),
	'2098-03-03'
);

// 2099 is on pace for Silver and behind for Gold.
const mixed = yearReport(2099, [flight('2099-01-20', 2000)], [], thresholds(2099), '2099-03-03');

// 2100 has met Silver, and has the PQP for Gold but one flight short: short lines, and a row of
// flights for each tier.
const met = yearReport(
	2100,
	[
		flight('2100-01-05', 3000),
		flight('2100-02-05', 3000),
		flight('2100-03-05', 3000),
		flight('2100-04-05', 3000)
	],
	[],
	thresholds(2100),
	'2100-06-15'
);

// 2101 has met Silver and is short of Gold's PQP, with a row of flights for each tier. It is served
// with its tiers in the reverse of `TIERS`, Gold first.
const reversed = yearReport(
	2101,
	[
		flight('2101-01-05', 1750),
		flight('2101-02-05', 1750),
		flight('2101-03-05', 1750),
		flight('2101-04-05', 1750)
	],
	[],
	thresholds(2101),
	'2101-06-15'
);

/** The same year with its tiers in order. */
const silverMet = reversed;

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

/** Where each part of one year sits. A part the year does not show is null. */
interface Parts {
	section: Box;
	heading: Box;
	date: Box;
	/** The burndown rate of each tier, found by the tier it names, such as `Silver`. */
	rates: Record<string, Box | null>;
	/** The line that names each tier, found by the tier's name, such as `Silver`. */
	tiers: Record<string, Box | null>;
	/** The line that names no tier: `No PQP yet this year.` */
	noTier: Box | null;
	/** The label of each row of United-operated flights, in the order of the page. */
	flights: Box[];
	/** The same labels by the tier they name, such as `Silver`, or `all` for a row every tier shares. */
	flightsBy: Record<string, Box>;
}

async function parts(page: Page, year: number): Promise<Parts> {
	return page.evaluate((year) => {
		const box = (element: Element) => {
			const rect = element.getBoundingClientRect();
			const round = (value: number) => Math.round((value + window.scrollY) * 10) / 10;
			return { top: round(rect.top), bottom: round(rect.bottom), left: Math.round(rect.left) };
		};
		const section = document.querySelector(`section[aria-labelledby="year-${year}"]`);
		if (section === null) throw new Error(`The ${year} section is missing.`);
		const heading = section.querySelector('h2');
		const date = section.querySelector('h2 + p');
		if (heading === null || date === null) throw new Error(`The ${year} section lacks a part.`);
		const drawn = [...section.querySelectorAll('.burndown')];
		const lines = [...section.querySelectorAll('p')].filter(
			(line) => line !== date && !drawn.includes(line)
		);
		const tiers: Record<string, ReturnType<typeof box> | null> = {};
		const rates: Record<string, ReturnType<typeof box> | null> = {};
		for (const name of ['Silver', 'Gold']) {
			const line = lines.find((each) => each.querySelector('strong')?.textContent === `${name}:`);
			tiers[name] = line === undefined ? null : box(line);
			const rate = drawn.find((each) => each.textContent?.startsWith(`${name} burndown rate `));
			rates[name] = rate === undefined ? null : box(rate);
		}
		const noTier = lines.find((each) => each.querySelector('strong') === null);
		const labels = [...section.querySelectorAll('.label')];
		const flightsBy: Record<string, ReturnType<typeof box>> = {};
		for (const label of labels) {
			const tier = /, (\w+):$/.exec(label.textContent ?? '')?.[1] ?? 'all';
			flightsBy[tier] = box(label);
		}
		return {
			section: box(section),
			heading: box(heading),
			date: box(date),
			rates,
			tiers,
			noTier: noTier === undefined ? null : box(noTier),
			flights: labels.map(box),
			flightsBy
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

/** Requires two years side by side, the first on the left, each with its parts in order. */
function sideBySide(a: Parts, b: Parts): void {
	expect(b.section.left, 'The years do not sit side by side').toBeGreaterThan(a.section.left);
	inOrder(a);
	inOrder(b);
}

/**
 * Requires a year's parts one below the other, in reading order, with none over another, so that
 * parts piled on one line cannot pass for parts in their rows.
 */
function inOrder(year: Parts): void {
	const boxes = [
		year.heading,
		year.date,
		year.noTier,
		year.rates.Silver,
		year.tiers.Silver,
		year.rates.Gold,
		year.tiers.Gold,
		year.flightsBy.all ?? null,
		year.flightsBy.Silver ?? null,
		year.flightsBy.Gold ?? null
	].filter((box) => box !== null);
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
	test(`keeps each tier's line and the flights in their rows at ${width} pixels`, async ({
		page
	}) => {
		await open(page, [behind, met], width);
		const [a, b] = [await parts(page, 2098), await parts(page, 2100)];
		sideBySide(a, b);
		const height = (box: Box | null) => (box === null ? 0 : box.bottom - box.top);
		// What the test rests on: 2098's Silver line wraps onto more lines than 2100's.
		expect(
			height(a.tiers.Silver),
			"2098's Silver line is no taller than 2100's, so the test shows nothing"
		).toBeGreaterThan(height(b.tiers.Silver) * 1.5);
		sameTop('The heading', a.heading, b.heading);
		sameTop('The date line', a.date, b.date);
		// 2100 has no rate, so its rows for them are empty beside 2098's.
		expect([a.rates.Silver, a.rates.Gold], '2098 lacks a rate').not.toContain(null);
		expect([b.rates.Silver, b.rates.Gold], '2100 has a rate').toEqual([null, null]);
		sameTop("Silver's line", a.tiers.Silver, b.tiers.Silver);
		sameTop("Gold's line", a.tiers.Gold, b.tiers.Gold);
		// 2098 has one row of flights for both tiers, and 2100 a row for each.
		expect([a.flights.length, b.flights.length]).toEqual([1, 2]);
		sameTop('The flights label', a.flights[0], b.flights[0]);
	});
}

test('leaves the rows of a year with no PQP empty and keeps the flights in line', async ({
	page
}) => {
	await open(page, [noPqp, met], 1280);
	const [a, b] = [await parts(page, 2097), await parts(page, 2100)];
	sideBySide(a, b);
	expect(a.tiers.Silver, '2097 names a tier').toBeNull();
	expect(a.tiers.Gold, '2097 names a tier').toBeNull();
	// The line that stands for every tier starts in the first tier's row.
	sameTop("The no-PQP line and Silver's line", a.noTier, b.tiers.Silver);
	sameTop('The flights label', a.flights[0], b.flights[0]);
	// Gold's row is empty in 2097, so its flights start below where 2100's Gold line ends.
	expect(a.flights[0].top).toBeGreaterThan(b.tiers.Gold?.bottom ?? Infinity);
});

test('starts each tier’s rate and line at one height, beside a year with no Silver rate', async ({
	page
}) => {
	await open(page, [behind, mixed, silverMet], 1280);
	const [a, b] = [await parts(page, 2098), await parts(page, 2099)];
	sideBySide(a, b);
	for (const tier of ['Silver', 'Gold']) {
		sameTop(`${tier}'s rate`, a.rates[tier], b.rates[tier]);
		sameTop(`${tier}'s line`, a.tiers[tier], b.tiers[tier]);
	}

	await open(page, [behind, silverMet], 1280);
	const [c, d] = [await parts(page, 2098), await parts(page, 2101)];
	sideBySide(c, d);
	expect(d.rates.Silver, '2101 has a Silver rate, so the test shows nothing').toBeNull();
	sameTop("Silver's line", c.tiers.Silver, d.tiers.Silver);
	sameTop("Gold's rate", c.rates.Gold, d.rates.Gold);
	sameTop("Gold's line", c.tiers.Gold, d.tiers.Gold);
	sameTop('The flights label', c.flights[0], d.flights[0]);
	// What the test rests on: 2101's Silver row is empty, so its line starts under 2098's rate.
	expect(d.tiers.Silver?.top ?? 0).toBeGreaterThanOrEqual(c.rates.Silver?.bottom ?? Infinity);
});

test('starts the no-PQP line where Silver’s line starts beside a year with rates', async ({
	page
}) => {
	await open(page, [noPqp, behind], 1280);
	const [a, b] = [await parts(page, 2097), await parts(page, 2098)];
	sideBySide(a, b);
	expect([a.rates.Silver, a.rates.Gold], '2097 has a rate').toEqual([null, null]);
	sameTop("The no-PQP line and Silver's line", a.noTier, b.tiers.Silver);
	sameTop('The flights label', a.flights[0], b.flights[0]);
});

test('wraps three years two to a row, and keeps each pair in its rows', async ({ page }) => {
	await open(page, [behind, mixed, met], 1280);
	const [a, b, c] = [await parts(page, 2098), await parts(page, 2099), await parts(page, 2100)];
	sideBySide(a, b);
	sameTop("Silver's line", a.tiers.Silver, b.tiers.Silver);
	sameTop("Gold's line", a.tiers.Gold, b.tiers.Gold);
	sameTop('The flights label', a.flights[0], b.flights[0]);
	expect(c.section.left, 'The third year is not under the first').toBe(a.section.left);
	expect(c.heading.top, 'The third year starts before the first pair ends').toBeGreaterThanOrEqual(
		Math.max(a.section.bottom, b.section.bottom)
	);
});

test('keeps one year above the next below 1024 pixels', async ({ page }) => {
	await open(page, [behind, met], 1000);
	const [a, b] = [await parts(page, 2098), await parts(page, 2100)];
	expect(b.section.left).toBe(a.section.left);
	expect(b.section.top).toBeGreaterThanOrEqual(a.section.bottom);
});

test('places each tier by its tier when the tiers come in another order', async ({ page }) => {
	await open(page, [met, reversed], 1280, [2101]);
	const [a, b] = [await parts(page, 2100), await parts(page, 2101)];
	// What the test rests on: 2101 draws Gold's line and Gold's flights before Silver's.
	const order = await page.evaluate(() =>
		[...document.querySelectorAll('section[aria-labelledby="year-2101"] strong')].map(
			(name) => name.textContent
		)
	);
	expect(order, '2101 does not come with Gold first, so the test shows nothing').toEqual([
		'Gold:',
		'Silver:'
	]);
	sameTop("Silver's line", a.tiers.Silver, b.tiers.Silver);
	sameTop("Gold's line", a.tiers.Gold, b.tiers.Gold);
	sameTop("Silver's flights", a.flightsBy.Silver, b.flightsBy.Silver);
	sameTop("Gold's flights", a.flightsBy.Gold, b.flightsBy.Gold);
	sideBySide(a, b);
});
