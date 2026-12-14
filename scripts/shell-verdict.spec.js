import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PAGE_MARKS } from './deploy-access-verdict.js';
import { judgeShell, SEED_ONLY } from './shell-verdict.js';

// Every value here is fictional.
const SHELL = `<!doctype html><html><head><link data-sveltekit-preload-data="hover"></head><body><script>__sveltekit_abc = { base: "" };</script></body></html>`;
/** @param {string} body @param {number} [status] */
const page = (body, status = 200) => ({ path: '/years', status, body });
const seed = readFileSync(new URL('../e2e/seed.sql', import.meta.url), 'utf8');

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

	it('does not take a flight number for part of a longer number', () => {
		expect(judgeShell(page(`${SHELL}<i>19990 9990.5 99901 1,9990</i>`)).ok).toBe(true);
		expect(judgeShell(page(`${SHELL}<i>Flight 9990 to</i>`)).ok).toBe(false);
	});

	it('lists only values that the seed has, so that a change to the seed shows here', () => {
		for (const value of SEED_ONLY) {
			// The PQP total is computed from the seed's rows and written with a comma, so it is not in the file.
			if (value === '10,700.6') continue;
			expect(seed, value).toContain(value);
		}
		expect(seed).toContain('100006');
	});
});
