// Checks in WebKit, with the app's own Inter file, that tabular figures widen no hyphen in text and
// still line up the digits of a number column (card #122).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - With `font-variant-numeric: tabular-nums`, Inter draws its hyphen at a figure's width, wider
//   than its own, and its period, comma and colon narrower. So a hyphen in a label, in the
//   footer's backup date or in a table's date cell MUST be drawn at Inter's normal hyphen width,
//   and the digits of a number column MUST each have the same advance, so that numbers of the
//   same length line up. A flight number is a label, so its column MUST NOT be in tabular figures.
// - It runs under the phone guard's configuration, `playwright.config.ts`, against `npm run dev`,
//   with the local database migrated and seeded, and reads no secret.
// - Each width is an inline span's, because WebKit snaps a range's rectangle inside a text node to
//   whole pixels. A hyphen's drawn width is a span's that inherits its element's style. Inter's
//   normal and tabular hyphens are measured in the same element, from a span set to each, and each
//   test requires the two to differ by more than a pixel, so that a font that did not load, or a
//   change that gave the two the same width, fails instead of passing. In the same way, the digit
//   test requires Inter's proportional digits, measured in the same cell, to differ in width.
// - The import preview is of `src/routes/flights/import/fictional-activity.csv`, which is read in the
//   browser and not saved.
// - The seed has no backup, so the footer says `Latest backup: none`. The footer test answers the
//   status read with a fictional backup date, 2199-11-30, which the footer then draws. It finds the
//   line by its start and the date alone, and measures the date's first hyphen, so that a change to
//   the words after the date does not break it.
// - Each line it prints gives the widths it measured, for the card's before-and-after table.
// - A page's first visit can wait a minute for `npm run dev` to build its modules, as
//   `e2e/phone.e2e.ts` and `e2e/schemes.e2e.ts` allow.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { seededAddress } from '../scripts/page-paths.js';

// The pages are for a computer, and show a phone only a line that says so (card #190), so the tests
// run at a computer's width.
test.use({ viewport: { width: 1280, height: 900 }, isMobile: false, hasTouch: false });

/** How long a page's first visit may take while `npm run dev` builds it, in milliseconds. */
const FIRST_VISIT_MS = 60_000;

/** How far a drawn hyphen may be from Inter's normal one, in CSS pixels. */
const SAME_WIDTH_PX = 0.05;

/** How much wider Inter's tabular hyphen is than its normal one, at the least, in CSS pixels. */
const TABULAR_WIDER_PX = 1;

/** The fictional backup date the footer test gives the footer. */
const BACKUP_DATE = '2199-11-30';

test.describe.configure({ timeout: 3 * FIRST_VISIT_MS });

/** A hyphen's drawn width, and Inter's normal and tabular hyphen in the same element. */
interface Hyphen {
	drawn: number;
	normal: number;
	tabular: number;
	/** The element's computed `font-variant-numeric`. */
	variant: string;
	/** The element's computed weight, size and first family. */
	font: string;
}

