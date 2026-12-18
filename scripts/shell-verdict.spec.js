import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PAGE_MARKS } from './deploy-access-verdict.js';
import { judgeShell, SEED_ONLY } from './shell-verdict.js';

// Every value here is fictional.
const SHELL = `<!doctype html><html><head><link data-sveltekit-preload-data="hover"></head><body><script>__sveltekit_abc = { base: "" };</script></body></html>`;
/** @param {string} body @param {number} [status] */
const page = (body, status = 200) => ({ path: '/years', status, body });
const seed = readFileSync(new URL('../e2e/seed.sql', import.meta.url), 'utf8');
// The ticket's rows are in their own file, which the shell check loads as well (card #184).
const ticketSeed = readFileSync(new URL('../e2e/seed-tickets.sql', import.meta.url), 'utf8');

describe('the shell check', () => {
	it('passes a page that is the shell alone', () => {
		expect(judgeShell(page(SHELL))).toEqual({ ok: true, reasons: [] });
	});

	it('uses the page marks of the deploy check, so that both stay the app’s own', () => {
		expect(PAGE_MARKS.every((mark) => SHELL.includes(mark))).toBe(true);
	});

	it.each(SEED_ONLY.map((value, index) => [index, value]))(
		'fails a page that carries seeded value number %i, so that the check can find one',
		(index, value) => {
			const verdict = judgeShell(page(`${SHELL}<p>${value}</p>`));
			expect(verdict.ok).toBe(false);
			expect(verdict.reasons).toEqual([
				`/years carries seeded value number ${index} of SEED_ONLY, so the shell has data.`
			]);
		}
	);

	it('never puts a seeded value or any text of the page in a reason', () => {
		const verdict = judgeShell(page(`${SHELL}<p>10,700.6 Fictional card spend</p>`, 500));
		expect(verdict.ok).toBe(false);
		for (const reason of verdict.reasons) {
			for (const value of SEED_ONLY) expect(reason).not.toContain(value);
			expect(reason).not.toContain('Fictional');
		}
	});

	it('fails a page that is not a 200', () => {
		expect(judgeShell(page(SHELL, 404)).reasons).toEqual(['/years answered 404, not 200.']);
	});

	it('fails a page that lacks a page mark, such as a login page', () => {
		const verdict = judgeShell(page('<html>Sign in</html>'));
		expect(verdict.reasons).toEqual(
			PAGE_MARKS.map((mark) => `/years lacks the page mark ${JSON.stringify(mark)}.`)
		);
	});

	it.each([
		'UA 9995',
		'>9995<',
		'9995;',
		'(9990)',
		'value="9990"',
		'"value":9990}',
		'"flightNumber":9995,"cabin"',
		'9995,',
		'9990,9995',
		'[9990,9995]',
		'[9990,9995,9993]',
		'Flight UA 9995.',
		'Flight 9990 to'
	])('finds the flight number in %s', (text) => {
		expect(judgeShell(page(`${SHELL}<i>${text}</i>`)).ok).toBe(false);
	});

	it.each([
		'19990',
		'99901',
		'1.9995',
		'9990.5',
		'9995,5',
		'a9990b',
		'agent-a9990b/',
		'x9995',
		'9995x'
	])('does not take %s for a flight number', (text) => {
		expect(judgeShell(page(`${SHELL}<i>${text}</i>`)).ok).toBe(true);
	});

	it('does not take a flight number for part of a path, such as a worktree named agent-a9990b', () => {
		const path =
			'<script src="/@fs/home/user/repo/.claude/worktrees/agent-a9990b/node_modules/x.js">';
		expect(judgeShell(page(`${SHELL}${path}`)).ok).toBe(true);
	});

	it('lists only values that the seed has, except the totals that its rows add up to', () => {
		const computed = new Set(['10,700.6', '10700.6', 'Safety margin: 78%']);
		for (const value of SEED_ONLY) {
			if (!computed.has(value)) expect(seed + ticketSeed, value).toContain(value);
		}
	});

	it('adds up to the PQP total that the computed values name', () => {
		// The flights' PQP is in whole PQP, and the activity rows' PQP is in tenths.
		const flights = [
			...seed.matchAll(
				/'[^']*', '\{\{YEAR\}\}-[^']*', '[A-Z]{3}', '[A-Z]{3}', '[A-Z]{2}', '[A-Z]{2}', \d+,\s*'[a-z_]+', '[A-Z]', \d+, (\d+), \d+\)/g
			)
		];
		const activity = [...seed.matchAll(/'\{\{YEAR\}\}-[^']*', '(?:[^']*)', (\d+), \d+, \d+\)/g)];
		expect(flights.length).toBe(10);
		expect(activity.length).toBe(2);
		const tenths =
			flights.reduce((sum, match) => sum + Number(match[1]) * 10, 0) +
			activity.reduce((sum, match) => sum + Number(match[1]), 0);
		expect(tenths).toBe(107006);
	});
});
