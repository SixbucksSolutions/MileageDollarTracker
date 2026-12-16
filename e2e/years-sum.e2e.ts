// Checks how /years draws a year's numbers and its tiers, in WebKit at a phone's width and at a
// computer's (card #143).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - The years come from fictional reports on dates far in the future, served in place of the years
//   API's answer, so nothing here depends on today's date or on the seed. Between them they have a
//   combined path and none, a pace and none, booked flights, a negative activity total, a PQP with a
//   decimal, and no thresholds. Each is checked at 402 and at 1280 CSS pixels.
// - What a screen reader is given MUST be the whole section in order, each part once: the rows of a
//   number list inside the definition of their heading, each label before its number, and the tier's
//   name, badge and date in one heading, with its line outside it. At 402 pixels nothing for planning
//   MAY be among them.
// - In a number list the right edges of the numbers MUST be level, though the numbers differ in
//   length, and the labels MUST be indented under the list's heading, which has its line to itself.
//   The words after a number MUST stand after it on its line and MUST NOT move any number, which the
//   test shows by taking them away. WebKit snaps the rectangle of a range to whole pixels, so an
//   edge may be a pixel out, and the numbers' left edges MUST differ by more than that, so that a
//   list whose numbers have one length fails instead of passing.
// - A tier of a paced year MUST be drawn exactly as /pace draws it: the same parts at the same places
//   in the same styles.
// - Below 1024 pixels the year MUST end at its last tier's heading or line, with one rule above each
//   tier and no other, so that what is hidden leaves nothing behind.
// - Each test waits for the footer's `Latest backup:` line and for the page to be settled, as
//   `e2e/phone.e2e.ts` does, and a warm-up first builds the pages' modules, as it does too.
import { expect, test, type Page } from '@playwright/test';
import { validateQualificationYears } from '../src/lib/qualification-years.ts';
import { pageIsSettled, SETTLED_NAMES } from '../src/lib/scheme.ts';
import { yearReportJson } from '../src/lib/server/years.ts';
import { yearReport } from '../src/lib/year-standing.ts';

const FOOTER_LINE = /^Latest backup:/;

const TODAY = '2098-06-01';

// Fictional thresholds: Silver is 6,000 PQP and Gold 12,000, and in 2096 and 2099 each has a combined
// path too.
const check = validateQualificationYears({
	years: [2096, 2097, 2098, 2099].map((activityYear) => {
		const combined = activityYear === 2096 || activityYear === 2099;
		return {
			activityYear,
			statusYear: activityYear + 1,
			source: 'https://example.com/fictional-thresholds',
			checked: '2095-01-01',
			tiers: {
				silver: {
					pqp: 6000,
					...(combined ? { combined: { pqp: 5000, pqf: 15 } } : {}),
					unitedFlights: 4
				},
				gold: {
					pqp: 12000,
					...(combined ? { combined: { pqp: 10000, pqf: 30 } } : {}),
					unitedFlights: 4
				}
			}
		};
	})
});
if (!check.ok) throw new Error(check.errors.join('\n'));

/** A fictional year with made-up flights, each a date and its PQP, and tenths of PQP from activity. */
function report(year: number, activityTenths: number, ...flights: [string, number][]) {
	const entry = check.ok ? check.years.find((each) => each.activityYear === year) : undefined;
	return yearReport(
		year,
		flights.map(([day, pqp]) => ({ departureDate: `${year}-${day}`, pqp, pqf: true })),
		activityTenths === 0 ? [] : [{ date: `${year}-03-01`, pqpTenths: activityTenths, pqf: 0 }],
		entry ?? null,
		TODAY
	);
}

const REPORTS = [
	// No thresholds.
	report(2095, 0, ['01-10', 1234]),
	// Finished, with a combined path and an activity total below zero.
	report(2096, -12345, ['01-10', 3000], ['02-20', 2500], ['04-05', 1000], ['09-14', 800]),
	// Finished, with no combined path.
	report(2097, 5, ['01-10', 3000], ['02-20', 2500], ['04-05', 1000], ['09-14', 800]),
	// Paced, with no combined path, and a flight booked after today.
	report(2098, 5000, ['01-12', 1700], ['02-20', 1500], ['04-05', 1500], ['09-14', 2300]),
	// Paced, with a combined path, and every flight booked after today.
	report(2099, -5000, ['01-12', 3700], ['02-20', 3500], ['04-05', 2500], ['09-14', 2300])
];

