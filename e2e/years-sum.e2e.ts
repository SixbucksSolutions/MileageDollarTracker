// Checks how /years draws a year's numbers and its tiers, in WebKit at a phone's width and at a
// computer's (card #143), that the year is said once, in the dropdown (card #145), and that the
// United-operated flights are said once, with the year's totals (card #147).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - The years come from fictional reports on dates far in the future, served in place of the years
//   API's answer, so nothing here depends on today's date or on the seed. Between them they have a
//   combined path and none, a pace and none, booked flights, a negative activity total, a PQP with a
//   decimal, and no thresholds. Each is checked at 402 and at 1280 CSS pixels.
// - What a screen reader is given MUST be the whole section in order, each part once: the rows of a
//   number list inside the definition of their heading, each label before its number, and the tier's
//   name, badge and date in one heading, with its line outside it, and then its bar's labels and key
//   (card #155). At 402 pixels nothing for planning
//   MAY be among them.
// - In a number list the right edges of the numbers MUST be level, though the numbers differ in
//   length, and the labels MUST be indented under the list's heading, which has its line to itself.
//   The words after a number MUST stand after it on its line and MUST NOT move any number, which the
//   test shows by taking them away. WebKit snaps the rectangle of a range to whole pixels, so an
//   edge may be a pixel out, and the left edges of numbers that differ in length MUST differ by more
//   than that. Numbers of one length are level at both edges in tabular figures, so each year's sum
//   MUST have numbers of several lengths, or the test fails instead of showing nothing. A list of
//   words, which is a combined path's, has no numbers to line up: its rows MUST start level, at the
//   same indent.
// - The numbers of such a list, and no other text on the page, MUST be in tabular figures, and each
//   digit MUST be at the same place as the digit above it, also under a minus sign U+2212 (card #146).
//   Each character's place is an inline span's left edge, because a range's is snapped, and the span
//   holds the rest of the number too, so that it is shaped as it is drawn. The same numbers MUST be
//   out of line in Inter's proportional figures, or the test shows nothing.
// - At 402 pixels with 175% text a number such as `3,999.9` MUST stay on one line, and the page MUST
//   NOT scroll sideways, also with longer numbers, which MAY break. Their right edges stay level.
// - A tier of a paced year MUST be drawn exactly as /pace draws it: the same parts at the same places
//   in the same styles. One of those years meets Silver by both paths, so that both pages are held to
//   the margin over the combined path's lower PQP (card #144).
// - Below 1024 pixels the year MUST end at its last tier's heading or line, with one rule above each
//   tier and no other, so that what is hidden leaves nothing behind.
// - From 1024 pixels the United-operated flights MUST be drawn once among the totals: under the PQP,
//   and the PQF where the year has one, and above the rule over Silver, as close to the row above
//   them as the rows of the sum are to each other. They are checks, a row for each tier where the
//   minimums differ and none for a minimum of zero, and a count in a year with no checks, which has
//   no thresholds or no minimum over zero. Under them, and above that rule, stands the projected PQP of
//   a year that has any, which `e2e/years-projection.e2e.ts` checks (card #154). Nothing MAY
//   stand between Gold and the next rule, and only the standing without the booked flights MAY name
//   the flights again. The order is read from where the texts, the checks and the rules are drawn, not
//   from the markup.
// - The year's label, such as `2099 Status (2098 Activity)`, MUST be painted once, in the dropdown,
//   also with one year only, with no thresholds and after a choice. What is painted is judged by the
//   pixels and not by a class: the page MUST change when the text's colour does. Each test then
//   shows the hidden heading, which the same measure MUST find.
// - The year's `h2` MUST be in the accessibility tree, at level 2, with the label as its text, and
//   MUST name the section. It MUST take no room: nothing MAY move when it is taken away.
// - `PQP Earned/Booked` and every tier's heading MUST start at the left edge of the dropdown's box,
//   and `PQP Earned/Booked` as far under the dropdown as a part's text is under its rule.
// - Each test waits for the footer's `Latest backup:` line and for the page to be settled, as
//   `e2e/phone.e2e.ts` does, and a warm-up first builds the pages' modules, as it does too.
import { expect, test, type Page } from '@playwright/test';
import { validateQualificationYears } from '../src/lib/qualification-years.ts';
import { pageIsSettled, SETTLED_NAMES } from '../src/lib/scheme.ts';
import { yearReportJson } from '../src/lib/server/years.ts';
import { yearReport, type YearReport } from '../src/lib/year-standing.ts';

const FOOTER_LINE = /^Latest backup:/;

const TODAY = '2098-06-01';

