// Checks /years's addresses and its Year select in WebKit: one year at a time, at `/years/<yyyy>`
// (card #160), chosen without a reload (card #128).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - It runs with the phone guard under `npm run e2e`, against `npm run dev` with the local database
//   migrated and seeded with the fictional rows of `e2e/seed.sql`, and reads no secret.
// - No test MAY depend on today's date (architect, 2026-12-14). The year shown first depends on
//   today, so the tests of it serve fictional reports, on a fixed today far in the future, in place
//   of the years API's answer, as `e2e/pace-rows.e2e.ts` does. Every other test opens `/years` at a
//   year it names: the two oldest years of the thresholds file, which `/years` always lists, or the
//   seed's year, read by `seededAddress` of scripts/page-paths.js.
// - `/years` MUST go to the address of the year of today when the page has it, and otherwise of the
//   newest, and so MUST an address whose year the page lacks, with no error. Each such move MUST
//   replace the history entry, and the page MUST read the years once, however many addresses it is at.
// - An address of the page with a `year` in its query, `/years?year=<yyyy>`, the form before card
//   #160, MUST show the `Error 404` page, answer 404 and read no years.
// - The navigation's Years link MUST be the current page at every one of these addresses.
// - A choice MUST show the chosen year's section, put its address, `/years/<yyyy>`, in
//   the address bar, leave the focus on the select and the scroll where it is, and tell a screen reader the new heading through the page's polite live
//   region. It MUST NOT reload the page, which a mark left on `window` would not survive, and MUST
//   NOT read the API, which the test counts by every request whose path starts `/api/`.
// - A reload and a return by the back button MUST show the chosen year, and the back button MUST
//   leave the page rather than step back through the years chosen.
// - The select MUST be at least 44 CSS pixels tall, and its border MUST be at least 3:1 against the
//   page (WCAG 1.4.11), in both schemes. The page MUST NOT scroll sideways at 320, 402 or 1280.
// - The closed select MUST show its whole label at 402 and 320 pixels with text up to 200% (card
//   #151). No property tells that it does: WebKit clips the label inside the select, whose
//   `scrollWidth` stays its `clientWidth` with half the label gone. So the test counts ink: how much
//   of the screen changes when the label's colour does. A plain element with the same text, width
//   and font, which clips nothing, MUST have as much, and the label less its last character MUST
//   have less by more than the measure's tolerance, or the test shows nothing.
// - Each test waits for the footer's `Latest backup:` line and for the page to be settled, as
//   `e2e/phone.e2e.ts` does, and a warm-up first builds the page's modules, as it does too.
import { expect, test, type Page, type Request } from '@playwright/test';
import { seededAddress } from '../scripts/page-paths.js';
import { QUALIFICATION_YEARS, validateQualificationYears } from '../src/lib/qualification-years.ts';
import { pageIsSettled, SCHEME_KEY, SETTLED_NAMES, type Scheme } from '../src/lib/scheme.ts';
import { yearReportJson } from '../src/lib/server/years.ts';
import { yearReport } from '../src/lib/year-standing.ts';

const FOOTER_LINE = /^Latest backup:/;

// The two oldest years of the thresholds file, which `/years` lists whatever the date.
const [OLDER, NEWER] = QUALIFICATION_YEARS.slice(0, 2).map((entry) => entry.activityYear);

// Fictional thresholds and reports for the tests of the year shown first, on a fixed today.
const TODAY = '2101-06-15';
const fictional = validateQualificationYears({
	years: [2099, 2101, 2103].map((activityYear) => ({
		activityYear,
		statusYear: activityYear + 1,
		source: 'https://example.com/fictional-thresholds',
		checked: '2099-01-01',
		tiers: {
			silver: { pqp: 6000, unitedFlights: 4 },
			gold: { pqp: 12000, unitedFlights: 4 }
		}
	}))
});
if (!fictional.ok) throw new Error(fictional.errors.join('\n'));

/** A fictional year's report on `TODAY`, with one made-up flight. */
function report(year: number) {
	const entry = fictional.ok ? fictional.years.find((each) => each.activityYear === year) : null;
	return yearReport(
		year,
		[{ departureDate: `${year}-01-05`, pqp: 100, pqf: true }],
		[],
		entry ?? null,
		TODAY
	);
}

