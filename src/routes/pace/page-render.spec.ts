import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import Page from './+page.svelte';
import { validateQualificationYears } from '#lib/qualification-years.ts';
import { yearReport, type YearReport } from '#lib/year-standing.ts';

// Every row and threshold is fictional: made-up flights on dates far in the future. Silver is 6,000
// PQP and Gold 12,000, each with four United-operated flights, except that Gold in 2100 needs five.

function entry(activityYear: number, goldFlights = 4) {
	return {
		activityYear,
		statusYear: activityYear + 1,
		source: 'https://example.com/fictional-thresholds',
		checked: '2097-01-01',
		tiers: {
			silver: { pqp: 6000, unitedFlights: 4 },
			gold: { pqp: 12000, unitedFlights: goldFlights }
		}
	};
}

const check = validateQualificationYears({
	years: [entry(2095), entry(2097), entry(2098), entry(2099), entry(2100, 5)]
});
if (!check.ok) throw new Error(check.errors.join('\n'));
const thresholds = (year: number) => check.years.find((each) => each.activityYear === year) ?? null;

const flight = (departureDate: string, pqp: number) => ({ departureDate, pqp, pqf: false });

// 2097 has no PQP yet, on 2097-02-01.
const noPqp: YearReport = yearReport(2097, [], [], thresholds(2097), '2097-02-01');

// 2098 has a flight booked after its today, 2098-03-03, so flights are projected from that flight on.
const booked: YearReport = yearReport(
	2098,
	[flight('2098-02-01', 1000), flight('2098-08-14', 3000)],
	[],
	thresholds(2098),
	'2098-03-03'
);

// 2099 has its only flight before its today, 2099-03-03, so flights are projected from today on.
const dated: YearReport = yearReport(
	2099,
	[flight('2099-01-20', 4000)],
	[],
	thresholds(2099),
	'2099-03-03'
);