// Fictional thresholds: Silver is 6,000 PQP and Gold 12,000, and in 2096, 2099, 2100 and 2101 each
// has a combined path too. Each needs four United-operated flights, but for the years of `MINIMUMS`,
// which gives Silver's and then Gold's.
const MINIMUMS: Readonly<Record<number, [number, number]>> = {
	2101: [4, 5],
	2103: [0, 0],
	2104: [0, 2]
};
// The PQP from activity in the last 12 months but before the year, for the years whose Gold is on pace
// with it. They have not begun on `TODAY`, so all of it is projected.
const HISTORY: Readonly<Record<number, number>> = { 2099: 4900, 2100: 8000 };
const check = validateQualificationYears({
	years: [2096, 2097, 2098, 2099, 2100, 2101, 2102, 2103, 2104].map((activityYear) => {
		const combined = [2096, 2099, 2100, 2101].includes(activityYear);
		const [silverFlights, goldFlights] = MINIMUMS[activityYear] ?? [4, 4];
		return {
			activityYear,
			statusYear: activityYear + 1,
			source: 'https://example.com/fictional-thresholds',
			checked: '2095-01-01',
			tiers: {
				silver: {
					pqp: 6000,
					...(combined ? { combined: { pqp: 5000, pqf: 15 } } : {}),
					unitedFlights: silverFlights
				},
				gold: {
					pqp: 12000,
					...(combined ? { combined: { pqp: 10000, pqf: 30 } } : {}),
					unitedFlights: goldFlights
				}
			}
		};
	})
});
if (!check.ok) throw new Error(check.errors.join('\n'));