/** Serves fictional years, newest first as the API lists them, in place of the years API's answer. */
async function serve(page: Page, years: number[]): Promise<void> {
	const body = [...years].sort((a, b) => b - a).map((year) => yearReportJson(report(year)));
	await page.route('**/api/*/years', (route) => route.fulfill({ json: body }));
}

const SCHEMES: readonly Scheme[] = ['dark', 'light'];

/** Opens a page and waits until it is settled, with its footer drawn. */
async function open(page: Page, path: string): Promise<void> {
	const response = await page.goto(path);
	expect(response?.status(), `${path} did not answer 200`).toBe(200);
	await settle(page);
}

async function settle(page: Page): Promise<void> {
	await expect(page.getByText(FOOTER_LINE)).toBeVisible();
	await page.waitForFunction(pageIsSettled, SETTLED_NAMES);
}

/** The select's options, as year and text, in the page's order. */
async function options(page: Page): Promise<{ year: number; label: string }[]> {
	return page.locator('#year-choice option').evaluateAll((all) =>
		all.map((option) => ({
			year: Number((option as HTMLOptionElement).value),
			label: (option.textContent ?? '').trim()
		}))
	);
}

/** Requires the page to show `year`'s section alone, under its heading, with it selected. */
async function expectShown(page: Page, year: number): Promise<void> {
	await expect(
		page.locator(`#year-choice option[value="${year}"]`),
		`The select has no option for ${year}`
	).toBeAttached();
	const label = (await options(page)).find((option) => option.year === year)?.label;
	expect(label, `The select has no option for ${year}`).toBeDefined();
	await expect(page.locator('section')).toHaveCount(1);
	await expect(page.locator(`section[aria-labelledby="year-${year}"] h2`)).toHaveText(label ?? '');
	await expect(page.getByLabel('Year')).toHaveValue(String(year));
}

/** Counts the API reads from now on. */
function countApiReads(page: Page): { count: () => number } {
	let reads = 0;
	page.on('request', (request: Request) => {
		if (new URL(request.url()).pathname.startsWith('/api/')) reads += 1;
	});
	return { count: () => reads };
}

/** The WCAG contrast ratio of two `rgb(...)` colours. */
function contrast(a: string, b: string): number {
	const luminance = (colour: string) => {
		const [r, g, b] = (colour.match(/[\d.]+/g) ?? []).slice(0, 3).map((part) => {
			const c = Number(part) / 255;
			return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
		});
		return 0.2126 * r + 0.7152 * g + 0.0722 * b;
	};
	const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
	return (light + 0.05) / (dark + 0.05);
}

// The warm-up, so that no test pays for the dev server's first build of the page.
test.beforeAll(async ({ browser }) => {
	test.setTimeout(150_000);
	const page = await browser.newPage();
	await page.goto('/years');
	await expect(page.getByText(FOOTER_LINE)).toBeAttached({ timeout: 60_000 });
	await page.close();
});

/** Counts the reads of the list of years, which `serve` MAY answer, from now on. */
function countYearsReads(page: Page): { count: () => number } {
	let reads = 0;
	page.on('request', (request: Request) => {
		if (/^\/api\/[^/]+\/years$/.test(new URL(request.url()).pathname)) reads += 1;
	});
	return { count: () => reads };
}

/** Requires the page to be at `path`, its query included, with Years the one current link. */
async function expectAt(page: Page, path: string): Promise<void> {
	await expect(page).toHaveURL((url) => url.pathname + url.search === path);
	await expect(page.locator('nav a[aria-current]')).toHaveText(['Years']);
}

/** Time for a read or a move that should not happen to be made. */
const QUIET_MS = 500;