// 2100 has met Silver, and has the PQP for Gold but one flight short.
const met: YearReport = yearReport(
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

// 2095 has thresholds but is over, so it has no pace, and 2101 has no thresholds.
const over: YearReport = yearReport(
	2095,
	[flight('2095-02-01', 100)],
	[],
	thresholds(2095),
	'2101-02-01'
);
const none: YearReport = yearReport(2101, [flight('2101-02-01', 100)], [], null, '2101-03-01');

function html(years: YearReport[]): string {
	const props = {
		data: { years, schema: { ok: true as const, version: 6 }, backup: { status: 'none' as const } },
		params: {},
		form: null
	};
	const body = render(Page, { props }).body;
	// Svelte adds a scoped-style class such as `svelte-p5gpns` to each element; drop it, so that the
	// patterns below read the markup the page wrote.
	return body.replace(/ class="svelte-[a-z0-9]+"/g, '').replace(/ svelte-[a-z0-9]+"/g, '"');
}

/** One year's section of the page. */
function sectionOf(body: string, year: number): string {
	return (
		new RegExp(`<section aria-labelledby="year-${year}">([\\s\\S]*?)</section>`).exec(body)?.[1] ??
		''
	);
}

/**
 * The text of each paragraph of one year's section, in order, exactly as its text nodes read: the
 * tags inside it, such as a tier's name in bold, and Svelte's comments removed, and nothing else
 * changed, so that a stray space fails.
 */
function paragraphs(body: string, year: number): string[] {
	return [...sectionOf(body, year).matchAll(/<p(?: class="[^"]*")?>([\s\S]*?)<\/p>/g)].map(
		(match) => match[1].replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]*>/g, '')
	);
}

/** The badges of one year's section, in order, as `class: text`. */
function badges(body: string, year: number): string[] {
	return [...sectionOf(body, year).matchAll(/<span class="badge ([a-z-]+)">([^<]*)<\/span>/g)].map(
		(match) => `${match[1]}: ${match[2]}`
	);
}

describe('the pace page', () => {
	it('lists the years in the order the load gave them, each under its heading', () => {
		const body = html([noPqp, booked, dated, met]);
		expect([...body.matchAll(/<h2 id="year-(\d+)">([^<]*)<\/h2>/g)].map((m) => m.slice(1))).toEqual(
			[
				['2097', '2098 Status (2097 Activity)'],
				['2098', '2099 Status (2098 Activity)'],
				['2099', '2100 Status (2099 Activity)'],
				['2100', '2101 Status (2100 Activity)']
			]
		);
	});

	it('shows each tier’s name, badge and line, and nothing else of a year', () => {
		const body = html([noPqp, booked, dated, met]);
		// 1,000 PQP flown in 12 months is 380 in the 139 days after August 14, and 4,380 with the 4,000 that
		// the year has: 73% of Silver's 6,000.
		expect(paragraphs(body, 2098)).toEqual([
			'Silver: Fly more',
			'Projected: 73% of required PQP',
			'Gold: Impossible'
		]);
		// 4,000 PQP, and 3,320 in the 303 days after March 3, is 7,320: 122%.
		expect(paragraphs(body, 2099)).toEqual([
			'Silver: On pace',
			'Projected safety margin: 22%',
			'Gold: Impossible'
		]);
		// Gold's PQP is reached and its flights are one short, which the page does not say. Its 12,000 PQP,
		// and 6,542 in the 199 days after June 15, is 18,542: 154%.
		expect(paragraphs(body, 2100)).toEqual([
			'Silver: Met as of 2100-04-05',
			'Safety margin: 100%',
			'Gold: On pace',
			'Projected safety margin: 54%'
		]);
		expect(paragraphs(body, 2097)).toEqual(['Silver: Fly more', 'Gold: Impossible']);
		for (const year of [2097, 2098, 2099, 2100]) {
			const words = sectionOf(body, year)
				.replace(/<!--[\s\S]*?-->|<[^>]*>/g, ' ')
				.replace(/\s+/g, ' ')
				.trim();
			const heading = `${year + 1} Status (${year} Activity)`;
			expect(words).toBe([heading, ...paragraphs(body, year)].join(' '));
		}
	});

	it('draws each tier’s badge by its state, and each tier’s name in bold', () => {
		const body = html([noPqp, booked, dated, met]);
		expect(badges(body, 2097)).toEqual(['fly-more: Fly more', 'impossible: Impossible']);
		expect(badges(body, 2098)).toEqual(['fly-more: Fly more', 'impossible: Impossible']);
		expect(badges(body, 2099)).toEqual(['on-pace: On pace', 'impossible: Impossible']);
		expect(badges(body, 2100)).toEqual(['met: Met', 'on-pace: On pace']);
		for (const year of [2097, 2098, 2099, 2100]) {
			expect(
				[...sectionOf(body, year).matchAll(/<strong[^>]*>([^<]*)<\/strong>/g)].map((m) => m[1])
			).toEqual(['Silver:', 'Gold:']);
		}
	});

	it('shows no rate, no date line and no United-operated flights', () => {
		const body = html([noPqp, booked, dated, met]);
		expect(body).not.toMatch(/burndown|As of|United|At this rate|1\.20|role="img"|<svg/);
	});

	it('gives every paragraph no space at either end and no doubled space', () => {
		const body = html([noPqp, booked, dated, met]);
		for (const year of [2097, 2098, 2099, 2100]) {
			for (const line of paragraphs(body, year)) {
				expect(line, `${year}: ${JSON.stringify(line)}`).toBe(line.trim());
				expect(line, `${year}: ${JSON.stringify(line)}`).not.toMatch(/\s{2}/);
			}
		}
	});

	it('puts each tier in its own two rows of the grid', () => {
		const body = html([noPqp, met]);
		const placed = (year: number) =>
			[...sectionOf(body, year).matchAll(/<div class="tier" style="--pace-row: ([^;]+);"/g)].map(
				(m) => m[1]
			);
		const rows = ['badge-silver-start / line-silver-end', 'badge-gold-start / line-gold-end'];
		expect(placed(2097)).toEqual(rows);
		expect(placed(2100)).toEqual(rows);
		expect(body).toMatch(
			/<div class="years" style="--pace-rows: \[heading-start\] [^"]*; --pace-span: 5;">/
		);
	});

	it('shows no year that has no pace, and says so when none has', () => {
		const body = html([]);
		expect(body).toContain('<p>No year to pace right now.</p>');
		expect(body).not.toContain('<section');
		// The load gives only years with a pace, but a page given one without shows nothing for it.
		const given = html([over, none]);
		expect(given).toContain('No year to pace right now.');
		expect(given).not.toContain('<section');
	});

	it('does not show the message beside a year', () => {
		expect(html([dated])).not.toContain('No year to pace');
	});

	it('has no form, no button and no table, because it only reads', () => {
		const body = html([noPqp, booked, dated, met]);
		expect(body).not.toContain('<form');
		expect(body).not.toContain('<button');
		expect(body).not.toContain('<table');
	});
});

describe('the pace page on a narrow window', () => {
	const source = readFileSync(new URL('./+page.svelte', import.meta.url), 'utf8');
	const style = /<style>([\s\S]*?)<\/style>/.exec(source)?.[1] ?? '';

	it('uses no table and no fixed width, so that the page never scrolls sideways', () => {
		expect(source).not.toContain('<table');
		expect(style).not.toMatch(/\bwidth:\s*\d/);
		expect(style).not.toMatch(/white-space:\s*nowrap/);
		expect(style).not.toMatch(/overflow-x:\s*(auto|scroll)/);
	});
});