/** A fictional year with made-up flights, each a date and its PQP, and tenths of PQP from activity. */
function report(year: number, activityTenths: number, ...flights: [string, number][]) {
	const entry = check.ok ? check.years.find((each) => each.activityYear === year) : undefined;
	const rows = [
		{ date: `${year}-03-01`, pqpTenths: activityTenths },
		{ date: '2097-12-01', pqpTenths: (HISTORY[year] ?? 0) * 10 }
	].filter((row) => row.pqpTenths !== 0);
	return yearReport(
		year,
		flights.map(([day, pqp]) => ({ departureDate: `${year}-${day}`, pqp, pqf: true })),
		rows.map((row) => ({
			...row,
			description: 'Fictional activity',
			pqf: 0,
			annualRecurring: false
		})),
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

// Paced, with Silver met by both paths: 7,500 PQP and 15 PQF.
const BOTH_PATHS = report(
	2100,
	0,
	...Array.from({ length: 15 }, (_, index): [string, number] => [`02-${index + 10}`, 500])
);

// A year whose tiers have different minimums of flights, with four flights, all booked.
const TWO_MINIMUMS = report(
	2101,
	0,
	['01-12', 1700],
	['02-20', 1500],
	['04-05', 1500],
	['09-14', 2300]
);

// A year with no flight at all, one in which every minimum is zero, and one in which Silver's is.
const NO_FLIGHTS = report(2102, 0);
const NO_MINIMUMS = report(2103, 0, ['01-12', 1700]);
const GOLD_MINIMUM = report(2104, 0, ['01-12', 1700]);

// Years with longer numbers, for enlarged text: totals of 3,999.9 and of 100,000.5.
const LONG_REPORTS = [
	report(2097, -5001, ['01-10', 4500]),
	report(2098, -25005, ['01-12', 102501])
];

// Years whose numbers are of the narrowest digit and of wide ones, with thresholds to match: 1,111 PQP
// for Silver and 7,777 for Gold. In 2098 the activity is below zero, and in 2099 the total is. Most of
// 2098's flight PQP is booked for September, which leaves fewer days to project and a low rate, so that
// the projected PQP has narrow digits under wide ones too.
const digitYears = validateQualificationYears({
	years: [2097, 2098, 2099].map((activityYear) => ({
		activityYear,
		statusYear: activityYear + 1,
		source: 'https://example.com/fictional-thresholds',
		checked: '2095-01-01',
		tiers: {
			silver: { pqp: 1111, unitedFlights: 4 },
			gold: { pqp: 7777, unitedFlights: 4 }
		}
	}))
});
if (!digitYears.ok) throw new Error(digitYears.errors.join('\n'));
const DIGIT_YEARS = digitYears.years;
const DIGIT_REPORTS = [
	{ year: 2097, flown: 8888, booked: 0, activityTenths: 11110 },
	{ year: 2098, flown: 3796, booked: 6203, activityTenths: -11110 },
	{ year: 2099, flown: 1111, booked: 0, activityTenths: -99990 }
].map(({ year, flown, booked, activityTenths }) =>
	yearReport(
		year,
		[
			{ departureDate: `${year}-01-10`, pqp: flown, pqf: true },
			...(booked > 0 ? [{ departureDate: `${year}-09-14`, pqp: booked, pqf: true }] : [])
		],
		[
			{
				date: `${year}-03-01`,
				description: 'Fictional activity',
				pqpTenths: activityTenths,
				pqf: 0,
				annualRecurring: false
			}
		],
		DIGIT_YEARS.find((each) => each.activityYear === year) ?? null,
		TODAY
	)
);

/**
 * The numbers of each list of those years: the PQP sum, and on a computer the projected PQP of 2098,
 * the one that has any, and Silver's and Gold's.
 */
const DIGITS = [
	{
		year: 2097,
		lists: [
			['8,888', '1,111', '9,999'],
			['1,111', '9,999'],
			['7,777', '9,999']
		]
	},
	{
		year: 2098,
		lists: [
			['9,999', '\u22121,111', '8,888'],
			['8,888', '1,123', '10,011'],
			['1,111', '8,888'],
			['7,777', '8,888']
		]
	},
	{
		year: 2099,
		lists: [
			['1,111', '\u22129,999', '\u22128,888'],
			['1,111', '\u22128,888'],
			['7,777', '\u22128,888']
		]
	}
];

/** True for a year that shows its projected PQP, on a computer. */
function projects({ pace }: YearReport): boolean {
	return pace !== null && (pace.estimate.flights !== null || pace.estimate.activity !== null);
}

/** What a screen reader is given of a year, under its heading: on a phone, and on a computer. */
const HEARD: Readonly<Record<number, { phone: string[]; computer: string[] }>> = {
	2095: {
		phone: [
			'term: PQP Earned/Booked',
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
			'term: PQP Earned/Booked',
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
			'term: PQP Earned/Booked',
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
			'term: PQP Earned/Booked',
			'definition:',
			'  term: Flights:',
			'  definition: 7,300',
			'  term: Activity:',
			'  definition: −1,234.5',
			'  term: Total:',
			'  definition: 6,065.5',
			'term: PQF:',
			'definition: 4',
			'img: United-operated flights: 4 of 4, met',
			'heading 3: Silver: met by PQP alone',
			'term: PQP alone',
			'definition:',
			'  term: Needed:',
			'  definition: 6,000',
			'  term: Earned:',
			'  definition: 6,065.5 (101%, 65.5 PQP over)',
			'term: PQP with PQF',
			'definition:',
			'  term: Needed:',
			'  definition: 5,000 PQP and 15 PQF',
			'  term: Earned:',
			'  definition: 6,065.5 PQP (121%, 1,065.5 PQP over) and 4 PQF (26%, 11 PQF low)',
			'heading 3: Gold: not met',
			'term: PQP alone',
			'definition:',
			'  term: Needed:',
			'  definition: 12,000',
			'  term: Earned:',
			'  definition: 6,065.5 (50%, 5,934.5 PQP low)',
			'term: PQP with PQF',
			'definition:',
			'  term: Needed:',
			'  definition: 10,000 PQP and 30 PQF',
			'  term: Earned:',
			'  definition: 6,065.5 PQP (60%, 3,934.5 PQP low) and 4 PQF (13%, 26 PQF low)'
		]
	},
	2097: {
		phone: [
			'term: PQP Earned/Booked',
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
			'term: PQP Earned/Booked',
			'definition:',
			'  term: Flights:',
			'  definition: 7,300',
			'  term: Activity:',
			'  definition: 0.5',
			'  term: Total:',
			'  definition: 7,300.5',
			'img: United-operated flights: 4 of 4, met',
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
			'  definition: 7,300.5 (60%, 4,699.5 PQP low)'
		]
	},
	2098: {
		phone: [
			'term: PQP Earned/Booked',
			'definition:',
			'  term: Flights:',
			'  definition: 7,000',
			'  term: Activity:',
			'  definition: 500',
			'  term: Total:',
			'  definition: 7,500',
			'heading 3: Silver: Met as of 2098-09-14',
			'paragraph: Safety margin: 25%',
			'paragraph: Silver 6,000',
			'paragraph: Safe 7,200',
			'paragraph: Flown or booked: 125%',
			'paragraph: Projected: 153%',
			'heading 3: Gold: Impossible'
		],
		computer: [
			'term: PQP Earned/Booked',
			'definition:',
			'  term: Flights:',
			'  definition: 7,000 of which 2,300 is booked',
			'  term: Activity:',
			'  definition: 500',
			'  term: Total:',
			'  definition: 7,500',
			'img: United-operated flights: 4 of 4, met',
			'term: Projected PQP',
			'definition:',
			'  term: Current total as of 2098-06-01:',
			'  definition: 7,500',
			'  term: Projected flight PQP with 3.5 months remaining:',
			'  definition: 1,390',
			'  term: Projected activity PQP with 7.0 months remaining:',
			'  definition: 291',
			'  term: Estimated PQP by Dec 31:',
			'  definition: 9,181',
			'heading 3: Silver: Met as of 2098-09-14',
			'paragraph: Safety margin: 25%',
			'paragraph: Silver 6,000',
			'paragraph: Safe 7,200',
			'paragraph: Flown or booked: 125%',
			'paragraph: Projected: 153%',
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
			'heading 3: Without booked flights: 5,200 PQP',
			'list:',
			'  listitem: Silver: not met (PQP short by 800; United-operated flights short by 1)',
			'  listitem: Gold: not met (PQP short by 6,800; United-operated flights short by 1)'
		]
	},
	2099: {
		phone: [
			'term: PQP Earned/Booked',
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
			'paragraph: Silver 6,000',
			'paragraph: Safe 7,200',
			'paragraph: Flown or booked: 191%',
			'paragraph: Projected: 273%',
			'heading 3: Gold: On pace',
			'paragraph: Projected safety margin: 36%',
			'paragraph: Gold 12,000',
			'paragraph: Safe 14,400',
			'paragraph: Flown or booked: 95%',
			'paragraph: Projected: 136%'
		],
		computer: [
			'term: PQP Earned/Booked',
			'definition:',
			'  term: Flights:',
			'  definition: 12,000 of which 12,000 is booked',
			'  term: Activity:',
			'  definition: −500',
			'  term: Total:',
			'  definition: 11,500',
			'term: PQF:',
			'definition: 4 of which 4 are booked',
			'img: United-operated flights: 4 of 4, met',
			'term: Projected PQP',
			'definition:',
			'  term: Current total as of 2098-06-01:',
			'  definition: 11,500',
			'  term: Projected activity PQP with 12.0 months remaining:',
			'  definition: 4,900',
			'  term: Estimated PQP by Dec 31:',
			'  definition: 16,400',
			'heading 3: Silver: Met as of 2099-09-14',
			'paragraph: Safety margin: 91%',
			'paragraph: Silver 6,000',
			'paragraph: Safe 7,200',
			'paragraph: Flown or booked: 191%',
			'paragraph: Projected: 273%',
			'term: PQP alone',
			'definition:',
			'  term: Needed:',
			'  definition: 6,000',
			'  term: Earned:',
			'  definition: 11,500 (191%, 5,500 PQP over)',
			'term: PQP with PQF',
			'definition:',
			'  term: Needed:',
			'  definition: 5,000 PQP and 15 PQF',
			'  term: Earned:',
			'  definition: 11,500 PQP (230%, 6,500 PQP over) and 4 PQF (26%, 11 PQF low)',
			'heading 3: Gold: On pace',
			'paragraph: Projected safety margin: 36%',
			'paragraph: Gold 12,000',
			'paragraph: Safe 14,400',
			'paragraph: Flown or booked: 95%',
			'paragraph: Projected: 136%',
			'term: PQP alone',
			'definition:',
			'  term: Needed:',
			'  definition: 12,000',
			'  term: Earned:',
			'  definition: 11,500 (95%, 500 PQP low)',
			'term: PQP with PQF',
			'definition:',
			'  term: Needed:',
			'  definition: 10,000 PQP and 30 PQF',
			'  term: Earned:',
			'  definition: 11,500 PQP (115%, 1,500 PQP over) and 4 PQF (13%, 26 PQF low)',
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
async function open(page: Page, address: string, reports = REPORTS): Promise<void> {
	const body = [...reports].reverse().map(yearReportJson);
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
	/** True for a list whose rows are words, with no numbers to line up. */
	words: boolean;
	rows: { label: Edges; number: Edges; text: string; note: Edges | null; figures: string }[];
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
			words: list.matches('.words'),
			rows: [...list.querySelectorAll('dt')].map((label) => {
				const value = label.nextElementSibling!;
				const number = value.querySelector('.number')!;
				const note = number.nextElementSibling;
				return {
					label: edges(label),
					number: edges(number),
					text: number.textContent ?? '',
					note: note === null || !shown(note) ? null : edges(note),
					figures: getComputedStyle(number).fontVariantNumeric
				};
			})
		}));
	});
}