test('/years goes to the address of the year of today, though a newer one exists, with one read', async ({
	page
}) => {
	await serve(page, [2099, 2101, 2103]);
	const reads = countYearsReads(page);
	await open(page, '/years');
	await expectAt(page, '/years/2101');
	expect((await options(page)).map((option) => option.year)).toEqual([2103, 2101, 2099]);
	await expectShown(page, 2101);
	await expect(page.getByRole('status')).toHaveText('');
	await page.waitForTimeout(QUIET_MS);
	expect(reads.count(), 'Reads of the years API').toBe(1);
	expect((await historyEntry(page)).shallow, 'The move was a SvelteKit navigation').toBe(true);
});

test('/years goes to the newest year when it does not have the year of today', async ({ page }) => {
	await serve(page, [2099, 2103]);
	await open(page, '/years');
	await expectAt(page, '/years/2103');
	await expectShown(page, 2103);
});

test('/years stays at its address when there is no year at all', async ({ page }) => {
	await serve(page, []);
	await open(page, '/years');
	await expect(page.getByText('No flights, PQP activity or thresholds yet.')).toBeVisible();
	await expectAt(page, '/years');
});

test('an address with a year shows that year and keeps its address, with one read', async ({
	page
}) => {
	await serve(page, [2099, 2101, 2103]);
	const reads = countYearsReads(page);
	for (const path of ['/years/2099', '/years/2103', '/years/2099?x=1']) {
		const before = reads.count();
		await open(page, path);
		await expectShown(page, Number(path.slice(7, 11)));
		await expect(page.getByRole('status')).toHaveText('');
		await page.waitForTimeout(QUIET_MS);
		await expectAt(page, path);
		expect(reads.count() - before, `Reads of the years API at ${path}`).toBe(1);
	}
	// An escaped digit is that digit.
	await open(page, '/years/%32099');
	await expectShown(page, 2099);
});

test('a year the page lacks, or anything but four digits, goes where /years goes, with no error', async ({
	page
}) => {
	await serve(page, [2099, 2101, 2103]);
	const reads = countYearsReads(page);
	const parts = ['', '1999', '2102', '99999', '02099', '2099.0', 'abcd', '%20', 'a%2Fb'];
	for (const part of parts) {
		const before = reads.count();
		await open(page, `/years/${part}`);
		await expectAt(page, '/years/2101');
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Years');
		await expectShown(page, 2101);
		expect(reads.count() - before, `Reads of the years API at /years/${part}`).toBe(1);
	}
});

test('an old address, with a year in its query, is not found and reads no years', async ({
	page
}) => {
	await serve(page, [2099, 2101, 2103]);
	const reads = countYearsReads(page);
	for (const path of [
		'/years?year=2099',
		'/years?year=2101',
		'/years?year=abcd',
		'/years?year=',
		'/years/2099?year=2103',
		'/years/2099?year=2099'
	]) {
		const response = await page.goto(path);
		expect(response?.status(), path).toBe(404);
		await settle(page);
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Error 404');
		await page.waitForTimeout(QUIET_MS);
		await expectAt(page, path);
		await expect(page.locator('#year-choice')).toHaveCount(0);
	}
	expect(reads.count(), 'Reads of the years API').toBe(0);

	// The Years link leaves the error for the year of today.
	await page.getByRole('link', { name: 'Years' }).click();
	await expectAt(page, '/years/2101');
	await expectShown(page, 2101);
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Years');
});

test('an address below a year is not found', async ({ page }) => {
	expect((await page.goto('/years/2099/extra'))?.status()).toBe(404);
	await settle(page);
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Error 404');
	await expect(page.locator('nav a[aria-current]')).toHaveCount(0);
});

test('the back button leaves the page from every address that moves, and never bounces', async ({
	page
}) => {
	await serve(page, [2099, 2101, 2103]);
	// By a full load, and by the navigation's link.
	for (const path of ['/years', '/years/2102', '/years/abcd', null]) {
		await open(page, '/pace');
		if (path === null) await page.getByRole('link', { name: 'Years' }).click();
		else await open(page, path);
		await expectAt(page, '/years/2101');
		await page.goBack();
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Pace');
		await expect(page).toHaveURL(/\/pace$/);
		await page.goForward();
		await expectAt(page, '/years/2101');
		await expectShown(page, 2101);
		await page.goBack();
		await expect(page).toHaveURL(/\/pace$/);
	}
});