/** What a screen reader is given of a year, under its heading: on a phone, and on a computer. */
const HEARD: Readonly<Record<number, { phone: string[]; computer: string[] }>> = {
	2095: {
		phone: [
			'term: PQP',
			'definition:',
			'  term: Flights:',
			'  definition: 1,234',
			'  term: Activity:',
			'  definition: 0',
			'  term: Total:',
			'  definition: 1,234',
			'paragraph: This year has no thresholds in the thresholds file, so it has no standing.'
		],
		computer: [
			'term: PQP',
			'definition:',
			'  term: Flights:',
			'  definition: 1,234',
			'  term: Activity:',
			'  definition: 0',
			'  term: Total:',
			'  definition: 1,234',
			'term: United-operated flights:',
			'definition: 1',
			'paragraph: This year has no thresholds in the thresholds file, so it has no standing.'
		]
	},
	2096: {
		phone: [
			'term: PQP',
			'definition:',
			'  term: Flights:',
			'  definition: 7,300',
			'  term: Activity:',
			'  definition: −1,234.5',
			'  term: Total:',
			'  definition: 6,065.5',
			'term: PQF:',
			'definition: 4',
			'heading 3: Silver: met by PQP alone',
			'heading 3: Gold: not met'
		],
		computer: [
			'term: PQP',
			'definition:',
			'  term: Flights:',
			'  definition: 7,300',
			'  term: Activity:',
			'  definition: −1,234.5',
			'  term: Total:',
			'  definition: 6,065.5',
			'term: PQF:',
			'definition: 4',
			'term: United-operated flights:',
			'definition: 4',
			'heading 3: Silver: met by PQP alone',
			'term: PQP alone',
			'definition:',
			'  term: Needed:',
			'  definition: 6,000',
			'  term: Earned:',
			'  definition: 6,065.5 (101%, 65.5 PQP over)',
			'paragraph: PQP with PQF: 6,065.5 earned / 5,000 PQP needed (delta: +1,065.5, +21.3%); ' +
				'4 earned / 15 PQF needed (delta: −11, −73.3%)',
			'heading 3: Gold: not met',
			'term: PQP alone',
			'definition:',
			'  term: Needed:',
			'  definition: 12,000',
			'  term: Earned:',
			'  definition: 6,065.5 (50%, 5,934.5 PQP low)',
			'paragraph: PQP with PQF: 6,065.5 earned / 10,000 PQP needed (delta: −3,934.5, ' +
				'−39.3%); 4 earned / 30 PQF needed (delta: −26, −86.7%)',
			'img: United-operated flights: 4 of 4, met'
		]
	},
	2097: {
		phone: [
			'term: PQP',
			'definition:',
			'  term: Flights:',
			'  definition: 7,300',
			'  term: Activity:',
			'  definition: 0.5',
			'  term: Total:',
			'  definition: 7,300.5',
			'heading 3: Silver: met',
			'heading 3: Gold: not met'
		],
		computer: [
			'term: PQP',
			'definition:',
			'  term: Flights:',
			'  definition: 7,300',
			'  term: Activity:',
			'  definition: 0.5',
			'  term: Total:',
			'  definition: 7,300.5',
			'term: United-operated flights:',
			'definition: 4',
			'heading 3: Silver: met',
			'term: PQP',
			'definition:',
			'  term: Needed:',
			'  definition: 6,000',
			'  term: Earned:',
			'  definition: 7,300.5 (121%, 1,300.5 PQP over)',
			'heading 3: Gold: not met',
			'term: PQP',
			'definition:',
			'  term: Needed:',
			'  definition: 12,000',
			'  term: Earned:',
			'  definition: 7,300.5 (60%, 4,699.5 PQP low)',
			'img: United-operated flights: 4 of 4, met'
		]
	},
	2098: {
		phone: [
			'term: PQP',
			'definition:',
			'  term: Flights:',
			'  definition: 7,000',
			'  term: Activity:',
			'  definition: 500',
			'  term: Total:',
			'  definition: 7,500',
			'heading 3: Silver: Met as of 2098-09-14',
			'paragraph: Safety margin: 25%',
			'heading 3: Gold: Impossible'
		],
		computer: [
			'term: PQP',
			'definition:',
			'  term: Flights:',
			'  definition: 7,000 of which 2,300 is booked',
			'  term: Activity:',
			'  definition: 500',
			'  term: Total:',
			'  definition: 7,500',
			'term: United-operated flights:',
			'definition: 4 of which 1 is booked',
			'heading 3: Silver: Met as of 2098-09-14',
			'paragraph: Safety margin: 25%',
			'term: PQP',
			'definition:',
			'  term: Needed:',
			'  definition: 6,000',
			'  term: Earned:',
			'  definition: 7,500 (125%, 1,500 PQP over)',
			'heading 3: Gold: Impossible',
			'term: PQP',
			'definition:',
			'  term: Needed:',
			'  definition: 12,000',
			'  term: Earned:',
			'  definition: 7,500 (62%, 4,500 PQP low)',
			'img: United-operated flights: 4 of 4, met',
			'heading 3: Without booked flights: 5,200 PQP',
			'list:',
			'  listitem: Silver: not met (PQP short by 800; United-operated flights short by 1)',
			'  listitem: Gold: not met (PQP short by 6,800; United-operated flights short by 1)'
		]
	},
	2099: {
		phone: [
			'term: PQP',
			'definition:',
			'  term: Flights:',
			'  definition: 12,000',
			'  term: Activity:',
			'  definition: −500',
			'  term: Total:',
			'  definition: 11,500',
			'term: PQF:',
			'definition: 4',
			'heading 3: Silver: Met as of 2099-09-14',
			'paragraph: Safety margin: 91%',
			'heading 3: Gold: On pace',
			'paragraph: Projected safety margin: 36%'
		],
		computer: [
			'term: PQP',
			'definition:',
			'  term: Flights:',
			'  definition: 12,000 of which 12,000 is booked',
			'  term: Activity:',
			'  definition: −500',
			'  term: Total:',
			'  definition: 11,500',
			'term: PQF:',
			'definition: 4 of which 4 are booked',
			'term: United-operated flights:',
			'definition: 4 of which 4 are booked',
			'heading 3: Silver: Met as of 2099-09-14',
			'paragraph: Safety margin: 91%',
			'term: PQP alone',
			'definition:',
			'  term: Needed:',
			'  definition: 6,000',
			'  term: Earned:',
			'  definition: 11,500 (191%, 5,500 PQP over)',
			'paragraph: PQP with PQF: 11,500 earned / 5,000 PQP needed (delta: +6,500, +130.0%); ' +
				'4 earned / 15 PQF needed (delta: \u221211, \u221273.3%)',
			'heading 3: Gold: On pace',
			'paragraph: Projected safety margin: 36%',
			'term: PQP alone',
			'definition:',
			'  term: Needed:',
			'  definition: 12,000',
			'  term: Earned:',
			'  definition: 11,500 (95%, 500 PQP low)',
			'paragraph: PQP with PQF: 11,500 earned / 10,000 PQP needed (delta: +1,500, +15.0%); ' +
				'4 earned / 30 PQF needed (delta: \u221226, \u221286.7%)',
			'img: United-operated flights: 4 of 4, met',
			'heading 3: Without booked flights: \u2212500 PQP',
			'list:',
			'  listitem: Silver: not met (PQP alone short by 6,500; PQP with PQF: PQP short by 5,500, ' +
				'PQF short by 15; United-operated flights short by 4)',
			'  listitem: Gold: not met (PQP alone short by 12,500; PQP with PQF: PQP short by 10,500, ' +
				'PQF short by 30; United-operated flights short by 4)'
		]
	}
};