/** Whether the numbers of a list differ in how many characters they have. */
function ofSeveralLengths(rows: DrawnList['rows']): boolean {
	return new Set(rows.map(({ text }) => text.length)).size > 1;
}

/** Requires a list's numbers to be level at their right edges, or its words at their left ones. */
function expectLevel({ heading, words, rows }: DrawnList): void {
	const spread = (edges: number[]) => Math.max(...edges) - Math.min(...edges);
	const rights = spread(rows.map((row) => row.number.right));
	const lefts = spread(rows.map((row) => row.number.left));
	expect(words ? lefts : rights, 'The edges that line up').toBeLessThanOrEqual(1);
	// Numbers of one length are level at both edges in tabular figures, so only the others show that
	// it is the right edges that line up.
	if (words || ofSeveralLengths(rows)) {
		expect(
			words ? rights : lefts,
			'The rows have one length, so this list shows nothing'
		).toBeGreaterThan(1);
	}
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
		expect(
			figures,
			words ? 'Words are in tabular figures' : 'A number is not in tabular figures'
		).toBe(words ? 'normal' : 'tabular-nums');
		above = label.bottom;
	}
}

/**
 * Every element on the page with a computed `font-variant-numeric` that is not `normal`, but for the
 * numbers that line up, by its tag, its classes and its text.
 */
