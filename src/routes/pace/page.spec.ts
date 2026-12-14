import { describe, expect, it, vi } from 'vitest';
import { yearsPath } from '#lib/api.ts';
import { pacedYears } from '#lib/pace-display.ts';
import { yearReportJson } from '#lib/server/years.ts';
import { allReports, booked, dated, met, noPqp } from '#lib/years-reads.fixtures.ts';
import type { YearReport } from '#lib/year-standing.ts';
import * as page from './+page.ts';

// The load reads the years API through the `fetch` SvelteKit gives it. Which years have a pace is
// decided by `yearReport`, and the wording is checked in `pace-display.spec.ts` and
// `page-render.spec.ts`. Every year is fictional.

type Event = Parameters<typeof page.load>[0];

function answer(body: unknown, status = 200): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'content-type': 'application/json' }
	});
}

/** What the load gives for a years list that the API sends, newest year first. */
async function loadYears(reports: YearReport[]): Promise<YearReport[]> {
	const fetch = vi.fn<(path: string, init?: RequestInit) => Promise<Response>>();
	fetch.mockResolvedValue(answer(reports.map(yearReportJson)));
	const data = (await page.load({ fetch } as unknown as Event)) as { years: YearReport[] };
	expect(fetch.mock.calls.map(([path]) => path)).toEqual([yearsPath()]);
	return data.years;
}

const newestFirst = [...allReports].reverse();

describe('the pace page load', () => {
	it('is not prerendered, and exports no actions, so a POST to it is answered with 405', () => {
		expect(page.prerender).toBe(false);
		expect(Object.keys(page).sort()).toEqual(['load', 'prerender']);
		expect('actions' in page).toBe(false);
	});

	it('gives only years that have a pace, earliest first, from a list that is newest first', async () => {
		const years = await loadYears(newestFirst);
		expect(years.map((report) => report.year)).toEqual([2097, 2098, 2099, 2100]);
		expect(years.every((report) => report.pace !== null)).toBe(true);
		expect(years).toEqual([noPqp, booked, dated, met]);
	});

	it('keeps the filter and order of the server’s `listPacedYears`, whatever order the list is in', async () => {
		// `listPacedYears` is `pacedYears` of the reports `listYearReports` gives, newest first.
		expect(await loadYears(newestFirst)).toEqual(pacedYears(newestFirst));
		expect(await loadYears([...allReports])).toEqual(pacedYears(allReports));
	});

	it('gives no year when no year has a pace', async () => {
		expect(await loadYears([])).toEqual([]);
		expect(await loadYears(allReports.filter((report) => report.pace === null))).toEqual([]);
	});

	it('does not read the browser’s clock', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		try {
			vi.setSystemTime(new Date('2199-01-01T00:00:00Z'));
			const years = await loadYears(newestFirst);
			expect(years.map((report) => report.pace?.date)).toEqual(
				[noPqp, booked, dated, met].map((report) => report.pace?.date)
			);
		} finally {
			vi.useRealTimers();
		}
	});

	it('hands the page plain data, so that SvelteKit can keep it', async () => {
		const years = await loadYears(newestFirst);
		expect(JSON.parse(JSON.stringify(years))).toEqual(years);
	});

	it('fails with the read’s error when the answer is a failure, and lets it through', async () => {
		const fetch = vi.fn<(path: string, init?: RequestInit) => Promise<Response>>();
		fetch.mockResolvedValue(answer({}, 500));
		await expect(page.load({ fetch } as unknown as Event)).rejects.toMatchObject({ status: 500 });
	});
});