/** Opens a page on the fictional years and waits until it is settled, with its footer drawn. */
async function open(page: Page, address: string): Promise<void> {
	const body = [...REPORTS].reverse().map(yearReportJson);
	await page.route('**/api/*/years', (route) => route.fulfill({ json: body }));
	await page.goto(address);
	await expect(page.locator('section').first()).toBeVisible();
	await expect(page.getByText(FOOTER_LINE)).toBeVisible();
	await page.waitForFunction(pageIsSettled, SETTLED_NAMES);
}

/**
 * The year's accessibility snapshot under its heading, a line for each part with its role and its
 * text, indented as the parts are nested. A heading's parts are its text, so they are left out.
 */
async function heard(page: Page): Promise<string[]> {
	const snapshot = await page.locator('section').ariaSnapshot();
	const unquote = (text: string) =>
		/^'.*'$/.test(text)
			? text.slice(1, -1).replace(/''/g, "'")
			: text.startsWith('"')
				? (JSON.parse(text) as string)
				: text;
	return snapshot
		.split('\n')
		.filter((line) => !/^\s*- (?:strong|text):/.test(line))
		.slice(2)
		.map((line) => {
			const [, indent, rest] = /^ {2}(\s*)- (.*)$/.exec(line) ?? ['', '', line];
			const named = /^'?(heading|img) "([^"]*)"(?: \[level=(\d)\])?'?(?::.*)?$/.exec(rest);
			if (named !== null) {
				return `${indent}${named[1]}${named[3] === undefined ? '' : ` ${named[3]}`}: ${named[2]}`;
			}
			const [, role, text] = /^(\w+):(?: (.*))?$/.exec(rest) ?? ['', rest, ''];
			return `${indent}${role}:${text === undefined ? '' : ` ${unquote(text)}`}`;
		});
}