async function otherFigures(page: Page): Promise<string[]> {
	return page.evaluate(() =>
		[...document.body.querySelectorAll('*')]
			.filter(
				(element) =>
					getComputedStyle(element).fontVariantNumeric !== 'normal' &&
					!element.matches('dl.numbers:not(.words) .number')
			)
			.map((element) => `${element.localName}.${element.className}: ${element.textContent?.trim()}`)
	);
}

/** A number that lines up: its text, and the left edge of each of its characters on the page. */
interface PlacedNumber {
	text: string;
	lefts: number[];
}

/**
 * The numbers of each list that lines its numbers up, as the page shows them. Each character and all
 * those after it are put in a span for the measurement, whose left edge is the character's: the text
 * ends at its box's right edge, so a split before a character does not move it. Each edge is taken
 * from that right edge, in case the split changed the column's width.
 */
async function placedNumbers(page: Page): Promise<PlacedNumber[][]> {
	return page.evaluate(() =>
		[...document.querySelectorAll('dl.numbers:not(.words)')]
			.filter((list) => list.getClientRects().length > 0)
			.map((list) =>
				[...list.querySelectorAll('.number')].map((number) => {
					const text = number.textContent ?? '';
					const { right } = number.getBoundingClientRect();
					const whole = [...number.childNodes];
					const lefts = [...text].map((_, index) => {
						const rest = document.createElement('span');
						rest.textContent = text.slice(index);
						number.replaceChildren(text.slice(0, index), rest);
						const { left } = rest.getBoundingClientRect();
						return right - (number.getBoundingClientRect().right - left);
					});
					number.replaceChildren(...whole);
					return { text, lefts };
				})
			)
	);
}

/** How far a list's characters are from the ones above them, at the most, in CSS pixels. */
function outOfLine(numbers: PlacedNumber[]): number {
	const [first, ...others] = numbers.map(({ lefts }) => [...lefts].reverse());
	return Math.max(
		...others.flatMap((lefts) =>
			lefts.slice(0, first.length).map((left, place) => Math.abs(left - first[place]))
		)
	);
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

	for (const each of REPORTS) {
		const { year } = each;
		test(`draws ${year} as numbers that line up and a whole reading order at ${width} pixels`, async ({
			page
		}) => {
			await page.setViewportSize({ width, height: 874 });
			await open(page, `/years/${year}`);
			expect(await heard(page)).toEqual(HEARD[year][computer ? 'computer' : 'phone']);

			const lists = await numberLists(page);
			const combined = year === 2096 || year === 2099;
			const detail = combined ? [false, true, false, true] : year === 2095 ? [] : [false, false];
			expect(lists.map((list) => list.words)).toEqual([
				false,
				...(computer && projects(each) ? [false] : []),
				...(computer ? detail : [])
			]);
			for (const list of lists) expectLevel(list);
			expect(ofSeveralLengths(lists[0].rows), 'The sum shows no level right edge').toBe(true);
			expect(await otherFigures(page), 'Other text is in tabular figures').toEqual([]);

			// The words after the numbers show on a computer only, and take no part in where they stand.
			const notes = lists.map((list) => list.rows.map((row) => row.note !== null));
			expect(notes).toEqual([
				[computer && year >= 2098, false, false],
				...lists
					.slice(1)
					.map(({ words, rows }, index) =>
						projects(each) && index === 0 ? rows.map(() => false) : [false, !words]
					)
			]);
			await page.addStyleTag({ content: '.number + span { display: none !important; }' });
			const numbers = (all: DrawnList[]) => all.map((list) => list.rows.map((row) => row.number));
			expect(numbers(await numberLists(page))).toEqual(numbers(lists));

			expect(
				await page.evaluate(() => document.documentElement.scrollWidth),
				`/years scrolls sideways at ${width}`
			).toBeLessThanOrEqual(width);
		});
	}

	for (const { year, lists } of DIGITS) {
		test(`lines up every digit of ${lists[0].join(', ')} at ${width} pixels`, async ({ page }) => {
			await page.setViewportSize({ width, height: 874 });
			await open(page, `/years/${year}`, DIGIT_REPORTS);
			const drawn = await placedNumbers(page);
			expect(drawn.map((list) => list.map(({ text }) => text))).toEqual(
				computer ? lists : lists.slice(0, 1)
			);
			for (const list of drawn) {
				const texts = list.map(({ text }) => text).join(', ');
				expect(outOfLine(list), `The digits of ${texts} do not line up`).toBeLessThan(0.05);
			}

			await page.addStyleTag({
				content: '.number { font-variant-numeric: normal !important; }'
			});
			for (const list of await placedNumbers(page)) {
				const texts = list.map(({ text }) => text).join(', ');
				expect(
					outOfLine(list),
					`${texts} line up in proportional figures too, so this shows nothing`
				).toBeGreaterThan(1);
			}
		});
	}

	test(`draws each tier of a paced year as /pace does at ${width} pixels`, async ({ page }) => {
		await page.setViewportSize({ width, height: 874 });
		const reports = [...REPORTS, BOTH_PATHS];
		await open(page, '/pace', reports);
		const pace = [
			await drawnTiers(page, 2098),
			await drawnTiers(page, 2099),
			await drawnTiers(page, 2100)
		];
		expect(pace.map((tiers) => tiers.map((parts) => parts.length))).toEqual([
			[4, 2],
			[4, 3],
			[4, 3]
		]);
		// 7,500 PQP is 150% of the combined path's 5,000, and 125% of the 6,000 alone.
		expect(pace[2][0].map((part) => part.text)).toContain('Safety margin: 50%');
		for (const [index, year] of [2098, 2099, 2100].entries()) {
			await open(page, `/years/${year}`, reports);
			expect(await drawnTiers(page, year)).toEqual(pace[index]);
		}
	});
}