/** Opens `path` and waits until the page is stable: Inter loaded and the page revealed. */
async function open(page: Page, path: string): Promise<void> {
	await page.goto(path);
	await expect(page.locator('html')).not.toHaveClass(/mdt-loading/, { timeout: FIRST_VISIT_MS });
	await expect
		.poll(
			() =>
				page.evaluate(() =>
					[...document.fonts].some(
						(face) => face.family.replace(/["']/g, '') === 'Inter' && face.status === 'loaded'
					)
				),
			{ message: 'Inter did not load', timeout: FIRST_VISIT_MS }
		)
		.toBe(true);
}

/**
 * Measures the first hyphen in `locator`'s text. Each width is an inline span's, appended to the
 * hyphen's own element and removed again: one that inherits the element's style, which is how the
 * element draws a hyphen, and one each set to normal and to tabular figures. WebKit snaps the
 * rectangle of a range inside a text node to whole pixels, so a range cannot measure one glyph.
 */
async function hyphenIn(locator: Locator): Promise<Hyphen> {
	return locator.evaluate((element) => {
		const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
		for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
			const text = node as Text;
			if (!text.data.includes('-')) continue;
			const host = text.parentElement as HTMLElement;
			const probe = (variant: string) => {
				const span = document.createElement('span');
				span.textContent = '-';
				span.style.fontVariantNumeric = variant;
				host.appendChild(span);
				const width = span.getBoundingClientRect().width;
				span.remove();
				return width;
			};
			const style = getComputedStyle(host);
			return {
				drawn: probe(''),
				normal: probe('normal'),
				tabular: probe('tabular-nums'),
				variant: style.fontVariantNumeric,
				font: `${style.fontWeight} ${style.fontSize} ${style.fontFamily.split(',')[0]}`
			};
		}
		throw new Error(`No hyphen in "${element.textContent}"`);
	});
}

/** Requires the hyphen in `locator` to be drawn at Inter's normal width, and prints the widths. */
async function expectNormalHyphen(what: string, locator: Locator): Promise<void> {
	await expect(locator, `${what} is missing`).toBeVisible({ timeout: FIRST_VISIT_MS });
	const hyphen = await hyphenIn(locator);
	console.log(
		`${what}: hyphen drawn ${hyphen.drawn.toFixed(2)}px; Inter's normal ` +
			`${hyphen.normal.toFixed(2)}px, tabular ${hyphen.tabular.toFixed(2)}px ` +
			`(${hyphen.font}, font-variant-numeric ${hyphen.variant})`
	);
	expect(hyphen.font, `${what} is not drawn in Inter`).toMatch(/ ["']?Inter["']?$/);
	expect(
		hyphen.tabular - hyphen.normal,
		`Inter's tabular hyphen in ${what} is not wider than its normal one, so this test cannot tell them apart`
	).toBeGreaterThan(TABULAR_WIDER_PX);
	expect(hyphen.variant, `${what} has tabular figures`).toBe('normal');
	expect(
		Math.abs(hyphen.drawn - hyphen.normal),
		`The hyphen in ${what} is ${hyphen.drawn.toFixed(2)}px, not Inter's normal ${hyphen.normal.toFixed(2)}px`
	).toBeLessThan(SAME_WIDTH_PX);
}

/** A number column's widths, measured as `measureColumn` says. */
interface Column {
	texts: string[];
	variants: string[];
	/** Each cell's text, drawn in place, by width. */
	widths: number[];
	/** The digits 0 to 9 as the column's first cell draws them. */
	digits: number[];
	/** Inter's proportional digits 0 to 9, in the column's first cell. */
	proportional: number[];
}

/**
 * Measures a column of `rows`, a table's body rows: `column` is its header's text, or its position
 * (from 1) in a table whose cells span no rows. A column named by its header is found by where it is
 * drawn: in each row, the cell whose left edge is the header's, so that a cell that spans rows, such
 * as /flights's Year, does not shift it (card #126). A cell's text is measured in place, by moving
 * its first text node that holds a digit into a span for the measurement and back again. The digits
 * are measured as `hyphenIn` measures a hyphen, in spans appended to the first cell.
 */
async function measureColumn(rows: Locator, column: number | string): Promise<Column> {
	return rows.evaluateAll((rows, column) => {
		const header =
			typeof column === 'string'
				? [...(rows[0].closest('table')?.querySelectorAll('thead th') ?? [])].find(
						(th) => th.textContent?.trim() === column
					)
				: undefined;
		if (typeof column === 'string' && header === undefined) throw new Error(`No ${column} column`);
		const left = header?.getBoundingClientRect().left;
		const cells = rows.map((row) => {
			const cell =
				left === undefined
					? row.children[(column as number) - 1]
					: [...row.children].find(
							(child) => Math.abs(child.getBoundingClientRect().left - left) < 0.5
						);
			if (cell === undefined) throw new Error(`A row has no cell under ${column}`);
			return cell as HTMLElement;
		});
		const widths = cells.map((cell) => {
			const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
			let text = walker.nextNode();
			while (text !== null && !/\d/.test(text.textContent ?? '')) text = walker.nextNode();
			if (text === null) return 0;
			const host = text.parentNode as Node;
			const span = document.createElement('span');
			host.replaceChild(span, text);
			span.appendChild(text);
			const width = span.getBoundingClientRect().width;
			host.replaceChild(text, span);
			return width;
		});
		const probe = (digit: string, variant: string) => {
			const span = document.createElement('span');
			span.textContent = digit;
			span.style.fontVariantNumeric = variant;
			cells[0].appendChild(span);
			const width = span.getBoundingClientRect().width;
			span.remove();
			return width;
		};
		return {
			texts: cells.map((cell) => (cell.textContent ?? '').trim()),
			variants: cells.map((cell) => getComputedStyle(cell).fontVariantNumeric),
			widths,
			digits: [...'0123456789'].map((digit) => probe(digit, '')),
			proportional: [...'0123456789'].map((digit) => probe(digit, 'normal'))
		};
	}, column);
}

/**
 * Requires column `column` of `rows`, a table's body rows, found as `measureColumn` finds it, to line up its digits, and prints them: every
 * digit the same width, so that numbers of the same length, which share their format, are drawn at
 * the same width and so line up character by character. With `pairs`, the column MUST hold two
 * numbers of the same length, so that the comparison is not empty.
 */
async function expectAlignedDigits(
	rows: Locator,
	what: string,
	column: number | string,
	pairs: boolean
): Promise<void> {
	await expect(rows.first(), `${what} has no rows`).toBeVisible({ timeout: FIRST_VISIT_MS });
	const measured = await measureColumn(rows, column);
	const spread = (values: number[]) => Math.max(...values) - Math.min(...values);
	const range = (values: number[]) =>
		`${Math.min(...values).toFixed(2)}px to ${Math.max(...values).toFixed(2)}px`;
	console.log(
		`${what}: digits ${range(measured.digits)}; Inter's proportional digits ` +
			`${range(measured.proportional)}; font-variant-numeric ${[...new Set(measured.variants)].join(', ')}`
	);
	expect(
		spread(measured.proportional),
		`Inter's proportional digits in ${what} have one width, so this test cannot tell them apart`
	).toBeGreaterThan(0.5);
	expect(new Set(measured.variants), `${what} is not in tabular figures`).toEqual(
		new Set(['tabular-nums'])
	);
	expect(spread(measured.digits), `The digits in ${what} differ in width`).toBeLessThan(0.01);
	const byLength = Map.groupBy(
		measured.widths.map((width, row) => ({ width, text: measured.texts[row] })),
		({ text }) => text.length
	);
	let compared = 0;
	for (const group of byLength.values()) {
		for (const { width, text } of group.slice(1)) {
			compared++;
			expect(
				Math.abs(width - group[0].width),
				`"${text}" and "${group[0].text}" in ${what} differ in width, so they do not line up`
			).toBeLessThan(0.01);
		}
	}
	if (pairs) {
		expect(compared, `${what} has no two numbers of the same length to compare`).toBeGreaterThan(0);
	}
}

/** Opens /flights/import and previews the repository's fictional activity CSV. */
async function previewImport(page: Page): Promise<void> {
	await open(page, '/flights/import');
	const input = page.locator('#import-file');
	await expect(input).toBeEnabled({ timeout: FIRST_VISIT_MS });
	await input.setInputFiles(
		fileURLToPath(new URL('../src/routes/flights/import/fictional-activity.csv', import.meta.url))
	);
	await expect(page.locator('#new-caption')).toBeVisible({ timeout: FIRST_VISIT_MS });
}

test('a tier’s date beside its badge draws Inter’s normal hyphen', async ({ page }) => {
	await open(page, '/pace');
	await expectNormalHyphen('A /pace met date', page.locator('.as-of').first());
	await open(page, seededAddress('/years'));
	await expectNormalHyphen('A /years met date', page.locator('.as-of').first());
});

test('the /years flights label draws Inter’s normal hyphen', async ({ page }) => {
	// The flights are shown only from 1024 CSS pixels (card #141).
	await page.setViewportSize({ width: 1280, height: 900 });
	await open(page, seededAddress('/years'));
	await expectNormalHyphen(
		'The /years flights label',
		page.locator('.label', { hasText: 'United-operated flights' }).first()
	);
});

test('the footer’s backup date draws Inter’s normal hyphen', async ({ page }) => {
	await page.route('**/api/*/status', async (route) => {
		const response = await route.fetch();
		const body = (await response.json()) as Record<string, unknown>;
		body.latestBackup = { state: 'current', takenAt: `${BACKUP_DATE}T04:05:06Z` };
		await route.fulfill({ response, json: body });
	});
	await open(page, '/pace');
	await expectNormalHyphen(
		'The footer’s backup date',
		page.locator('footer p', { hasText: `Latest backup: ${BACKUP_DATE}` })
	);
});

test('a table’s date cell draws Inter’s normal hyphen', async ({ page }) => {
	await open(page, '/flights');
	await expectNormalHyphen('A /flights date cell', page.locator('tbody th[scope="row"]').first());
	await open(page, '/activity');
	await expectNormalHyphen('An /activity date cell', page.locator('tbody th[scope="row"]').first());
});

test('a number column’s digits still line up', async ({ page }) => {
	await open(page, '/flights');
	const flights = page.locator('tbody tr');
	await expectAlignedDigits(flights, 'The /flights Price column', 'Price', true);
	await expectAlignedDigits(flights, 'The /flights PQP column', 'PQP', true);
	// A flight number is a label, which a reader does not compare down the column. Its cells are
	// found under the Flight header in every row, the rows after a year's first included.
	const flightNumbers = await flights.evaluateAll((rows) => {
		const header = [...document.querySelectorAll('thead th')].find(
			(th) => th.textContent?.trim() === 'Flight'
		)!;
		const left = header.getBoundingClientRect().left;
		return rows.map((row) => {
			const cell = [...row.children].find(
				(child) => Math.abs(child.getBoundingClientRect().left - left) < 0.5
			);
			return cell === undefined ? 'missing' : getComputedStyle(cell).fontVariantNumeric;
		});
	});
	expect(new Set(flightNumbers), 'The /flights Flight column is in tabular figures').toEqual(
		new Set(['normal'])
	);
	// The activity list's Year cell spans its rows (card #129), so PQP is found by its header.
	await open(page, '/activity');
	await expectAlignedDigits(page.locator('tbody tr'), 'The /activity PQP column', 'PQP', false);
});

test('the import preview’s date cell and number columns', async ({ page }) => {
	await previewImport(page);
	const rows = page.locator('table:has(#new-caption) tbody tr');
	await expectNormalHyphen('An import preview date cell', rows.first().locator('td').first());
	await expectAlignedDigits(rows, 'The import preview’s Line column', 1, false);
	await expectAlignedDigits(rows, 'The import preview’s PQP column', 5, false);
});