test('the Years link, pressed at a year, goes to the year of today with no read and no new entry', async ({
	page
}) => {
	await serve(page, [2099, 2101, 2103]);
	await open(page, '/pace');
	const years = countYearsReads(page);
	await page.getByRole('link', { name: 'Years' }).click();
	await expectAt(page, '/years/2101');
	expect(years.count(), 'Reads of the years API').toBe(1);

	const reads = countApiReads(page);
	const length = await page.evaluate(() => history.length);
	await page.getByLabel('Year').selectOption('2099');
	await expectAt(page, '/years/2099');
	await expect(page.getByRole('status')).not.toHaveText('');
	// From another year, and then from the year of today itself.
	for (let press = 0; press < 2; press += 1) {
		await page.getByRole('link', { name: 'Years' }).click();
		await expectAt(page, '/years/2101');
		await expectShown(page, 2101);
		await expect(page.getByRole('status')).toHaveText('');
	}
	await page.waitForTimeout(QUIET_MS);
	expect(reads.count(), 'The Years link read the API').toBe(0);
	expect(await page.evaluate(() => history.length)).toBe(length);
	await page.goBack();
	await expect(page).toHaveURL(/\/pace$/);
});

test('the Years link, pressed at a year that was loaded in full, reads the years no second time', async ({
	page
}) => {
	await serve(page, [2099, 2101, 2103]);
	const reads = countYearsReads(page);
	await open(page, '/years/2099');
	await expectShown(page, 2099);
	await page.getByRole('link', { name: 'Years' }).click();
	await expectAt(page, '/years/2101');
	await expectShown(page, 2101);
	await page.waitForTimeout(QUIET_MS);
	expect(reads.count(), 'Reads of the years API').toBe(1);
});

test('a choice shows that year, keeps it in the address, and leaves the focus on the select and the scroll', async ({
	page
}) => {
	// Low enough for the page to scroll with the select in view.
	await page.setViewportSize({ width: 402, height: 400 });
	await open(page, `/years/${OLDER}`);
	await expectShown(page, OLDER);
	const select = page.getByLabel('Year');
	await select.focus();
	const scrollY = () => page.evaluate(() => window.scrollY);
	await page.evaluate(() => window.scrollTo(0, 30));
	expect(await scrollY(), 'The page did not scroll, so this shows nothing').toBe(30);
	await select.selectOption(String(NEWER));
	await expectShown(page, NEWER);
	await expectAt(page, `/years/${NEWER}`);
	await expect(select).toBeFocused();
	expect(await scrollY(), 'A choice moved the scroll').toBe(30);
});

/**
 * What SvelteKit keeps about the history entry in `history.state`: the index of the navigation it
 * belongs to, and whether it is a shallow entry, which alone carries `pageUrl`. A navigation, even
 * one that reruns no load, starts a new index or leaves an entry without `pageUrl`; a shallow
 * `replaceState` keeps the index and writes `pageUrl`.
 */
async function historyEntry(page: Page): Promise<{ navigationIndex: unknown; shallow: boolean }> {
	return page.evaluate(() => {
		const meta = (history.state as Record<string, Record<string, unknown> | undefined> | null)?.[
			'sveltekit:metadata'
		];
		return { navigationIndex: meta?.navigationIndex, shallow: typeof meta?.pageUrl === 'string' };
	});
}

test('a choice neither reloads the page, navigates, nor reads the API', async ({ page }) => {
	await open(page, `/years/${OLDER}`);
	await page.evaluate(() => {
		(window as unknown as { yearsMark: boolean }).yearsMark = true;
	});
	const before = await historyEntry(page);
	expect(before.navigationIndex, 'SvelteKit keeps no navigation index in history.state').toEqual(
		expect.any(Number)
	);
	const reads = countApiReads(page);
	for (const year of [NEWER, OLDER, NEWER]) {
		await page.getByLabel('Year').selectOption(String(year));
		await expectShown(page, year);
	}
	// Time for a read that a choice set off to be sent.
	await page.waitForTimeout(1000);
	expect(reads.count(), 'A choice of year read the API').toBe(0);
	expect(await historyEntry(page), 'A choice of year was a SvelteKit navigation').toEqual({
		navigationIndex: before.navigationIndex,
		shallow: true
	});
	expect(
		await page.evaluate(() => (window as unknown as { yearsMark?: boolean }).yearsMark),
		'A choice of year reloaded the page'
	).toBe(true);
});