for (const { year, whole } of [
	{ year: 2097, whole: ['4,500', '−500.1', '3,999.9'] },
	{ year: 2098, whole: [] }
]) {
	test(`keeps the numbers of ${year} level, and ${whole.length} of them whole, at 402 pixels with 175% text`, async ({
		page
	}) => {
		await page.setViewportSize({ width: 402, height: 874 });
		await open(page, `/years/${year}`, LONG_REPORTS);
		await page.addStyleTag({ content: 'html { font-size: 175%; }' });
		const numbers = await page.locator('dl.numbers .number:visible').evaluateAll((all) =>
			all.map((number) => {
				const range = document.createRange();
				range.selectNodeContents(number);
				const tops = [...range.getClientRects()].map((line) => Math.round(line.top));
				return {
					text: number.textContent,
					size: getComputedStyle(number).fontSize,
					lines: new Set(tops).size
				};
			})
		);
		expect(
			numbers.map((number) => number.size),
			'The text did not grow, so this shows nothing'
		).toEqual(Array(3).fill('28px'));
		expect(numbers.filter(({ lines }) => lines === 1).map(({ text }) => text)).toEqual(
			expect.arrayContaining(whole)
		);
		for (const list of await numberLists(page)) {
			expect(ofSeveralLengths(list.rows), 'The sum shows no level right edge').toBe(true);
			expectLevel(list);
		}
		expect(
			await page.evaluate(() => document.documentElement.scrollWidth),
			'/years scrolls sideways'
		).toBeLessThanOrEqual(402);
	});
}

