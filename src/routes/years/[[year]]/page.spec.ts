import { describe, expect, it, vi } from 'vitest';
import { yearsPath } from '#lib/api.ts';
import { yearReportJson } from '#lib/server/years.ts';
import { allReports } from '#lib/years-reads.fixtures.ts';
import * as page from './+page.ts';

// The load reads the years API through the `fetch` SvelteKit gives it. Every year is fictional.

type Event = Parameters<typeof page.load>[0];

function answer(body: unknown, status = 200, type = 'application/json'): Response {
	return new Response(JSON.stringify(body), { status, headers: { 'content-type': type } });
}

/** Runs the load against a fake `fetch` that answers `response`, and returns what it was asked. */
function run(response: Response | Error) {
	const fetch = vi.fn<(path: string, init?: RequestInit) => Promise<Response>>();
	if (response instanceof Error) fetch.mockRejectedValue(response);
	else fetch.mockResolvedValue(response);
	return { fetch, result: Promise.resolve(page.load({ fetch } as unknown as Event)) };
}

const newestFirst = [...allReports].reverse();

describe('the years page load', () => {
	it('is not prerendered, and exports no actions, so a POST to it is answered with 405', () => {
		expect(page.prerender).toBe(false);
		expect(Object.keys(page).sort()).toEqual(['load', 'prerender']);
		expect('actions' in page).toBe(false);
	});

	it('reads the years collection once, with a GET that follows no redirect', async () => {
		const { fetch, result } = run(answer(newestFirst.map(yearReportJson)));
		await result;
		expect(fetch).toHaveBeenCalledTimes(1);
		const [path, init] = fetch.mock.calls[0];
		expect(path).toBe(yearsPath());
		expect(init).toMatchObject({ method: 'GET', redirect: 'manual' });
	});

	it('gives every year, newest first, with PQP as the tenths the page draws from', async () => {
		const { result } = run(answer(newestFirst.map(yearReportJson)));
		expect(await result).toEqual({ years: newestFirst });
	});

	it('gives no year for an empty list', async () => {
		const { result } = run(answer([]));
		expect(await result).toEqual({ years: [] });
	});

	it('does not read the browser’s clock', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		try {
			vi.setSystemTime(new Date('2199-01-01T00:00:00Z'));
			const { result } = run(answer(newestFirst.map(yearReportJson)));
			const { years } = (await result) as { years: { asOf: string }[] };
			expect(years.map((report) => report.asOf)).toEqual(newestFirst.map((report) => report.asOf));
		} finally {
			vi.useRealTimers();
		}
	});

	it('hands the page plain data, so that SvelteKit can keep it', async () => {
		const { result } = run(answer(newestFirst.map(yearReportJson)));
		const data = await result;
		expect(JSON.parse(JSON.stringify(data))).toEqual(data);
	});

	it('fails with the error page’s message when the read fails, and lets it through', async () => {
		const down = run(new Error('network down'));
		await expect(down.result).rejects.toMatchObject({ status: 503 });
		const refused = run(answer({}, 403, 'application/problem+json'));
		await expect(refused.result).rejects.toMatchObject({
			status: 403,
			body: { message: 'The sign-in has ended. Reload the page to sign in again.' }
		});
		const broken = run(answer({ not: 'a list' }));
		await expect(broken.result).rejects.toMatchObject({ status: 502 });
	});
});
