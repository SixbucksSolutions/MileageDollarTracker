import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
import Page from './+page.svelte';
import { validateQualificationYears, type QualificationYear } from '#lib/qualification-years.ts';
import { costed, costFlight } from '#lib/years-reads.fixtures.ts';
import { yearReport, type YearReport } from '#lib/year-standing.ts';

// Every row and threshold is fictional: made-up flights on dates far in the future.

// The part of the address after `/years/`, which each test sets. SvelteKit gives `page` only
// inside its own app, so the render reads this one.
const address = vi.hoisted((): { params: { year?: string } } => ({ params: {} }));
vi.mock('$app/state', () => ({
	page: {
		get params() {
			return address.params;
		},
		shallow: null,
		state: {}
	}
}));

beforeEach(() => {
	address.params = {};
});

/** Opens the page at `/years/<year>`. */
function at(year: string): void {
	address.params = { year };
}

const check = validateQualificationYears({
	years: [
		{
			activityYear: 2099,
			statusYear: 2100,
			source: 'https://example.com/fictional-thresholds',
			checked: '2099-01-01',
			tiers: {
				silver: { pqp: 1000, combined: { pqp: 800, pqf: 10 }, unitedFlights: 2 },
				gold: { pqp: 2000, unitedFlights: 3 }
			}
		},
		{
			activityYear: 2103,
			statusYear: 2104,
			source: 'https://example.com/fictional-thresholds',
			checked: '2099-01-01',
			tiers: {
				silver: { pqp: 1000, combined: { pqp: 800, pqf: 10 }, unitedFlights: 2 },
				gold: { pqp: 2000, unitedFlights: 3 }
			}
		},
		{
			activityYear: 2101,
			statusYear: 2102,
			source: 'https://example.com/fictional-thresholds',
			checked: '2099-01-01',
			tiers: {
				silver: { pqp: 6000, unitedFlights: 4 },
				gold: { pqp: 12000, unitedFlights: 4 }
			}
		}
	]
});
if (!check.ok) throw new Error(check.errors.join('\n'));
const [Y2099, Y2101, Y2103] = check.years;

/** 2101's thresholds with other minimums of United-operated flights. */
function minimums(silver: number, gold: number): QualificationYear {
	const { tiers } = Y2101;
	return {
		...Y2101,
		tiers: {
			silver: { ...tiers.silver, unitedFlights: silver },
			gold: { ...tiers.gold, unitedFlights: gold }
		}
	};
}

const TODAY = '2101-06-15';

// 2101 met Silver on PQP alone with every flight flown, and has no combined path.
const met: YearReport = yearReport(
	2101,
	[
		{ departureDate: '2101-01-05', pqp: 2500, pqf: false },
		{ departureDate: '2101-02-05', pqp: 2500, pqf: false },
		{ departureDate: '2101-03-05', pqp: 1000, pqf: false },
		{ departureDate: '2101-04-05', pqp: 1000, pqf: false }
	],
	[
		{
			date: '2101-05-01',
			description: 'Fictional activity',
			pqpTenths: 12345,
			pqf: 0,
			annualRecurring: false
		}
	],
	Y2101,
	TODAY
);

// 2100 has no entry in the thresholds.
const noThresholds: YearReport = yearReport(
	2100,
	[{ departureDate: '2100-01-05', pqp: 1234, pqf: true }],
	[],
	null,
	TODAY
);

// 2099 fell short of Silver and has a combined path.
const short: YearReport = yearReport(
	2099,
	[
		{ departureDate: '2099-03-01', pqp: 300, pqf: true },
		{ departureDate: '2099-04-01', pqp: 200, pqf: false }
	],
	[
		{
			date: '2099-05-01',
			description: 'Fictional activity',
			pqpTenths: 5,
			pqf: 0,
			annualRecurring: false
		}
	],
	Y2099,
	TODAY
);

// 2103 has a flight booked after its today, 2103-04-15, and meets Silver only with it counted.
const booked: YearReport = yearReport(
	2103,
	[
		{ departureDate: '2103-03-01', pqp: 600, pqf: true },
		{ departureDate: '2103-04-01', pqp: 200, pqf: false },
		{ departureDate: '2103-05-01', pqp: 700, pqf: true }
	],
	[],
	Y2103,
	'2103-04-15'
);

// 2101 again with its tiers' other states: both projected, Silver met with Gold projected (`met`
// above), and both at their PQP with a flight short.
const projected: YearReport = yearReport(
	2101,
	[{ departureDate: '2101-02-05', pqp: 3900, pqf: false }],
	[],
	Y2101,
	TODAY
);
const reached: YearReport = yearReport(
	2101,
	[{ departureDate: '2101-02-05', pqp: 12000, pqf: false }],
	[],
	Y2101,
	TODAY
);
const noPqp: YearReport = yearReport(2101, [], [], Y2101, TODAY);