test('leaves nothing behind on a phone of what only a computer shows', async ({ page }) => {
	for (const { year } of REPORTS) {
		await open(page, `/years/${year}`);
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

/** A part of the year as it is drawn: what it is, and where it starts. */
interface Landmark {
	what: string;
	left: number;
	top: number;
}

/**
 * The year from top to bottom by where it is drawn: the labels of its totals, its tiers' names, every
 * rule across it, and every text that names the United-operated flights, with how many checks are
 * drawn to the right of it on its line, or its count. A tier's bar, whose labels name the tier again, is
 * left out. A rule is the top or the bottom edge of any wide box.
 */
async function landmarks(page: Page): Promise<Landmark[]> {
	return page.locator('section').evaluate((section) => {
		const found: Landmark[] = [];
		const shown = [...section.querySelectorAll('*')].filter(
			(element) =>
				element.getClientRects().length > 0 && element.closest('h2, svg, .pace-bar') === null
		);
		const checks = [...section.querySelectorAll('svg')]
			.map((svg) => svg.getBoundingClientRect())
			.filter((box) => box.width > 0 && box.height > 0);
		for (const element of shown) {
			const box = element.getBoundingClientRect();
			const style = getComputedStyle(element);
			if (box.width > 200) {
				if (parseFloat(style.borderTopWidth) > 0 && element.closest('.ruled') === null) {
					found.push({ what: 'rule', left: box.left, top: box.top });
				}
				if (parseFloat(style.borderBottomWidth) > 0) {
					found.push({ what: 'rule', left: box.left, top: box.bottom });
				}
			}
			const own = [...element.childNodes]
				.filter((node) => node.nodeType === Node.TEXT_NODE)
				.map((node) => node.textContent)
				.join('')
				.trim();
			// Of the projected PQP only its heading is a landmark.
			const total = element.matches('dt') && element.closest('.detail, .ruled') === null;
			if (!total && !/United|^(?:Silver|Gold|Without)/.test(own)) continue;
			const range = document.createRange();
			range.selectNodeContents(element);
			const { left, right, top, bottom } = range.getBoundingClientRect();
			const beside = checks.filter(
				(check) => check.left > right && check.top < bottom && check.bottom > top
			).length;
			// A tier's heading is its name, and so is its line in the standing without the booked flights.
			const what = /^(?:Silver|Gold|Without booked flights)/.exec(own)?.[0] ?? own;
			// The flights' count, so that their label with neither a count nor checks is not taken for it.
			const count = own.startsWith('United')
				? (element.nextElementSibling?.querySelector('.number')?.textContent ?? '')
				: '';
			const after = beside > 0 ? ` ${beside} checks` : count === '' ? '' : ` ${count}`;
			found.push({ what: `${what}${after}`, left, top });
		}
		return found.sort((a, b) => a.top - b.top);
	});
}

// What each year's totals are drawn as under its PQP, and whether the standing without the booked
// flights is under its tiers, at a computer's width.
const FLIGHTS = 'United-operated flights';
const DRAWN = [
	{ report: REPORTS[0], pqf: [], flights: [`${FLIGHTS}: 1`], flown: false },
	{ report: REPORTS[1], pqf: ['PQF:'], flights: [`${FLIGHTS}: 4 checks`], flown: false },
	{ report: REPORTS[2], pqf: [], flights: [`${FLIGHTS}: 4 checks`], flown: false },
	{ report: REPORTS[3], pqf: [], flights: [`${FLIGHTS}: 4 checks`], flown: true },
	{ report: REPORTS[4], pqf: ['PQF:'], flights: [`${FLIGHTS}: 4 checks`], flown: true },
	{
		report: TWO_MINIMUMS,
		pqf: ['PQF:'],
		flights: [`${FLIGHTS}, Silver: 4 checks`, `${FLIGHTS}, Gold: 5 checks`],
		flown: true
	},
	{ report: NO_FLIGHTS, pqf: [], flights: [`${FLIGHTS}: 4 checks`], flown: false },
	{ report: NO_MINIMUMS, pqf: [], flights: [`${FLIGHTS}: 1`], flown: true },
	{ report: GOLD_MINIMUM, pqf: [], flights: [`${FLIGHTS}, Gold: 2 checks`], flown: true }
];

for (const width of [402, 1023, 1024, 1280]) {
	const computer = width >= 1024;
	const title = computer
		? 'draws the United-operated flights once, between the totals and Silver,'
		: 'draws nothing of the United-operated flights';
	test(`${title} at ${width} pixels`, async ({ page }) => {
		await page.setViewportSize({ width, height: 900 });
		const reports = DRAWN.map((each) => each.report);
		for (const { report, pqf, flights, flown } of DRAWN) {
			const { year } = report;
			await open(page, `/years/${year}`, reports);
			const drawn = await landmarks(page);
			const sum = ['PQP Earned/Booked', 'Flights:', 'Activity:', 'Total:'];
			const totals = [...sum, ...pqf, ...(computer ? flights : [])];
			expect(
				drawn.map(({ what }) => what),
				String(year)
			).toEqual([
				...totals,
				...(computer && projects(report) ? ['Projected PQP'] : []),
				...(year === 2095 ? [] : ['rule', 'Silver', 'rule', 'Gold']),
				...(computer && flown ? ['rule', 'Without booked flights', 'Silver', 'Gold'] : [])
			]);

			// Every row after the sum is as far under the one above it as the sum's own rows are, and
			// starts where the sum does. An edge may be a pixel out, because WebKit snaps a range to pixels.
			const rows = drawn.slice(0, totals.length);
			const step = rows[2].top - rows[1].top;
			for (const [index, row] of rows.entries()) {
				if (index < sum.length) continue;
				const space = row.top - rows[index - 1].top;
				expect(
					Math.abs(space - step),
					`"${row.what}" of ${year} is ${space} pixels under the row above it, not ${step}`
				).toBeLessThanOrEqual(1);
				expect(
					Math.abs(row.left - rows[0].left),
					`"${row.what}" of ${year} does not start where the sum's heading does`
				).toBeLessThanOrEqual(1);
			}
		}
	});
}

/**
 * Where a text is painted on the page: the `select`, or the tag of the innermost element that holds
 * the text. An element counts when the page's pixels change with the colour of its text, so one that
 * is clipped, covered, transparent or not drawn does not.
 */
async function paintedAt(page: Page, text: string): Promise<string[]> {
	const shot = () => page.screenshot({ fullPage: true, animations: 'disabled' });
	const holders = await page.evaluateHandle((text) => {
		const wanted = text.toLowerCase();
		const holds = (element: Element) =>
			(element.textContent ?? '').replace(/\s+/g, ' ').toLowerCase().includes(wanted);
		const innermost = [...document.body.querySelectorAll('*')].filter(
			(element) => holds(element) && ![...element.children].some(holds)
		);
		// A closed select paints the text of its chosen option, in its own colour.
		return [...new Set(innermost.map((element) => element.closest('select') ?? element))];
	}, text);
	const painted: string[] = [];
	const count = await holders.evaluate((all) => all.length);
	const before = await shot();
	for (let index = 0; index < count; index++) {
		const tag = await holders.evaluate((all, index) => {
			const style = (all[index] as HTMLElement).style;
			style.setProperty('transition', 'none', 'important');
			style.setProperty('color', 'rgb(255, 0, 255)', 'important');
			return all[index].localName;
		}, index);
		if (!before.equals(await shot())) painted.push(tag);
		await holders.evaluate((all, index) => {
			(all[index] as HTMLElement).style.removeProperty('color');
		}, index);
		expect(before.equals(await shot()), 'The page does not hold still, so this shows nothing').toBe(
			true
		);
	}
	return painted;
}

/** Where everything that the page draws is, but for the year's `h2`, and how tall the page is. */
async function places(page: Page) {
	return page.evaluate(() => ({
		height: document.documentElement.scrollHeight,
		boxes: [...document.body.querySelectorAll('*:not(h2)')].map((element) => {
			const { left, top, width, height } = element.getBoundingClientRect();
			return [left, top, width, height];
		})
	}));
}

/** Requires the year to be said once to the eye, in the dropdown, and its `h2` to a screen reader. */
async function expectYearOnce(page: Page, year: number): Promise<void> {
	// 2095 has no thresholds, so it has no status year.
	const label = year === 2095 ? '2095 Activity' : `${year + 1} Status (${year} Activity)`;
	await expect(page.locator('#year-choice option:checked')).toHaveText(label);
	expect(await paintedAt(page, label), `Where "${label}" is painted`).toEqual(['select']);

	const heading = page.getByRole('heading', { level: 2 });
	await expect(heading).toHaveCount(1);
	await expect(heading).toHaveAccessibleName(label);
	await expect(
		page.getByRole('region', { name: label, exact: true }).getByRole('heading', { level: 2 })
	).toHaveCount(1);

	const whole = await places(page);
	const away = await page.addStyleTag({ content: 'h2 { display: none !important; }' });
	expect(await places(page), 'The hidden heading takes room').toEqual(whole);
	await away.evaluate((style) => (style as Element).remove());
}

/** Requires the year's text to start at the dropdown's left edge, as far under it as under a rule. */
async function expectLinedUp(page: Page, tiers: number): Promise<void> {
	const { select, starts, under, partSpace } = await page.evaluate(() => {
		const section = document.querySelector('section')!;
		const box = document.querySelector('#year-choice')!.getBoundingClientRect();
		const left = (element: Element) => {
			const range = document.createRange();
			range.selectNodeContents(element);
			return range.getBoundingClientRect().left;
		};
		const first = section.querySelector('dt')!;
		const part = section.querySelector('.part');
		return {
			select: box.left,
			starts: [first, ...section.querySelectorAll('.part > h3')].map((element) => ({
				text: element.textContent?.trim().split(':')[0],
				left: left(element)
			})),
			under: first.getBoundingClientRect().top - box.bottom,
			partSpace: part === null ? null : parseFloat(getComputedStyle(part).paddingTop)
		};
	});
	const shown = starts.filter((start) => start.text !== 'Without booked flights');
	expect(shown.map((start) => start.text)).toEqual(
		['PQP Earned/Booked', 'Silver', 'Gold'].slice(0, tiers + 1)
	);
	for (const { text, left } of shown) {
		expect(Math.abs(left - select), `"${text}" does not start at the dropdown`).toBeLessThan(1);
	}
	if (partSpace !== null) expect(under, 'The space under the dropdown').toBeCloseTo(partSpace, 0);
}

for (const { width, percent } of [
	{ width: 402, percent: 100 },
	{ width: 1280, percent: 100 },
	{ width: 402, percent: 175 },
	{ width: 320, percent: 125 }
]) {
	for (const { what, year, reports } of [
		{ what: 'a paced year among others', year: 2098, reports: REPORTS },
		{ what: 'a year with no thresholds', year: 2095, reports: REPORTS },
		{ what: 'the only year', year: 2097, reports: REPORTS.filter((each) => each.year === 2097) }
	]) {
		test(`says the year once, in the dropdown, for ${what} at ${width} pixels with ${percent}% text`, async ({
			page
		}) => {
			await page.setViewportSize({ width, height: 874 });
			await open(page, `/years/${year}`, reports);
			await page.addStyleTag({ content: `html { font-size: ${percent}%; }` });
			await expectYearOnce(page, year);
			await expectLinedUp(page, year === 2095 ? 0 : 2);
			expect(
				await page.evaluate(() => document.documentElement.scrollWidth),
				'/years scrolls sideways'
			).toBeLessThanOrEqual(width);

			// The measure sees a heading that is shown, or it would show nothing.
			await page.addStyleTag({
				content:
					'h2 { position: static !important; width: auto !important; height: auto !important; ' +
					'clip-path: none !important; }'
			});
			const heading = (await page.locator('h2').textContent()) ?? '';
			expect(await paintedAt(page, heading), 'The measure misses a heading that is shown').toEqual([
				'select',
				'h2'
			]);
		});
	}

	if (percent === 100) {
		test(`says the year once after a choice, which is announced, at ${width} pixels`, async ({
			page
		}) => {
			await page.setViewportSize({ width, height: 874 });
			await open(page, '/years/2098');
			await page.getByLabel('Year').selectOption('2099');
			await expect(page.getByRole('status')).toHaveText('2100 Status (2099 Activity)');
			await expectYearOnce(page, 2099);
			await expectLinedUp(page, 2);
		});
	}
}