test('a choice is announced: the live region says the new year’s heading', async ({ page }) => {
	await open(page, `/years/${OLDER}`);
	const status = page.getByRole('status');
	await expect(status).toHaveText('');
	await expect(status).toHaveAttribute('class', /visually-hidden/);
	await page.getByLabel('Year').selectOption(String(NEWER));
	await expectShown(page, NEWER);
	const heading = (await page.locator(`#year-${NEWER}`).textContent()) ?? '';
	expect(heading).toContain(String(NEWER));
	await expect(status).toHaveText(heading);
});

test('the address keeps the year chosen on a reload', async ({ page }) => {
	await open(page, `/years/${OLDER}`);
	await page.getByLabel('Year').selectOption(String(NEWER));
	await expectAt(page, `/years/${NEWER}`);
	await page.reload();
	await settle(page);
	await expectShown(page, NEWER);
	await expectAt(page, `/years/${NEWER}`);
});

test('the back button leaves the page, and a return to it keeps the year chosen', async ({
	page
}) => {
	// The return from another page needs the Flights link, which the header shows only from 1024
	// pixels (E1.08-T01-S01, card #189), so this test runs at a computer's width.
	await page.setViewportSize({ width: 1280, height: 900 });
	await open(page, '/pace');
	await page.getByRole('link', { name: 'Years' }).click();
	await expect(page).toHaveURL(/\/years\/\d{4}$/);
	await settle(page);
	for (const year of [OLDER, NEWER, OLDER]) {
		await page.getByLabel('Year').selectOption(String(year));
		await expectShown(page, year);
	}

	// Back leaves for /pace, rather than step back through the years chosen.
	await page.goBack();
	await expect(page).toHaveURL(/\/pace$/);
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Pace');

	// Forward, and back from another page, both return to the year chosen.
	await page.goForward();
	await expectAt(page, `/years/${OLDER}`);
	await expectShown(page, OLDER);
	await page.getByRole('link', { name: 'Flights' }).click();
	await expect(page).toHaveURL(/\/flights$/);
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Flights');
	await page.goBack();
	await expectAt(page, `/years/${OLDER}`);
	await expectShown(page, OLDER);
});

/**
 * How much ink an element's text has, in device pixels: the sum over the element's pixels of how far
 * each one changes when its text goes from the colour of its background to black. A glyph has the
 * same ink wherever it stands, and none where it is clipped, covered or not drawn.
 */
async function ink(page: Page, selector: string): Promise<number> {
	const element = page.locator(selector);
	const shot = async (color: string) => {
		await element.evaluate((each, color) => {
			const { style } = each as HTMLElement;
			style.setProperty('transition', 'none', 'important');
			style.setProperty('background', 'white', 'important');
			style.setProperty('color', color, 'important');
		}, color);
		return (await element.screenshot({ animations: 'disabled' })).toString('base64');
	};
	const shots = [await shot('white'), await shot('black')];
	return page.evaluate(async (shots) => {
		const [blank, inked] = await Promise.all(
			shots.map(async (shot) => {
				const image = new Image();
				image.src = `data:image/png;base64,${shot}`;
				await image.decode();
				const canvas = document.createElement('canvas');
				canvas.width = image.width;
				canvas.height = image.height;
				const context = canvas.getContext('2d')!;
				context.drawImage(image, 0, 0);
				return context.getImageData(0, 0, image.width, image.height).data;
			})
		);
		let sum = 0;
		for (let at = 1; at < blank.length; at += 4) sum += Math.abs(blank[at] - inked[at]) / 255;
		return sum;
	}, shots);
}