// 2101 once it has ended, with Silver met: a finished year with no combined path, whose activity
// took PQP away.
const finished: YearReport = yearReport(
	2101,
	['01', '02', '03', '04'].map((month) => ({
		departureDate: `2101-${month}-05`,
		pqp: 1750,
		pqf: false
	})),
	[
		{
			date: '2101-05-01',
			description: 'Fictional activity',
			pqpTenths: -4005,
			pqf: 0,
			annualRecurring: false
		}
	],
	Y2101,
	'2102-02-01'
);

function html(years: YearReport[]): string {
	const props = {
		data: { years, schema: { ok: true as const, version: 6 }, backup: { status: 'none' as const } },
		params: {},
		form: null
	};
	const body = render(Page, { props }).body;
	// Svelte adds a scoped-style class such as `svelte-p5gpns` to each element; drop it, so that the
	// patterns below read the markup the page wrote, and its comments, which mark its blocks.
	return body
		.replace(/<!--[\s\S]*?-->/g, '')
		.replace(/ class="svelte-[a-z0-9]+"/g, '')
		.replace(/ svelte-[a-z0-9]+"/g, '"');
}

/** The text of the page with its tags removed and whitespace collapsed. */
function text(body: string): string {
	return body
		.replace(/<[^>]*>/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

/** The section of one year. */
function section(body: string, year: number): string {
	return (
		new RegExp(`<section aria-labelledby="year-${year}">([\\s\\S]*?)</section>`).exec(body)?.[1] ??
		''
	);
}

/** The number lists of a section, each as its heading and then its rows' label, number and words. */
function lists(part: string): string[][] {
	return [
		...part.matchAll(
			/<dt>([^<]*)<\/dt>\s*<dd>\s*<dl class="numbers(?: words| ruled| figures(?: costed)?)?">([\s\S]*?)<\/dl>/g
		)
	].map((m) => [
		m[1],
		...[
			...m[2].matchAll(
				/<dt(?: class="[^"]*")?>([^<]*)<\/dt>\s*<dd(?: class="[^"]*")?>([\s\S]*?)<\/dd>/g
			)
		].map((row) => `${row[1]} ${text(row[2])}`)
	]);
}

/** The headings of the sections shown, each for a screen reader alone. */
function headings(body: string): string[][] {
	return [...body.matchAll(/<h2 id="year-(\d+)" class="visually-hidden">([^<]*)<\/h2>/g)].map((m) =>
		m.slice(1)
	);
}

/** The Year select's options, as value, text and whether it is selected. */
function options(body: string): [string, string, boolean][] {
	const select = /<select id="year-choice"[^>]*>([\s\S]*?)<\/select>/.exec(body)?.[1] ?? '';
	return [...select.matchAll(/<option value="(\d+)"( selected)?[^>]*>([\s\S]*?)<\/option>/g)].map(
		(m) => [m[1], text(m[3]), m[2] !== undefined]
	);
}

describe('the years page', () => {
	it('shows one year at a time, the year of today by default though a newer one exists', () => {
		// The page's today is 2101-06-15, every report's asOf but the booked one's.
		const body = html([met, noThresholds, short]);
		expect(headings(body)).toEqual([['2101', '2102 Status (2101 Activity)']]);
		expect(body.match(/<section /g)).toHaveLength(1);
	});

	it('shows the newest year by default when it does not have the year of today', () => {
		expect(headings(html([noThresholds, short]))).toEqual([['2100', '2100 Activity']]);
	});

	it('shows the year that the address names', () => {
		at('2099');
		expect(headings(html([met, noThresholds, short]))).toEqual([
			['2099', '2100 Status (2099 Activity)']
		]);
	});

	it('falls back to the default for a year it does not have, or any other text', () => {
		for (const value of ['2102', 'abc', '99999']) {
			at(value);
			expect(headings(html([met, noThresholds, short])), value).toEqual([
				['2101', '2102 Status (2101 Activity)']
			]);
		}
	});

	it('has a select labelled Year, with every year under its heading, newest first', () => {
		at('2099');
		const body = html([short, met, booked, noThresholds]);
		expect(body).toContain('<label for="year-choice">Year</label>');
		expect(options(body)).toEqual([
			['2103', '2104 Status (2103 Activity)', false],
			['2101', '2102 Status (2101 Activity)', false],
			['2100', '2100 Activity', false],
			['2099', '2100 Status (2099 Activity)', true]
		]);
	});

	it('still shows the select with one year, as its one option', () => {
		expect(options(html([short]))).toEqual([['2099', '2100 Status (2099 Activity)', true]]);
	});

	it('has an empty polite live region, which says nothing until a year is chosen', () => {
		expect(html([met, short])).toMatch(/<p class="visually-hidden" role="status"><\/p>/);
	});

	it('says which day counted as today, once', () => {
		const body = html([met, noThresholds, short]);
		expect(text(body)).toContain('Booked: flights dated after 2101-06-15, which is today in UTC.');
		expect(body.match(/which is today in UTC/g)).toHaveLength(1);
	});

	it('shows a year’s PQP as a sum, and each tier’s PQP needed and earned in the same form', () => {
		const year = section(html([met]), 2101);
		expect(lists(year)).toEqual([
			['PQP Earned/Booked', 'Flights: 7,000', 'Activity: 1,234.5', 'Total: 8,234.5'],
			[
				'Projected PQP',
				'Current total as of 2101-06-15: 8,234.5',
				'Projected flight PQP with 6.5 months remaining: 3,816',
				'Projected activity PQP with 6.5 months remaining: 673',
				'Estimated PQP by Dec 31: 12,723.5'
			],
			['PQP', 'Needed: 6,000', 'Earned: 8,234.5 (137%, 2,234.5 PQP over)'],
			['PQP', 'Needed: 12,000', 'Earned: 8,234.5 (68%, 3,765.5 PQP low)']
		]);
	});

	it('shows the projected PQP after everything flown or booked, and before the first tier', () => {
		for (const report of [met, booked]) {
			const year = section(html([report]), report.year);
			const list = year.indexOf('<dl class="projection computer-only">');
			expect(list, `${report.year}`).toBeGreaterThan(year.lastIndexOf('role="img"'));
			expect(list).toBeGreaterThan(year.lastIndexOf('<div class="count'));
			expect(list).toBeLessThan(year.indexOf('class="part'));
			expect(year.match(/Projected PQP/g)).toHaveLength(1);
		}
	});

	it('shows nothing of the projected PQP with nothing to project, finished or not paced', () => {
		expect(noPqp.pace?.estimate).toMatchObject({ flights: null, activity: null });
		expect([finished.pace, noThresholds.pace]).toEqual([null, null]);
		for (const report of [noPqp, finished, noThresholds]) {
			expect(html([report]), `${report.year}`).not.toMatch(
				/Projected PQP|Current total|Estimated|class="projection|ruled/
			);
		}
	});

	it('says nothing of alone, and gives no words for the standing, in a paced year with one path', () => {
		for (const report of [projected, met, reached, noPqp]) {
			expect(text(section(html([report]), 2101))).not.toMatch(/alone|met by|not met|with PQF/);
		}
	});

	it('gives a finished year with no combined path its words, with a negative activity total', () => {
		const year = section(html([finished]), 2101);
		expect([...year.matchAll(/<h3>([^<]*)<\/h3>/g)].map((m) => m[1])).toEqual([
			'Silver: met',
			'Gold: not met'
		]);
		expect(lists(year)).toEqual([
			['PQP Earned/Booked', 'Flights: 7,000', 'Activity: \u2212400.5', 'Total: 6,599.5'],
			['PQP', 'Needed: 6,000', 'Earned: 6,599.5 (109%, 599.5 PQP over)'],
			['PQP', 'Needed: 12,000', 'Earned: 6,599.5 (54%, 5,400.5 PQP low)']
		]);
		expect(text(year)).not.toContain('alone');
		expect(year).not.toContain('numbers words');
	});

	it('shows a year with no PQP as zeros, with nothing said of booked flights', () => {
		expect(lists(section(html([noPqp]), 2101))).toEqual([
			['PQP Earned/Booked', 'Flights: 0', 'Activity: 0', 'Total: 0'],
			['PQP', 'Needed: 6,000', 'Earned: 0 (0%, 6,000 PQP low)'],
			['PQP', 'Needed: 12,000', 'Earned: 0 (0%, 12,000 PQP low)']
		]);
	});

	/** Each tier's heading, the line under it, outside it, and its bar's text, up to its detail. */
	function tiers(body: string): string[][] {
		return [
			...section(body, 2101).matchAll(
				/<h3 class="status">([\s\S]*?)<\/h3>([\s\S]*?)<dl class="detail computer-only">/g
			)
		].map((m) =>
			[m[1].replace(/<[^>]*>/g, ''), ...m[2].split('<div class="bar">').map(text)].filter(
				(part) => part !== ''
			)
		);
	}

	it('heads each tier of a paced year with its name, its badge and its date, over its line and bar', () => {
		// 3,900 PQP, and 2,126 in the 199 days after June 15, is 6,026.
		expect(tiers(html([projected]))).toEqual([
			[
				'Silver: Fly more',
				'Projected: 100% of required PQP',
				'Silver 6,000 Safe 7,200 Flown or booked: 65% Projected: 100%'
			],
			['Gold: Impossible']
		]);
		// 8,234.5 PQP, with 3,816 from its flights and 673 from its activity, is 12,723.5.
		expect(tiers(html([met]))).toEqual([
			[
				'Silver: Met as of 2101-04-05',
				'Safety margin: 37%',
				'Silver 6,000 Safe 7,200 Flown or booked: 137% Projected: 212%'
			],
			[
				'Gold: Fly more',
				'Projected: 106% of required PQP',
				'Gold 12,000 Safe 14,400 Flown or booked: 68% Projected: 106%'
			]
		]);
		// Both tiers are short only of flights, so each margin is the bar's projected share less 100%.
		expect(tiers(html([reached]))).toEqual([
			[
				'Silver: On pace',
				'Projected safety margin: 209%',
				'Silver 6,000 Safe 7,200 Flown or booked: 200% Projected: 309%'
			],
			[
				'Gold: On pace',
				'Projected safety margin: 54%',
				'Gold 12,000 Safe 14,400 Flown or booked: 100% Projected: 154%'
			]
		]);
		expect(tiers(html([noPqp]))).toEqual([
			['Silver: Fly more', 'Silver 6,000 Safe 7,200 Flown or booked: 0%'],
			['Gold: Impossible']
		]);
	});

	it('lists what is to book for a Fly more or On pace tier between its bar and its detail, for a computer', () => {
		const flights = [{ departureDate: '2101-02-05', pqp: 3900, pqf: false }];
		const typical = [
			{ cabin: 'premium_economy', typicalPqp: 520 },
			{ cabin: 'premium_plus', typicalPqp: 900 },
			{ cabin: 'first', typicalPqp: 710 },
			{ cabin: 'business', typicalPqp: 1650 }
		] as const;
		const year = section(html([yearReport(2101, flights, [], Y2101, TODAY, typical)]), 2101);
		// Silver is projected at 100% and Gold is impossible, though the pace gives both what to book.
		expect(lists(year)).toContainEqual([
			'Book 3,300 PQP more to reach Safe, any one of:',
			'Economy Plus: 7 trips, typically 520 PQP each',
			'Premium Plus: 4 trips, typically 900 PQP each',
			'First: 5 trips, typically 710 PQP each',
			'Polaris: 2 trips, typically 1,650 PQP each'
		]);
		expect(year.match(/Book [^<]*Safe/g)).toHaveLength(1);
		const list = year.indexOf('<dl class="to-book computer-only">');
		expect(list).toBeGreaterThan(year.indexOf('<div class="bar">'));
		expect(list).toBeLessThan(year.indexOf('<dl class="detail computer-only">'));
		// With 7,300 PQP of flights in the year before, 199 days of 30.68 are 6,106, so Silver is on pace.
		const before = [{ departureDate: '2100-09-05', pqp: 7300, pqf: false }, ...flights];
		const onPace = section(html([yearReport(2101, before, [], Y2101, TODAY, typical)]), 2101);
		expect(lists(onPace)).toContainEqual([
			'Book 3,300 PQP more to stay Safe, any one of:',
			'Economy Plus: 7 trips, typically 520 PQP each',
			'Premium Plus: 4 trips, typically 900 PQP each',
			'First: 5 trips, typically 710 PQP each',
			'Polaris: 2 trips, typically 1,650 PQP each'
		]);
		expect(onPace.match(/Book [^<]*Safe/g)).toHaveLength(1);
		// With no past trip there is nothing to list, and no list, heading or placeholder.
		expect(html([projected])).not.toMatch(/to-book|Book |trips/);
	});

	describe('the costs of card #186', () => {
		const typical = [
			{ cabin: 'premium_economy', typicalPqp: 520 },
			{ cabin: 'premium_plus', typicalPqp: 900 },
			{ cabin: 'first', typicalPqp: 710 },
			{ cabin: 'business', typicalPqp: 1650 }
		] as const;
		const flights = [{ departureDate: '2101-02-05', pqp: 3900, pqf: false }];
		/** 2101 with one flight, priced or not, and the typical trips above. */
		function costedYear(cents: number | 'estimate' | null, before = false): YearReport {
			// With 7,300 PQP of flights in the year before, Silver is On pace, and without it Fly more.
			const given = before
				? [{ departureDate: '2100-09-05', pqp: 7300, pqf: false }, ...flights]
				: flights;
			const costs = flights.map(({ pqp }) => costFlight(pqp, 'first', cents));
			return costed(yearReport(2101, given, [], Y2101, TODAY, typical), costs);
		}

		/** The table of a section as its heading, its column headings and its rows' cells. */
		function costTable(part: string) {
			const table = /<h3 id="costs-\d+">([^<]*)<\/h3>\s*<table[^>]*>([\s\S]*?)<\/table>/.exec(part);
			if (table === null) return null;
			const cells = (row: string) =>
				[...row.matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/g)].map((m) => text(m[1]));
			return {
				heading: table[1],
				head: cells(/<thead>([\s\S]*?)<\/thead>/.exec(table[2])?.[1] ?? ''),
				rows: [
					...(/<tbody>([\s\S]*?)<\/tbody>/.exec(table[2])?.[1] ?? '').matchAll(
						/<tr>([\s\S]*?)<\/tr>/g
					)
				].map((m) => cells(m[1]))
			};
		}

		it('shows the flight costs as a table under everything else, with a row for all flights and each cabin', () => {
			const body = html([costedYear(310_000)]);
			const year = section(body, 2101);
			expect(costTable(year)).toEqual({
				heading: 'Flight costs',
				head: ['Which flights', 'PQP per $', '$ per mile', 'PQP per flight', 'Flights'],
				rows: [
					['All flights', '1.25', '$3.10', '3,900', '1 priced'],
					['First', '1.25', '$3.10', '3,900', '1 priced']
				]
			});
			// It comes last, after the tiers' detail, which is the last of each tier.
			expect(year.indexOf('<table')).toBeGreaterThan(year.lastIndexOf('<dl class="detail'));
			expect(year.lastIndexOf('</table>')).toBeGreaterThan(year.lastIndexOf('</dl>'));
			// Its columns are marked, so that the numbers are right-aligned and in tabular figures.
			expect(year).toMatch(
				/<td class="num">1\.25<\/td>\s*<td class="num">\$3\.10<\/td>\s*<td class="num">3,900<\/td>\s*<td class="end">1 priced<\/td>/
			);
		});

		it('leaves a null figure out of its cell, with no zero, dash or placeholder', () => {
			// An estimate has no PQP per dollar.
			const rows = costTable(section(html([costedYear('estimate')]), 2101))?.rows;
			expect(rows).toEqual([
				['All flights', '', '$3.90', '3,900', '1 est.'],
				['First', '', '$3.90', '3,900', '1 est.']
			]);
		});

		it('leaves out a cabin that the API does not list, and the whole table with no price at all', () => {
			const economy = costed(yearReport(2101, flights, [], Y2101, TODAY, typical), [
				costFlight(3900, 'economy', 310_000)
			]);
			expect(costTable(section(html([economy]), 2101))?.rows.map(([label]) => label)).toEqual([
				'All flights'
			]);
			for (const report of [costedYear(null), met, noThresholds, short, noPqp]) {
				const body = html([report]);
				expect(body, `${report.year}`).not.toMatch(
					/<table|costs-|Flight costs|PQP per \$|per mile/
				);
			}
		});

		it('draws the table, and each cost, only for a computer', () => {
			const body = html([costedYear(310_000)]);
			const year = section(body, 2101);
			expect(year).toMatch(/<div class="part computer-only costs">\s*<h3 id="costs-2101">/);
			// Nothing of it stands outside a part that a phone does not show.
			const rest = year
				.replace(/<div class="part computer-only costs">[\s\S]*?<\/table>\s*<\/div>/, '')
				.replace(
					/<dl class="to-book computer-only">[\s\S]*?<\/dl>\s*<\/dd>\s*<\/div>\s*<\/dl>/,
					''
				);
			expect(rest).not.toMatch(/Flight costs|per mile|PQP per \$|about|\$\d/);
		});

		it('ends each cabin’s line of the trips to book with its cost, under Fly more and under On pace', () => {
			// The history has Economy Plus at 650 PQP for $560, one flight an estimate, so 3,640 PQP of
			// trips cost $3,140. First is an estimate alone, 900 PQP for $900, so 3,550 PQP cost $3,550.
			// Polaris is 2,800 PQP for $2,190, so 3,300 PQP cost $2,590, rounded up to the next $10.
			for (const [what, report, verb] of [
				['Fly more', costedYear(310_000), 'reach'],
				['On pace', costedYear(310_000, true), 'stay']
			] as const) {
				const list = lists(section(html([report]), 2101)).find(([heading]) =>
					heading.startsWith('Book')
				);
				expect(list, what).toEqual([
					`Book 3,300 PQP more to ${verb} Safe, any one of:`,
					'Economy Plus: 7 trips, typically 520 PQP each about $3,140',
					'Premium Plus: 4 trips, typically 900 PQP each',
					'First: 5 trips, typically 710 PQP each about $3,550',
					'Polaris: 2 trips, typically 1,650 PQP each about $2,590'
				]);
			}
		});

		it('leaves the cost out of a cabin whose trips cost nothing known', () => {
			// Premium Plus has no flight in the history, so its cost is null, and has no words, no amount.
			const list = lists(section(html([costedYear(310_000)]), 2101)).find(([heading]) =>
				heading.startsWith('Book')
			)!;
			expect(list.find((row) => row.startsWith('Premium Plus'))).toBe(
				'Premium Plus: 4 trips, typically 900 PQP each'
			);
			expect(html([costedYear(310_000)])).not.toMatch(
				/about \$0|about\s*<\/span>\s*<span class="figure">\s*<\/span>/
			);
		});

		it('shows no cost under a list of trips with none, on any other page text', () => {
			expect(html([projected])).not.toMatch(/about|\$/);
		});
	});

	it('shows no badge, line, bar or placeholder for a finished year or one with no thresholds', () => {
		expect([short.pace, noThresholds.pace]).toEqual([null, null]);
		for (const report of [short, noThresholds]) {
			expect(html([report]), `${report.year}`).not.toMatch(
				/class="(?:badge|status|line|as-of|bar|pace-bar)/
			);
		}
		expect(
			[
				...section(html([short]), 2099).matchAll(/<h3>([^<]*)<\/h3>([\s\S]*?)<dl class="detail/g)
			].map((m) => [m[1], text(m[2])])
		).toEqual([
			['Silver: not met', ''],
			['Gold: not met', '']
		]);
	});

	it('shows no rate as a number, and no words about one', () => {
		for (const report of [projected, met, reached, noPqp]) {
			expect(html([report])).not.toMatch(/burndown|1\.00|1\.20/);
		}
	});

	it('marks what is for planning for a computer only: the flights, the booked parts and the detail', () => {
		const marked = (body: string) =>
			[...body.matchAll(/<(dl|div|span) class="[^"]*\bcomputer-only\b[^"]*">/g)].map((m) => {
				const rest = body.slice(m.index);
				return [m[1], text(rest.slice(0, rest.indexOf(`</${m[1]}>`)))];
			});
		expect(marked(html([booked]))).toEqual([
			['span', ', except under the heading that says without them'],
			['span', 'of which 700 is booked'],
			['span', 'of which 1 is booked'],
			['div', 'United-operated flights, Silver:'],
			['div', 'United-operated flights, Gold:'],
			[
				'dl',
				'Projected PQP Current total as of 2103-04-15: 1,500 ' +
					'Projected flight PQP with 8.0 months remaining: 534 Estimated PQP by Dec 31: 2,034'
			],
			['dl', 'PQP alone Needed: 1,000 Earned: 1,500 (150%, 500 PQP over)'],
			['span', '(150%, 500 PQP over)'],
			['dl', 'PQP alone Needed: 2,000 Earned: 1,500 (75%, 500 PQP low)'],
			['span', '(75%, 500 PQP low)'],
			[
				'div',
				'Without booked flights: 800 PQP ' +
					'Silver: not met (PQP alone short by 200; PQP with PQF: PQF short by 9) ' +
					'Gold: not met (PQP alone short by 1,200; United-operated flights short by 1)'
			]
		]);
	});

	it('names the flights, the booked parts and what is needed only inside what a computer shows', () => {
		for (const report of [booked, met, short, noThresholds, reached, noPqp, finished]) {
			const body = html([report]);
			let rest = body;
			// Every marked element, with the elements of its own kind inside it.
			for (;;) {
				const start = /<(dl|div|span) class="[^"]*\bcomputer-only\b[^"]*">/.exec(rest);
				if (start === null) break;
				let depth = 0;
				let end = -1;
				for (const tag of rest
					.slice(start.index)
					.matchAll(new RegExp(`<(/?)${start[1]}\\b[^>]*>`, 'g'))) {
					depth += tag[1] === '' ? 1 : -1;
					if (depth === 0) {
						end = start.index + tag.index + tag[0].length;
						break;
					}
				}
				expect(end).toBeGreaterThan(start.index);
				rest = rest.slice(0, start.index) + rest.slice(end);
			}
			expect(rest.length).toBeLessThan(body.length);
			expect(rest, `${report.year}`).not.toMatch(
				/United|[Ww]ithout|is booked|Needed|with PQF|Projected (?:PQP|flight|activity)|Estimated/
			);
			expect(rest).toContain('standing below.');
		}
	});

	it('shows the United-operated flights once for the year, as checks, and no line for them', () => {
		const year = section(html([met]), 2101);
		const rows = [...year.matchAll(/<div class="row" role="img" aria-label="([^"]*)">/g)];
		expect(rows.map((m) => m[1])).toEqual(['United-operated flights: 4 of 4, met']);
		expect(year.match(/<svg class="check"/g)).toHaveLength(4);
		expect(year.match(/<rect class="box filled"/g)).toHaveLength(4);
		expect(text(year).match(/United-operated/g)).toHaveLength(1);
	});

	it('draws a check for each flight needed, the first ones met, and none past the need', () => {
		const year = section(html([short]), 2099);
		// 2099 has 2 United-operated flights; Silver needs 2 and Gold 3, so each has its own row.
		const rows = [...year.matchAll(/<div class="row" role="img" aria-label="([^"]*)">/g)];
		expect(rows.map((m) => m[1])).toEqual([
			'United-operated flights, Silver: 2 of 2, met',
			'United-operated flights, Gold: 2 of 3'
		]);
		expect(year.match(/<svg class="check"/g)).toHaveLength(5);
		expect(year.match(/<rect class="box outlined"/g)).toHaveLength(1);
		expect(text(year).match(/United-operated/g)).toHaveLength(2);
	});

	it('puts the checks after the totals and before Silver, outside any definition list', () => {
		for (const report of [met, projected, finished, short, booked]) {
			const year = section(html([report]), report.year);
			const first = year.indexOf('<div class="row" role="img"');
			const before = year.slice(0, first);
			expect(text(before), `${report.year}`).toContain('Total:');
			expect(before).not.toContain('class="part');
			// A definition list takes only terms, definitions and the groups of them.
			expect(before.match(/<dl\b/g)?.length).toBe(before.match(/<\/dl>/g)?.length);
			expect(year.slice(year.indexOf('class="part')), `${report.year}`).not.toContain('role="img"');
		}
	});

	/** The labels of the year's counts, in their rows after its PQP. */
	const counts = (part: string) =>
		[...part.matchAll(/<div class="count[^"]*"><dt>([^<]*)<\/dt>/g)].map((m) => m[1]);

	it('counts the United-operated flights, once, in a year with no thresholds and so no checks', () => {
		const year = section(html([noThresholds]), 2100);
		expect(counts(year)).toEqual(['United-operated flights:']);
		expect(text(year)).toContain('United-operated flights: 1');
		expect(text(year).match(/United-operated/g)).toHaveLength(1);
	});

	it('draws every check unmet, and no count, in a year with thresholds and no flight at all', () => {
		const year = section(html([noPqp]), 2101);
		expect(noPqp.totals.all.unitedFlights).toBe(0);
		expect(counts(year)).toEqual([]);
		expect(year).toContain('aria-label="United-operated flights: 0 of 4"');
		expect(year.match(/<rect class="box outlined"/g)).toHaveLength(4);
		expect(year).not.toContain('class="box filled"');
		expect(text(year).match(/United-operated/g)).toHaveLength(1);
	});

	it('counts the flights, with no checks, in a year in which every minimum is zero', () => {
		const flown = [{ departureDate: '2101-02-05', pqp: 2750, pqf: false }];
		const year = section(html([yearReport(2101, flown, [], minimums(0, 0), TODAY)]), 2101);
		expect(counts(year)).toEqual(['United-operated flights:']);
		expect(text(year)).toContain('United-operated flights: 1');
		expect(text(year).match(/United-operated/g)).toHaveLength(1);
		expect(year).not.toContain('role="img"');
	});

	it('gives Gold’s checks alone, under its own label, when only Silver’s minimum is zero', () => {
		const year = section(html([yearReport(2101, [], [], minimums(0, 2), TODAY)]), 2101);
		expect(counts(year)).toEqual([]);
		expect(year.match(/role="img" aria-label="[^"]*"/g)).toEqual([
			'role="img" aria-label="United-operated flights, Gold: 0 of 2"'
		]);
		expect(text(year).match(/United-operated/g)).toHaveLength(1);
	});

	it('shows PQF only in a year with a combined path', () => {
		expect(counts(section(html([met]), 2101))).toEqual([]);
		expect(counts(section(html([short]), 2099))).toEqual(['PQF:']);
	});

	it('shows a short year as not met, with both paths in its detail, and PQF', () => {
		const year = section(html([short]), 2099);
		expect(lists(year)).toEqual([
			['PQP Earned/Booked', 'Flights: 500', 'Activity: 0.5', 'Total: 500.5'],
			['PQP alone', 'Needed: 1,000', 'Earned: 500.5 (50%, 499.5 PQP low)'],
			[
				'PQP with PQF',
				'Needed: 800 PQP and 10 PQF',
				'Earned: 500.5 PQP (62%, 299.5 PQP low) and 1 PQF (10%, 9 PQF low)'
			],
			['PQP alone', 'Needed: 2,000', 'Earned: 500.5 (25%, 1,499.5 PQP low)']
		]);
		expect(text(year)).toContain('PQF: 1');
		// Only the combined path's list is words, with no numbers to line up.
		expect(year.match(/<dl class="numbers words">/g)).toHaveLength(1);
	});

	it('says a year with no thresholds has none, shows its totals, and shows no tier or checks', () => {
		const year = section(html([noThresholds]), 2100);
		expect(text(year)).toContain(
			'This year has no thresholds in the thresholds file, so it has no standing.'
		);
		expect(lists(year)).toEqual([
			['PQP Earned/Booked', 'Flights: 1,234', 'Activity: 0', 'Total: 1,234']
		]);
		expect(year).not.toContain('<h3');
		expect(year).not.toContain('Silver');
		expect(year).not.toContain('Gold');
		expect(year).not.toContain('role="img"');
	});

	it('gives a year with booked flights its booked amounts and a heading without them', () => {
		const year = section(html([booked]), 2103);
		expect(lists(year)[0]).toEqual([
			'PQP Earned/Booked',
			'Flights: 1,500 of which 700 is booked',
			'Activity: 0',
			'Total: 1,500'
		]);
		// The number is apart from the words, so that it can line up with the others.
		expect(year).toMatch(
			/<span class="number">1,500<\/span>\s*<span class="computer-only">of which/
		);
		expect(text(year)).toContain('PQF: 2 of which 1 is booked');
		expect(year).toContain('<h3>Without booked flights: 800 PQP</h3>');
		expect(year.match(/Without booked flights/g)).toHaveLength(1);
		const list = /<h3>Without booked flights[^]*?<ul>([^]*?)<\/ul>/.exec(year)?.[1] ?? '';
		expect([...list.matchAll(/<li>([^<]*)<\/li>/g)].map((m) => m[1])).toEqual([
			'Silver: not met (PQP alone short by 200; PQP with PQF: PQF short by 9)',
			'Gold: not met (PQP alone short by 1,200; United-operated flights short by 1)'
		]);
		expect(year).not.toContain('<table');
	});

	it('gives a year with no booked flights no booked wording and no heading without them', () => {
		const year = text(section(html([met, short]), 2101)) + text(section(html([short]), 2099));
		// The key of a tier's bar says `Flown or booked` in every year, so it is taken out first.
		expect(year).toContain('Flown or booked: ');
		expect(year.replaceAll('Flown or booked: ', '')).not.toContain('booked');
		expect(year).not.toContain('Without booked flights');
	});

	it('shows a message, and no section and no select, when there is nothing to show', () => {
		const body = html([]);
		expect(text(body)).toContain('No flights, PQP activity or thresholds yet.');
		expect(body).not.toContain('<section');
		expect(body).not.toContain('<select');
	});

	it('has no form and no button, because it only reads, and a table only for the flight costs', () => {
		const body = html([met, noThresholds, short, booked]);
		expect(body).not.toContain('<form');
		expect(body).not.toContain('<button');
		expect(body).not.toContain('<table');
	});
});

describe('the years page on a narrow window', () => {
	const source = readFileSync(new URL('./+page.svelte', import.meta.url), 'utf8');
	const whole = /<style>([\s\S]*?)<\/style>/.exec(source)?.[1] ?? '';
	// The `.visually-hidden` rule, the live region's and the year's heading's, is left out only while
	// it takes its text out of the flow and clips it away, so that its width and nowrap cannot widen
	// the page.
	const hidden = /\.visually-hidden \{([^}]*)\}/.exec(whole);
	const clipped =
		hidden !== null &&
		/(^|;)\s*position:\s*absolute;/.test(hidden[1]) &&
		/(^|;)\s*clip-path:\s*inset\(50%\);/.test(hidden[1]);
	const style = clipped && hidden ? whole.replace(hidden[0], '') : whole;

	it('leaves out the visually hidden rule only because it is out of the flow and clipped', () => {
		expect(hidden, 'The .visually-hidden rule is missing').not.toBeNull();
		expect(clipped, 'The .visually-hidden rule is not absolute and clipped').toBe(true);
	});

	it('uses no table but the flight costs, which a phone does not show, and no fixed width', () => {
		// The one table is in a part that carries `computer-only`, which takes it out of the page under
		// 1024 pixels, so that it cannot make a phone's page scroll sideways.
		expect(source.match(/<table\b/g)).toHaveLength(1);
		expect(/<div class="part computer-only costs">[\s\S]*<table\b/.test(source)).toBe(true);
		expect(style).not.toMatch(/\bwidth:\s*\d/);
		expect(style).not.toMatch(/white-space:\s*nowrap/);
		expect(style).not.toMatch(/overflow-x:\s*(auto|scroll)/);
	});

	it('lets a long label or number wrap inside its own column', () => {
		expect(style).toMatch(/overflow-wrap:\s*anywhere/);
		expect(style).toMatch(/grid-template-columns:\s*auto auto minmax\(0, 1fr\)/);
	});
});
