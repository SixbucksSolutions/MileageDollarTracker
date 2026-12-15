import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import Page from './+page.svelte';
import { RATE_NOTE } from '#lib/pace-display.ts';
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

// 2098 has a flight booked after its today, 2098-03-03, so the pace is dated by that flight.
const booked: YearReport = yearReport(
	2098,
	[flight('2098-02-01', 1000), flight('2098-08-14', 3000)],
	[],
	thresholds(2098),
	'2098-03-03'
);

// 2099 is dated today, 2099-03-03, as its only flight is before it.
const dated: YearReport = yearReport(
	2099,
	[flight('2099-01-20', 2000)],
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
 * tags inside it, such as a tier's name in bold (card #117) and the parts of its burndown rate
 * (card #137), and Svelte's comments removed, and nothing else changed, so that a stray space fails.
 */
function paragraphs(body: string, year: number): string[] {
	return [
		...sectionOf(body, year).matchAll(/<p(?: (?:style|class)="[^"]*")?>([\s\S]*?)<\/p>/g)
	].map((match) => match[1].replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]*>/g, ''));
}

/** The verdict badges of one year's section, in order, as `class: text`. */
function badges(body: string, year: number): string[] {
	return [
		...sectionOf(body, year).matchAll(/<span class="verdict ([a-z-]+)">([^<]*)<\/span>/g)
	].map((match) => `${match[1]}: ${match[2]}`);
}

/** The numbers of one year's burndown rates, in order, as `class: text`. */
function numbers(body: string, year: number): string[] {
	return [...sectionOf(body, year).matchAll(/<span class="(number[a-z ]*)">([^<]*)<\/span>/g)].map(
		(match) => `${match[1]}: ${match[2]}`
	);
}

/** The accessible text of each row of United-operated flights in one year's section, in order. */
function rows(body: string, year: number): string[] {
	return [
		...sectionOf(body, year).matchAll(/<div class="row" role="img" aria-label="([^"]*)">/g)
	].map((match) => match[1]);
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

	it('shows a pace dated by a booked flight with its date line, tiers and flights', () => {
		const body = html([booked]);
		expect(paragraphs(body, 2098)).toEqual([
			'As of your latest flight, August 14:',
			'Silver burndown rate 1.07 Behind pace: book more travel.',
			'Silver: 66% of 6,000 PQP at 62% of the year. At this rate, Silver in December.',
			'Gold burndown rate 0.53 Behind pace: book more travel.',
			'Gold: 33% of 12,000 PQP at 62% of the year. At this rate, 6,460 PQP by December 31, ' +
				'5,540 short.'
		]);
		expect(rows(body, 2098)).toEqual(['United-operated flights: 2 of 4']);
	});

	it('shows a pace dated today, with one tier on pace and one short', () => {
		const body = html([dated]);
		expect(paragraphs(body, 2099)).toEqual([
			'As of today, March 3:',
			'Silver burndown rate 1.96 On pace.',
			'Silver: 33% of 6,000 PQP at 17% of the year. At this rate, Silver in July.',
			'Gold burndown rate 0.98 Behind pace: book more travel.',
			'Gold: 16% of 12,000 PQP at 17% of the year. At this rate, 11,774 PQP by December 31, ' +
				'226 short.'
		]);
		expect(rows(body, 2099)).toEqual(['United-operated flights: 1 of 4']);
	});

	it('shows a met tier, a tier with its PQP reached, and each tier’s flights when they differ', () => {
		const body = html([met]);
		expect(paragraphs(body, 2100)).toEqual([
			'As of today, June 15:',
			'Silver: met.',
			'Gold: 12,000 PQP reached; 1 more United-operated flight needed.'
		]);
		expect(rows(body, 2100)).toEqual([
			'United-operated flights, Silver: 4 of 4, met',
			'United-operated flights, Gold: 4 of 5'
		]);
	});

	it('draws a filled check for each flight met and an outlined one for each not', () => {
		const body = html([booked, dated, met]);
		const count = (year: number, shape: string) =>
			(sectionOf(body, year).match(new RegExp(`class="box ${shape}"`, 'g')) ?? []).length;
		expect([count(2098, 'filled'), count(2098, 'outlined')]).toEqual([2, 2]);
		expect([count(2099, 'filled'), count(2099, 'outlined')]).toEqual([1, 3]);
		// Silver is four of four and Gold four of five.
		expect([count(2100, 'filled'), count(2100, 'outlined')]).toEqual([8, 1]);
	});

	it('keeps the label in front of the checks, and hides each check from a screen reader', () => {
		const section = sectionOf(html([dated]), 2099);
		expect(section).toContain('<span class="label">United-operated flights:</span>');
		const svgs = section.match(/<svg [^>]*>/g) ?? [];
		expect(svgs).toHaveLength(4);
		for (const svg of svgs) {
			expect(svg).toContain('aria-hidden="true"');
			expect(svg).toContain('focusable="false"');
		}
	});

	it('draws each verdict as a badge of its own and each tier’s name in bold', () => {
		const body = html([booked, dated, met]);
		expect(badges(body, 2098)).toEqual([
			'behind: Behind pace: book more travel.',
			'behind: Behind pace: book more travel.'
		]);
		expect(badges(body, 2099)).toEqual([
			'on-pace: On pace.',
			'behind: Behind pace: book more travel.'
		]);
		expect(badges(body, 2100)).toEqual([]);
		expect(
			[...sectionOf(body, 2100).matchAll(/<strong>([^<]*)<\/strong>/g)].map((m) => m[1])
		).toEqual(['Silver:', 'Gold:']);
	});

	it('draws Silver’s number large and Gold’s not, and no number for a tier with no rate', () => {
		const body = html([noPqp, booked, dated, met]);
		expect(numbers(body, 2097)).toEqual([]);
		expect(numbers(body, 2098)).toEqual(['number large: 1.07', 'number: 0.53']);
		expect(numbers(body, 2099)).toEqual(['number large: 1.96', 'number: 0.98']);
		expect(numbers(body, 2100)).toEqual([]);
		for (const year of [2097, 2100]) {
			expect(sectionOf(body, year)).not.toContain('burndown');
			expect(sectionOf(body, year)).not.toContain('class="rate"');
		}
	});

	it('says once, after the years, what the rate means, and only when a year shows one', () => {
		const body = html([noPqp, booked, dated, met]);
		expect(body.split(RATE_NOTE)).toHaveLength(2);
		expect(body.indexOf(RATE_NOTE)).toBeGreaterThan(body.lastIndexOf('</section>'));
		for (const years of [[], [noPqp], [met], [noPqp, met], [over, none]]) {
			const without = html(years);
			expect(without).not.toContain(RATE_NOTE);
			expect(without).not.toContain('class="note"');
		}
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

	it('puts each rate, each line and each row of flights in its tier’s row of the grid', () => {
		const body = html([noPqp, booked, met]);
		const placed = (year: number) =>
			[...sectionOf(body, year).matchAll(/style="--pace-row: ([a-z-]+);"/g)].map((m) => m[1]);
		expect(placed(2097)).toEqual(['tiers', 'flights']);
		expect(placed(2098)).toEqual([
			'rate-silver',
			'tier-silver',
			'rate-gold',
			'tier-gold',
			'flights'
		]);
		expect(placed(2100)).toEqual(['tier-silver', 'tier-gold', 'flights-silver', 'flights-gold']);
		expect(body).toMatch(
			/<div class="years" style="--pace-rows: \[heading-start\] [^"]*; --pace-span: 8;">/
		);
	});

	it('names no tier in bold in the line that says a year has no PQP', () => {
		expect(sectionOf(html([noPqp]), 2097)).not.toContain('<strong');
	});

	it('says once that a year has no PQP yet', () => {
		const body = html([noPqp]);
		expect(paragraphs(body, 2097)).toEqual(['As of today, February 1:', 'No PQP yet this year.']);
		expect(rows(body, 2097)).toEqual(['United-operated flights: 0 of 4']);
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

	it('lets a long line wrap', () => {
		expect(style).toMatch(/overflow-wrap:\s*anywhere/);
	});
});