/** The ink of a text drawn whole, in the select's font and no wider than it, over the page. */
async function wholeInk(page: Page, text: string): Promise<number> {
	await page.getByLabel('Year').evaluate((select, text) => {
		const { font, letterSpacing } = getComputedStyle(select);
		const whole = document.createElement('div');
		whole.id = 'whole';
		whole.textContent = text;
		Object.assign(whole.style, { position: 'fixed', inset: '0 auto auto 0', zIndex: '1' });
		Object.assign(whole.style, { font, letterSpacing, width: `${select.clientWidth}px` });
		document.body.appendChild(whole);
	}, text);
	const sum = await ink(page, '#whole');
	await page.locator('#whole').evaluate((whole) => whole.remove());
	return sum;
}

for (const width of [402, 320]) {
	for (const percent of [100, 110, 130, 150, 200]) {
		test(`the closed select shows its whole label at ${width} pixels with ${percent}% text`, async ({
			page
		}) => {
			await page.setViewportSize({ width, height: 874 });
			await serve(page, [2099, 2101, 2103]);
			await open(page, '/years/2099');
			await page.addStyleTag({ content: `html { font-size: ${percent}%; }` });
			const label = '2100 Status (2099 Activity)';
			const select = page.getByLabel('Year');
			await expect(select.locator('option:checked')).toHaveText(label);
			expect(
				await select.evaluate((each) => parseFloat(getComputedStyle(each).fontSize)),
				'The text did not grow, so this shows nothing'
			).toBeCloseTo((16 * percent) / 100, 2);
			expect(
				await page.evaluate(() => document.documentElement.scrollWidth),
				'/years scrolls sideways'
			).toBeLessThanOrEqual(width);
			// At the usual size the select is as it was before its label could wrap: one line, 44px tall.
			if (percent === 100) {
				expect((await select.boundingBox())?.height, 'The label wraps').toBe(44);
			}

			const whole = await wholeInk(page, label);
			const short = await wholeInk(page, label.slice(0, -1));
			expect(short / whole, 'The measure misses a lost character').toBeLessThan(0.99);
			const shown = (await ink(page, '#year-choice')) / whole;
			expect(shown, 'The share of the label that the select shows').toBeGreaterThan(0.995);
			expect(shown, 'The select shows more than the label').toBeLessThan(1.005);
		});
	}
}

for (const scheme of SCHEMES) {
	test(`the select is 44px tall with a 3:1 border, and /years fits 320, 402 and 1280, in the ${scheme} scheme`, async ({
		page
	}) => {
		await page.addInitScript(
			([key, value]) => {
				localStorage.setItem(key, value);
			},
			[SCHEME_KEY, scheme] as const
		);
		for (const width of [320, 402, 1280]) {
			await page.setViewportSize({ width, height: 874 });
			// The seed's year, whose lines are the longest the seed gives.
			await open(page, seededAddress('/years'));
			await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
			const measured = await page.getByLabel('Year').evaluate((select) => {
				const style = getComputedStyle(select);
				// The colour the select sits on: its nearest ancestor with a background.
				let behind: Element | null = select.parentElement;
				let fill = '';
				while (behind && fill === '') {
					const background = getComputedStyle(behind).backgroundColor;
					if (!/^rgba\(.*,\s*0\)$/.test(background) && background !== 'transparent') {
						fill = background;
					}
					behind = behind.parentElement;
				}
				return {
					height: select.getBoundingClientRect().height,
					border: style.borderTopColor,
					borderWidth: parseFloat(style.borderTopWidth),
					fill,
					scrollWidth: document.documentElement.scrollWidth,
					viewportWidth: document.documentElement.clientWidth
				};
			});
			expect(measured.height, `The select is under 44px tall at ${width}`).toBeGreaterThanOrEqual(
				44
			);
			expect(measured.borderWidth, 'The select has no border').toBeGreaterThan(0);
			expect(measured.fill, 'Nothing behind the select has a background').not.toBe('');
			expect(
				contrast(measured.border, measured.fill),
				`The select's border ${measured.border} is under 3:1 against ${measured.fill}`
			).toBeGreaterThanOrEqual(3);
			expect(
				measured.scrollWidth,
				`/years scrolls sideways at ${width} in the ${scheme} scheme`
			).toBeLessThanOrEqual(measured.viewportWidth);
		}
	});
}