/** A rectangle's edges on the page, in CSS pixels. */
interface Edges {
	left: number;
	right: number;
	top: number;
	bottom: number;
}

/** One number list as it is drawn. */
interface DrawnList {
	heading: Edges;
	rows: { label: Edges; number: Edges; note: Edges | null; figures: string }[];
}

/** Every number list that the page shows, by the edges of its texts and not of their boxes. */
async function numberLists(page: Page): Promise<DrawnList[]> {
	return page.evaluate(() => {
		const edges = (element: Element) => {
			const range = document.createRange();
			range.selectNodeContents(element);
			const { left, right, top, bottom } = range.getBoundingClientRect();
			return { left, right, top, bottom };
		};
		const shown = (element: Element) => element.getClientRects().length > 0;
		return [...document.querySelectorAll('dl.numbers')].filter(shown).map((list) => ({
			heading: edges(list.parentElement!.previousElementSibling!),
			rows: [...list.querySelectorAll('dt')].map((label) => {
				const value = label.nextElementSibling!;
				const number = value.querySelector('.number')!;
				const note = number.nextElementSibling;
				return {
					label: edges(label),
					number: edges(number),
					note: note === null || !shown(note) ? null : edges(note),
					figures: getComputedStyle(number).fontVariantNumeric
				};
			})
		}));
	});
}

/** Requires a number list's numbers to be level at their right edges, each beside its label. */
function expectLevel({ heading, rows }: DrawnList): void {
	const rights = rows.map((row) => row.number.right);
	expect(Math.max(...rights) - Math.min(...rights), 'The right edges').toBeLessThanOrEqual(1);
	const lefts = rows.map((row) => row.number.left);
	expect(
		Math.max(...lefts) - Math.min(...lefts),
		'The numbers have one length, so this list shows nothing'
	).toBeGreaterThan(1);
	let above = heading.bottom;
	for (const { label, number, note, figures } of rows) {
		expect(label.left, 'A label is not indented under the heading').toBeGreaterThan(
			heading.left + 16
		);
		expect(Math.abs(label.left - rows[0].label.left)).toBeLessThanOrEqual(1);
		expect(label.top, 'A row is not under the one above it').toBeGreaterThanOrEqual(above - 1);
		expect(number.left, 'A number is not after its label').toBeGreaterThan(label.right);
		expect(Math.abs(number.top - label.top)).toBeLessThanOrEqual(1);
		if (note !== null) {
			expect(note.left, 'The words are not after the number').toBeGreaterThan(number.right);
			expect(Math.abs(note.top - number.top)).toBeLessThanOrEqual(1);
		}
		expect(figures, 'A number is in tabular figures').toBe('normal');
		above = label.bottom;
	}
}

