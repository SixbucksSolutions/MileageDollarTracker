import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
import Page from './+page.svelte';
import { validateQualificationYears } from '#lib/qualification-years.ts';
import { yearReport, type YearReport } from '#lib/year-standing.ts';

// Every row and threshold is fictional: made-up flights on dates far in the future.

// The address the page reads its `?year=` from, which each test sets. SvelteKit gives `page` only
// inside its own app, so the render reads this one.
const address = vi.hoisted(() => ({ url: new URL('http://localhost/years') }));
vi.mock('$app/state', () => ({
	page: {
		get url() {
			return address.url;
		},
		shallow: null,
		state: {}
	}
}));

beforeEach(() => {
	address.url = new URL('http://localhost/years');
});

/** Sets the address's `?year=`. */
function at(year: string): void {
	address.url = new URL(`http://localhost/years?year=${year}`);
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

// 2101 again with its tiers' other states: both projected, Silver met with Gold projected (`met`
// above), and both at their PQP with a flight short.
const projected: YearReport = yearReport(
	2101,
	[{ departureDate: '2101-02-05', pqp: 2750, pqf: false }],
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

/** The headings of the sections shown. */
function headings(body: string): string[][] {
	return [...body.matchAll(/<h2 id="year-(\d+)">([^<]*)<\/h2>/g)].map((m) => m.slice(1));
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

	it('shows the year that ?year= names', () => {
		at('2099');
		expect(headings(html([met, noThresholds, short]))).toEqual([
			['2099', '2100 Status (2099 Activity)']
		]);
	});

	it('falls back to the default for a year it does not have, or any other text', () => {
		for (const value of ['2102', 'abc', '']) {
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

	it('shows a met year with its totals, its verdict and its earned / needed lines', () => {
		const year = text(section(html([met]), 2101));
		expect(year).toContain('PQP from flights 7,000');
		expect(year).toContain('PQP from activity 1,234.5');
		expect(year).toContain('PQP in all 8,234.5');
		expect(year).toContain('United-operated flights 4');
		expect(year).toContain('Silver: met by PQP alone');
		expect(year).toContain('PQP alone: 8,234.5 earned / 6,000 needed (delta: +2,234.5, +37.2%)');
		expect(year).toContain('Gold: not met');
		expect(year).toContain(
			'PQP alone: 8,234.5 earned / 12,000 needed (delta: \u22123,765.5, \u221231.4%)'
		);
		expect(year).not.toContain('needed,');
	});

	/** Each tier's part of the section: its heading, then the text up to its list of lines. */
	function tiers(body: string): string[][] {
		return [...section(body, 2101).matchAll(/<h3>((?:Silver|Gold)[^<]*)<\/h3>([\s\S]*?)<ul>/g)].map(
			(m) => [m[1], text(m[2])]
		);
	}

	it('shows each tier’s badge and line under its heading, above its lines, with no name again', () => {
		expect(tiers(html([projected]))).toEqual([
			['Silver: not met', 'Fly more Projected: 100% of required PQP'],
			['Gold: not met', 'Impossible']
		]);
		expect(tiers(html([met]))).toEqual([
			['Silver: met by PQP alone', 'Met as of 2101-04-05 Safety margin: 37%'],
			['Gold: not met', 'On pace Projected safety margin: 50%']
		]);
		expect(tiers(html([reached]))).toEqual([
			['Silver: not met', 'On pace Projected safety margin: 100%'],
			['Gold: not met', 'On pace Projected safety margin: 0%']
		]);
		expect(tiers(html([noPqp]))).toEqual([
			['Silver: not met', 'Fly more'],
			['Gold: not met', 'Impossible']
		]);
	});

	it('shows no badge, line or placeholder for a finished year or one with no thresholds', () => {
		expect([short.pace, noThresholds.pace]).toEqual([null, null]);
		for (const report of [short, noThresholds]) {
			expect(html([report]), `${report.year}`).not.toMatch(/class="(?:badge|status|line|as-of)/);
		}
		expect(
			[...section(html([short]), 2099).matchAll(/<\/h3>([\s\S]*?)<ul>/g)].map((m) => text(m[1]))
		).toEqual(['', '']);
	});

	it('shows no rate as a number, and no words about one', () => {
		for (const report of [projected, met, reached, noPqp]) {
			expect(html([report])).not.toMatch(/burndown|1\.00|1\.20/);
		}
	});

	it('marks the flights, the standing without the booked ones and the words about it for a computer only', () => {
		const marked = (body: string) =>
			[...body.matchAll(/<(dt|dd|div|span) class="[^"]*\bcomputer-only\b[^"]*">/g)].map((m) => {
				const rest = body.slice(m.index);
				return [m[1], text(rest.slice(0, rest.indexOf(`</${m[1]}>`))).slice(0, 60)];
			});
		expect(marked(html([booked]))).toEqual([
			['span', ', except under the heading that says without them'],
			['dt', 'United-operated flights'],
			['dd', '3, of which 1 is booked'],
			['div', 'United-operated flights, Silver:'],
			['div', 'Without booked flights: 800 PQP Silver: not met (PQP alone s']
		]);
	});

	it('names the United-operated flights only inside what a computer alone shows', () => {
		for (const report of [booked, met, short, noThresholds, reached, noPqp]) {
			const body = html([report]);
			let rest = body;
			// Every marked element, with the elements of its own kind inside it.
			for (;;) {
				const start = /<(dt|dd|div|span) class="[^"]*\bcomputer-only\b[^"]*">/.exec(rest);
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
			expect(rest, `${report.year}`).not.toMatch(/United|[Ww]ithout/);
			expect(rest).toContain('standing below.');
		}
	});

	it('shows the United-operated flights once for the year, as checks, and no line for them', () => {
		const year = section(html([met]), 2101);
		const rows = [...year.matchAll(/<div class="row" role="img" aria-label="([^"]*)">/g)];
		expect(rows.map((m) => m[1])).toEqual(['United-operated flights: 4 of 4, met']);
		expect(year.match(/<svg class="check"/g)).toHaveLength(4);
		expect(year.match(/<rect class="box filled"/g)).toHaveLength(4);
		expect(text(year)).not.toContain('United-operated flights: 4 needed');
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
	});

	it('leaves PQF out of a year with no combined path', () => {
		const dl = /<dl>([\s\S]*?)<\/dl>/.exec(section(html([met]), 2101))?.[1] ?? '';
		expect([...dl.matchAll(/<dt(?: [^>]*)?>([^<]*)<\/dt>/g)].map((m) => m[1])).toEqual([
			'PQP from flights',
			'PQP from activity',
			'PQP in all',
			'United-operated flights'
		]);
	});

	it('shows a short year as not met, with both parts of the combined line, and PQF', () => {
		const year = text(section(html([short]), 2099));
		expect(year).toContain('PQP in all 500.5');
		expect(year).toContain('PQF 1');
		expect(year).toContain('Silver: not met');
		expect(year).toContain(
			'PQP alone: 500.5 earned / 1,000 needed (delta: \u2212499.5, \u221250.0%)'
		);
		expect(year).toContain(
			'PQP with PQF: 500.5 earned / 800 PQP needed (delta: \u2212299.5, \u221237.4%); ' +
				'1 earned / 10 PQF needed (delta: \u22129, \u221290.0%)'
		);
		expect(year).toContain('Gold: not met');
	});

	it('says a year with no thresholds has none, shows its totals, and shows no tier or checks', () => {
		const year = section(html([noThresholds]), 2100);
		expect(text(year)).toContain(
			'This year has no thresholds in the thresholds file, so it has no standing.'
		);
		expect(text(year)).toContain('PQP from flights 1,234');
		expect(year).not.toContain('<h3>');
		expect(year).not.toContain('Silver');
		expect(year).not.toContain('Gold');
		expect(year).not.toContain('role="img"');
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

	it('shows a message, and no section and no select, when there is nothing to show', () => {
		const body = html([]);
		expect(text(body)).toContain('No flights, PQP activity or thresholds yet.');
		expect(body).not.toContain('<section');
		expect(body).not.toContain('<select');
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
	const whole = /<style>([\s\S]*?)<\/style>/.exec(source)?.[1] ?? '';
	// The live region's `.visually-hidden` rule is left out only while it takes its line out of the
	// flow and clips it away, so that its width and nowrap cannot widen the page.
	const hidden = /\.visually-hidden \{([^}]*)\}/.exec(whole);
	const clipped =
		hidden !== null &&
		/(^|;)\s*position:\s*absolute;/.test(hidden[1]) &&
		/(^|;)\s*clip-path:\s*inset\(50%\);/.test(hidden[1]);
	const style = clipped && hidden ? whole.replace(hidden[0], '') : whole;

	it('leaves out the live region’s rule only because it is out of the flow and clipped', () => {
		expect(hidden, 'The .visually-hidden rule is missing').not.toBeNull();
		expect(clipped, 'The .visually-hidden rule is not absolute and clipped').toBe(true);
	});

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
