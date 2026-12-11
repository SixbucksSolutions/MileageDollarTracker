import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import Page from './+page.svelte';
import { validateQualificationYears } from '#lib/qualification-years.ts';
import { yearReport, type YearReport } from '#lib/year-standing.ts';

// Every row and threshold is fictional: made-up flights on dates far in the future.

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
	[{ date: '2101-05-01', pqpTenths: 12345, pqf: 0 }],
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
	[{ date: '2099-05-01', pqpTenths: 5, pqf: 0 }],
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

/** The text of the page with its tags removed and whitespace collapsed. */
function text(body: string): string {
	return body
		.replace(/<!--[\s\S]*?-->/g, '')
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

describe('the years page', () => {
	it('lists the years in the order the load gave them, each under its heading', () => {
		const body = html([booked, met, noThresholds, short]);
		expect([...body.matchAll(/<h2 id="year-(\d+)">([^<]*)<\/h2>/g)].map((m) => m.slice(1))).toEqual(
			[
				['2103', '2103 activity, for 2104 status'],
				['2101', '2101 activity, for 2102 status'],
				['2100', '2100 activity'],
				['2099', '2099 activity, for 2100 status']
			]
		);
	});

	it('says which day counted as today, once', () => {
		const body = html([met, noThresholds, short]);
		expect(text(body)).toContain('Booked: flights dated after 2101-06-15, which is today in UTC.');
		expect(body.match(/which is today in UTC/g)).toHaveLength(1);
	});

	it('shows a met year with its totals, its verdict and its margins', () => {
		const year = text(section(html([met]), 2101));
		expect(year).toContain('PQP from flights 7,000');
		expect(year).toContain('PQP from activity 1,234.5');
		expect(year).toContain('PQP in all 8,234.5');
		expect(year).toContain('United-operated flights 4');
		expect(year).toContain('Silver: met by PQP alone');
		expect(year).toContain('PQP alone: 6,000 needed, 2,234.5 over');
		expect(year).toContain('United-operated flights: 4 needed, exactly met');
		expect(year).toContain('Gold: not met');
		expect(year).toContain('PQP alone: 12,000 needed, short by 3,765.5');
	});

	it('leaves PQF out of a year with no combined path', () => {
		const dl = /<dl>([\s\S]*?)<\/dl>/.exec(section(html([met]), 2101))?.[1] ?? '';
		expect([...dl.matchAll(/<dt>([^<]*)<\/dt>/g)].map((m) => m[1])).toEqual([
			'PQP from flights',
			'PQP from activity',
			'PQP in all',
			'United-operated flights'
		]);
	});

	it('shows a short year as not met, with the shortfall, and PQF as it has a combined path', () => {
		const year = text(section(html([short]), 2099));
		expect(year).toContain('PQP in all 500.5');
		expect(year).toContain('PQF 1');
		expect(year).toContain('Silver: not met');
		expect(year).toContain('PQP alone: 1,000 needed, short by 499.5');
		expect(year).toContain('PQP with PQF: 800 PQP, short by 299.5; 10 PQF, short by 9');
		expect(year).toContain('Gold: not met');
	});

	it('says a year with no thresholds has none, shows its totals, and shows no tier', () => {
		const year = section(html([noThresholds]), 2100);
		expect(text(year)).toContain(
			'This year has no thresholds in the thresholds file, so it has no standing.'
		);
		expect(text(year)).toContain('PQP from flights 1,234');
		expect(year).not.toContain('<h3>');
		expect(year).not.toContain('Silver');
		expect(year).not.toContain('Gold');
	});

	it('gives a year with booked flights its booked amounts and a heading without them', () => {
		const year = section(html([booked]), 2103);
		expect(text(year)).toContain('PQP from flights 1,500, of which 700 is booked');
		expect(text(year)).toContain('United-operated flights 3, of which 1 is booked');
		expect(text(year)).toContain('Silver: met by PQP alone');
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
		expect(year).not.toContain('booked');
		expect(year).not.toContain('Without booked flights');
	});

	it('shows a message and no section when there is nothing to show', () => {
		const body = html([]);
		expect(text(body)).toContain('No flights, PQP activity or thresholds yet.');
		expect(body).not.toContain('<section');
	});

	it('has no form, no button and no table, because it only reads', () => {
		const body = html([met, noThresholds, short, booked]);
		expect(body).not.toContain('<form');
		expect(body).not.toContain('<button');
		expect(body).not.toContain('<table');
	});
});

describe('the years page on a narrow window', () => {
	const source = readFileSync(new URL('./+page.svelte', import.meta.url), 'utf8');
	const style = /<style>([\s\S]*?)<\/style>/.exec(source)?.[1] ?? '';

	it('uses no table and no fixed width, so that the page never scrolls sideways', () => {
		expect(source).not.toContain('<table');
		expect(style).not.toMatch(/\bwidth:\s*\d/);
		expect(style).not.toMatch(/white-space:\s*nowrap/);
		expect(style).not.toMatch(/overflow-x:\s*(auto|scroll)/);
	});

	it('lets a long value wrap inside its own column', () => {
		expect(style).toMatch(/overflow-wrap:\s*anywhere/);
		expect(style).toMatch(/grid-template-columns:\s*max-content 1fr/);
	});
});