/** How a year's tiers are drawn: each part's place from its tier's own corner, and its style. */
async function drawnTiers(page: Page, year: number) {
	return page.locator(`section[aria-labelledby="year-${year}"] .status`).evaluateAll((tiers) =>
		tiers.map((tier) => {
			const corner = tier.getBoundingClientRect();
			const line = tier.nextElementSibling;
			const parts = [...tier.children, ...(line?.matches('p.line') ? [line] : [])];
			return parts.map((part) => {
				const box = part.getBoundingClientRect();
				const style = getComputedStyle(part);
				const round = (value: number) => Math.round(value * 10) / 10;
				return {
					text: part.textContent,
					left: round(box.left - corner.left),
					top: round(box.top - corner.top),
					// The line is as wide as its column, which is each page's own.
					width: part === line ? null : round(box.width),
					height: round(box.height),
					font: `${style.fontWeight} ${style.fontSize}/${style.lineHeight} ${style.fontFamily}`,
					letterSpacing: style.letterSpacing,
					transform: style.textTransform,
					colour: `${style.color} on ${style.backgroundColor}`
				};
			});
		})
	);
}

// The warm-up, so that no test pays for the dev server's first build of a page.
test.beforeAll(async ({ browser }) => {
	test.setTimeout(150_000);
	const page = await browser.newPage();
	for (const path of ['/pace', '/years']) {
		await page.goto(path);
		await expect(page.getByText(FOOTER_LINE)).toBeAttached({ timeout: 60_000 });
	}
	await page.close();
});

for (const width of [402, 1280]) {
	const computer = width >= 1024;

	for (const { year } of REPORTS) {
		test(`draws ${year} as numbers that line up and a whole reading order at ${width} pixels`, async ({
			page
		}) => {
			await page.setViewportSize({ width, height: 874 });
			await open(page, `/years?year=${year}`);
			expect(await heard(page)).toEqual(HEARD[year][computer ? 'computer' : 'phone']);

			const lists = await numberLists(page);
			const tiers = year === 2095 ? 0 : 2;
			expect(lists).toHaveLength(computer ? 1 + tiers : 1);
			for (const list of lists) expectLevel(list);

			// The words after the numbers show on a computer only, and take no part in where they stand.
			const notes = lists.map((list) => list.rows.map((row) => row.note !== null));
			const sum = [computer && year >= 2098, false, false];
			expect(notes).toEqual([sum, ...(computer ? lists.slice(1).map(() => [false, true]) : [])]);
			await page.addStyleTag({ content: '.number + span { display: none !important; }' });
			const numbers = (all: DrawnList[]) => all.map((list) => list.rows.map((row) => row.number));
			expect(numbers(await numberLists(page))).toEqual(numbers(lists));

			expect(
				await page.evaluate(() => document.documentElement.scrollWidth),
				`/years scrolls sideways at ${width}`
			).toBeLessThanOrEqual(width);
		});
	}

	test(`draws each tier of a paced year as /pace does at ${width} pixels`, async ({ page }) => {
		await page.setViewportSize({ width, height: 874 });
		await open(page, '/pace');
		const pace = [await drawnTiers(page, 2098), await drawnTiers(page, 2099)];
		expect(pace.map((tiers) => tiers.map((parts) => parts.length))).toEqual([
			[4, 2],
			[4, 3]
		]);
		for (const [index, year] of [2098, 2099].entries()) {
			await open(page, `/years?year=${year}`);
			expect(await drawnTiers(page, year)).toEqual(pace[index]);
		}
	});
}

test('leaves nothing behind on a phone of what only a computer shows', async ({ page }) => {
	for (const { year } of REPORTS) {
		await open(page, `/years?year=${year}`);
		const left = await page.locator('section').evaluate((section) => {
			const all = [...section.querySelectorAll('*')].filter(
				(element) => element.getClientRects().length > 0
			);
			const last = all.filter((element) => element.childElementCount === 0);
			const bottom = (element: Element) => element.getBoundingClientRect().bottom;
			const parts = [...section.querySelectorAll('.part')].filter((each) => all.includes(each));
			return {
				rules: all.filter((each) => parseFloat(getComputedStyle(each).borderTopWidth) > 0).length,
				underYear: Math.round(bottom(section) - Math.max(...last.map(bottom))),
				// The space from the end of each tier's last part to the end of the tier.
				underTiers: parts.map((part) =>
					Math.round(
						bottom(part) - Math.max(...last.filter((each) => part.contains(each)).map(bottom))
					)
				)
			};
		});
		const tiers = year === 2095 ? 0 : 2;
		expect(left, String(year)).toEqual({
			rules: tiers,
			underYear: 0,
			underTiers: Array(tiers).fill(0)
		});
	}
});
