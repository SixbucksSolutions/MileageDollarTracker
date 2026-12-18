// Checks in WebKit, with the app's own Inter file, how the import preview's tables line up their
// columns, and the minus sign of a negative number in every number column (card #130).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - The preview is of `e2e/import-tables.csv`, a fictional file beside this one, against the saved
//   rows of `SAVED_FLIGHTS` and `SAVED_ACTIVITY`, which answer the page's reads, so that the preview
//   shows every kind of table. Every row is made up: the seed's test airports and dates far in the
//   future. The import MUST NOT be saved: no test presses Save, and any request to the API but a read
//   is refused and fails the test.
// - It runs under the phone guard's configuration, `playwright.config.ts`, against `npm run dev`, at
//   402 by 874 pixels and at 1280 by 900, and reads no secret.
// - A table is found by its caption's id, and a column by its header's text. `TABLES` names every
//   header of every table with its alignment, so that a table or a column added later fails the test
//   instead of passing unchecked. No cell spans a row, so a cell is under the header at its place.
// - What a cell draws is measured, never the cell's box, as `e2e/list-tables.e2e.ts` measures it: each
//   text through a Range's rectangles, trimmed of white space, no-break spaces included, and each
//   inline-block box, which a route's codes sit in, through its own rectangle. A column's drawn
//   extent runs from the leftmost drawn content of its cells, its header's included, to the rightmost.
// - The gap between two neighbouring columns is from the right of one column's drawn extent to the
//   left of the next one's. Every gap of a table MUST be the same within a pixel, and every column
//   MUST be as wide as its drawn extent within a pixel. The one exception is a column of prose some
//   cell of which has wrapped onto a second line: a wrapped line ends short of its box, so the gap
//   after that column MAY be wider, and MUST NOT be narrower.
// - A text wraps only when it is wider on one line than `PROSE_PX`. Two descriptions of the file are
//   in narrow letters, `FITS` a little narrower than that and `WRAPS` a little wider, because a rule
//   that counts characters takes both for long texts and leaves the first one's box part empty.
// - A negative number's sign and first digit are measured in the pixels WebKit draws, because a
//   glyph's box hides the space inside it.
// - A page's first visit can wait a minute for `npm run dev` to build its modules, as
//   `e2e/phone.e2e.ts` and `e2e/list-tables.e2e.ts` allow.
import { expect, test, type ElementHandle, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

/** How long a page's first visit may take while `npm run dev` builds it, in milliseconds. */
const FIRST_VISIT_MS = 60_000;

/** How far apart two gaps, or a column and what it draws, may be, in CSS pixels. */
const GAP_PX = 1;

/** The least width a description, a reason or a Read as keeps when it wraps, 11rem, in CSS pixels. */
const PROSE_PX = 176;

/** Two descriptions of the file, in narrow letters: 31 characters in 148px, and 38 in 179px. */
const FITS = 'Fictional title bill, till fill';
const WRAPS = 'Fictional title bill, till it fills it';

/** How far a cell's content may be from where its alignment puts it, in CSS pixels. */
const PLACED_PX = 0.5;

/** How far apart two positions that line up may be, in CSS pixels. */
const SAME_PX = 0.05;

/** The minus sign that a negative number in a number column carries in place of a hyphen. */
const MINUS = '−';

test.describe.configure({ timeout: 3 * FIRST_VISIT_MS });

/** One fictional saved flight as the API sends it. */
function savedFlight(
	n: number,
	departureDate: string,
	flightNumber: number,
	origin: string,
	destination: string,
	pqp: number
) {
	return {
		id: `00000000-0000-4000-8000-0000000094${String(n).padStart(2, '0')}`,
		departureDate,
		origin,
		destination,
		airline: 'UA',
		flightNumber,
		cabin: 'economy',
		fareClass: 'Y',
		priceCents: 12345,
		currency: 'USD',
		pqp,
		pqf: false,
		flownMiles: 1000,
		estimatedPriceCents: null,
		ticketId: null
	};
}

/** One fictional saved PQP activity row as the API sends it. */
function savedActivity(n: number, activityDate: string, description: string, pqp: number) {
	return {
		id: `00000000-0000-4000-8000-0000000093${String(n).padStart(2, '0')}`,
		activityDate,
		description,
		pqp,
		pqf: 0,
		annualRecurring: false
	};
}

/** Every value is fictional. The last two match rows of the file with another PQP, one negative. */
const SAVED_FLIGHTS = [
	savedFlight(0, '2199-01-06', 97, 'GRU', 'JNB', 12),
	savedFlight(1, '2199-01-05', 7, 'CDG', 'SYD', -250),
	savedFlight(2, '2199-01-04', 9998, 'JNB', 'NRT', 1250)
];

const SAVED_ACTIVITY = [
	savedActivity(0, '2199-01-11', 'YY 9997 GRU - SYD', 1000),
	savedActivity(1, '2199-01-10', 'Fictional reversal', -60),
	savedActivity(2, '2199-01-14', WRAPS, 20)
];

/** The fictional import file. */
const FILE = readFileSync(new URL('./import-tables.csv', import.meta.url), 'utf8');

type Align = 'center' | 'end' | 'start';

const FLIGHT_COLUMNS: [string, Align][] = [
	['Line', 'end'],
	['Date', 'center'],
	['Flight', 'end'],
	['Route', 'center'],
	['PQP', 'end'],
	['PQF', 'center'],
	['Carrier in file', 'center']
];

const ACTIVITY_COLUMNS: [string, Align][] = [
	['Line', 'end'],
	['Date', 'center'],
	['Description', 'start'],
	['PQP', 'end'],
	['PQF', 'center'],
	['Read as', 'start']
];

/** Every table of the preview by its caption's id: its headers in order, with their alignment. */
const TABLES: Record<string, [string, Align][]> = {
	'new-caption': FLIGHT_COLUMNS,
	'changed-caption': [
		['Line', 'end'],
		['Date', 'center'],
		['Flight', 'end'],
		['Route', 'center'],
		['Saved PQP', 'end'],
		['Posted PQP', 'end'],
		['Saved PQF', 'center'],
		['Posted PQF', 'center'],
		['Carrier in file', 'center'],
		['Saved flight', 'start']
	],
	'duplicates-caption': [...FLIGHT_COLUMNS, ['Matches', 'start']],
	'new-activity-caption': ACTIVITY_COLUMNS,
	'duplicate-activity-caption': [...ACTIVITY_COLUMNS, ['Matches', 'start']],
	'bad-caption': [
		['Line', 'end'],
		['Reason', 'start']
	]
};

/** The columns in tabular figures: the numbers a reader compares, and the line numbers (card #122). */
const TABULAR = ['Line', 'PQP', 'Saved PQP', 'Posted PQP'];

/** Waits until the page is stable: Inter loaded and the page revealed. */
async function settle(page: Page): Promise<void> {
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

/** The requests to the API, other than reads, that each page made. Every test requires none. */
const writes = new WeakMap<Page, string[]>();

/** Answers the app's reads with fictional rows, and refuses and records any write. */
async function answer(page: Page, flights: unknown, activity: unknown): Promise<void> {
	const seen: string[] = [];
	writes.set(page, seen);
	await page.route('**/api/**', async (route) => {
		const request = route.request();
		const path = new URL(request.url()).pathname;
		if (request.method() !== 'GET') {
			seen.push(`${request.method()} ${path}`);
			await route.abort();
		} else if (path.endsWith('/flights')) await route.fulfill({ json: flights });
		else if (path.endsWith('/pqp-activity')) await route.fulfill({ json: activity });
		else await route.continue();
	});
}

test.afterEach(({ page }) => {
	expect(writes.get(page), 'The page wrote to the API').toEqual([]);
});

/** Opens /flights/import and previews `text` as an activity CSV. */
async function preview(page: Page, text = FILE): Promise<void> {
	await answer(page, SAVED_FLIGHTS, SAVED_ACTIVITY);
	await page.goto('/flights/import');
	await settle(page);
	const input = page.locator('#import-file');
	await expect(input).toBeEnabled({ timeout: FIRST_VISIT_MS });
	await input.setInputFiles({
		name: 'fictional.csv',
		mimeType: 'text/csv',
		buffer: Buffer.from(text)
	});
	// Every kind of table is shown, and no other.
	await expect(page.locator('table')).toHaveCount(Object.keys(TABLES).length, {
		timeout: FIRST_VISIT_MS
	});
}

/** One cell as drawn: its text and where its content is against its content box, in CSS pixels. */
interface Cell {
	text: string;
	start: number;
	centre: number;
	end: number;
	variant: string;
	/** Whether the cell's text is drawn on more than one line. */
	wrapped: boolean;
}

/** One column as drawn: its header's text, its content box and its drawn extent, in CSS pixels. */
interface Column {
	name: string;
	left: number;
	right: number;
	drawnLeft: number;
	drawnRight: number;
	/** Each cell's padding at its start and end, the header's included. */
	paddings: number[];
	cells: Cell[];
	/** Whether a cell draws generated content, which no Range can measure: a bad row's cross. */
	generated: boolean;
}

/** One table as drawn. */
interface Table {
	id: string;
	columns: Column[];
	/** Rows whose number of cells is not the header's. */
	uneven: number;
	/** The table's width, its scrolling box's content width and the table's width in that box. */
	width: number;
	box: number;
	scroll: number;
}

/** Measures every table of the page, as the notes at the top of this file say. */
function measure(page: Page): Promise<Table[]> {
	return page.evaluate(() => {
		/**
		 * The Range rectangles of `node`'s text from its first character that is not white space to its
		 * last. The text is split for the measurement, so that the Range holds a whole text node, which
		 * WebKit does not snap to whole pixels, and joined again.
		 */
		const textRects = (node: Text) => {
			const first = node.data.search(/\S/);
			if (first < 0) return [];
			const original = node.data;
			const tail = node.splitText(original.trimEnd().length);
			const core = first > 0 ? node.splitText(first) : node;
			const range = document.createRange();
			range.selectNodeContents(core);
			const rects = [...range.getClientRects()];
			if (core !== node) core.remove();
			tail.remove();
			node.data = original;
			return rects;
		};
		const placed = (cell: HTMLElement) => {
			const box = cell.getBoundingClientRect();
			const style = getComputedStyle(cell);
			const left = box.left + parseFloat(style.paddingLeft) + parseFloat(style.borderLeftWidth);
			const right = box.right - parseFloat(style.paddingRight) - parseFloat(style.borderRightWidth);
			const texts: Text[] = [];
			const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
			for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
				texts.push(node as Text);
			}
			const lines = texts.flatMap(textRects).filter((rect) => rect.width > 0);
			const boxes = [...cell.querySelectorAll('*')]
				.filter((element) => getComputedStyle(element).display === 'inline-block')
				.map((element) => element.getBoundingClientRect());
			const rects = [...lines, ...boxes];
			const drawnLeft = Math.min(...rects.map((rect) => rect.left));
			const drawnRight = Math.max(...rects.map((rect) => rect.right));
			const before = getComputedStyle(cell, '::before').content;
			return {
				left,
				right,
				drawnLeft,
				drawnRight,
				paddings: [parseFloat(style.paddingLeft), parseFloat(style.paddingRight)],
				generated: before !== 'none' && before !== 'normal',
				cell: {
					text: (cell.textContent ?? '').trim(),
					start: drawnLeft - left,
					centre: (drawnLeft + drawnRight) / 2 - (left + right) / 2,
					end: right - drawnRight,
					variant: style.fontVariantNumeric,
					wrapped: Math.max(...lines.map((r) => r.top)) >= Math.min(...lines.map((r) => r.bottom))
				}
			};
		};
		return [...document.querySelectorAll('table')].map((table) => {
			const headers = [...table.querySelectorAll('thead th')] as HTMLElement[];
			const rows = [...table.querySelectorAll('tbody tr')];
			const scroller = table.closest('.scroller')!;
			return {
				id: table.querySelector('caption')?.id ?? '',
				uneven: rows.filter((row) => row.children.length !== headers.length).length,
				width: table.getBoundingClientRect().width,
				box: scroller.clientWidth,
				scroll: scroller.scrollWidth,
				columns: headers.map((header, place) => {
					const cells = [header, ...rows.map((row) => row.children[place] as HTMLElement)].map(
						placed
					);
					return {
						name: (header.textContent ?? '').trim(),
						left: Math.max(...cells.map((c) => c.left)),
						right: Math.min(...cells.map((c) => c.right)),
						drawnLeft: Math.min(...cells.map((c) => c.drawnLeft)),
						drawnRight: Math.max(...cells.map((c) => c.drawnRight)),
						paddings: cells.flatMap((c) => c.paddings),
						generated: cells.some((c) => c.generated),
						cells: cells.map((c) => c.cell)
					};
				})
			};
		});
	});
}

/** Requires every table, header and cell to be aligned as `TABLES` says, in the right figures. */
function expectAligned(tables: Table[], what: string): void {
	expect(
		Object.fromEntries(tables.map((t) => [t.id, t.columns.map((c) => c.name)])),
		`${what}: The tables and their headers`
	).toEqual(
		Object.fromEntries(
			Object.entries(TABLES).map(([id, columns]) => [id, columns.map(([name]) => name)])
		)
	);
	for (const table of tables) {
		expect(table.uneven, `${what}: ${table.id} has rows with cells missing`).toBe(0);
		for (const [place, column] of table.columns.entries()) {
			const align = TABLES[table.id][place][1];
			expect(column.cells.length, `${what}: ${table.id} has no rows`).toBeGreaterThan(1);
			for (const cell of column.cells) {
				const name = `${what}: "${cell.text}" in ${column.name} of ${table.id}`;
				const off = align === 'center' ? cell.centre : align === 'end' ? cell.end : cell.start;
				expect(
					Math.abs(off),
					`${name} is not aligned ${align}: ${off.toFixed(2)}px off`
				).toBeLessThan(PLACED_PX);
				expect(cell.variant, `${name}: its figures`).toBe(
					TABULAR.includes(column.name) ? 'tabular-nums' : 'normal'
				);
			}
		}
	}
}

/** The cells of `tables` whose text is drawn on more than one line, by table and column. */
const wrappedCells = (tables: Table[]) =>
	tables.flatMap((table) =>
		table.columns.flatMap((column) =>
			column.cells
				.filter((cell) => cell.wrapped)
				.map((cell) => `${table.id}, ${column.name}: ${cell.text}`)
		)
	);

/** The cells that wrap on the phone. */
const WRAPPED = [
	'new-activity-caption, Read as: Partner flight of ZZ, not a flight operated by UA or United Express',
	`duplicate-activity-caption, Description: ${WRAPS}`,
	'duplicate-activity-caption, Read as: Partner flight of YY, not a flight operated by UA or United Express',
	'bad-caption, Reason: PQP: Enter PQP as a whole number of zero or more, such as 1250.'
];

const wrappedIn = (column: Column) => column.cells.some((cell) => cell.wrapped);

/** Requires the gaps between every table's columns to be equal, and gives the gaps compared. */
function expectEqualGaps(tables: Table[], what: string): number[] {
	const compared: number[] = [];
	for (const table of tables) {
		const gaps = table.columns.slice(1).map((after, index) => ({
			before: table.columns[index],
			after,
			gap: after.drawnLeft - table.columns[index].drawnRight
		}));
		console.log(
			`${what}: ${table.id} ${table.width.toFixed(0)}px in ${table.box}px, gaps ` +
				gaps.map((g) => g.gap.toFixed(2) + (wrappedIn(g.before) ? ' (wrapped)' : '')).join(', ')
		);
		const paddings = table.columns.flatMap((column) => column.paddings);
		expect(new Set(paddings).size, `${what}: ${table.id}'s side paddings differ`).toBe(1);
		const padding = 2 * paddings[0];
		for (const { before, after, gap } of gaps) {
			const name = `${what}: The gap between ${before.name} and ${after.name} of ${table.id}`;
			expect(gap - padding, `${name} is ${gap.toFixed(2)}px`).toBeGreaterThanOrEqual(-GAP_PX);
			if (wrappedIn(before)) continue;
			expect(gap - padding, `${name} is ${gap.toFixed(2)}px`).toBeLessThanOrEqual(GAP_PX);
			compared.push(gap);
		}
		for (const column of table.columns) {
			if (wrappedIn(column) || column.generated) continue;
			const spare = column.right - column.left - (column.drawnRight - column.drawnLeft);
			expect(
				Math.abs(spare),
				`${what}: ${column.name} of ${table.id} is ${spare.toFixed(2)}px wider than what it draws`
			).toBeLessThanOrEqual(GAP_PX);
		}
	}
	// The same gap in every table, so that they read as one design.
	expect(
		Math.max(...compared) - Math.min(...compared),
		`${what}: The gaps differ between the tables`
	).toBeLessThanOrEqual(GAP_PX);
	return compared;
}

/** Requires the page not to scroll sideways. */
async function expectNoSidewaysScroll(page: Page, what: string): Promise<void> {
	const [width, window] = await page.evaluate(() => [
		document.documentElement.scrollWidth,
		innerWidth
	]);
	expect(width, `${what}: The page scrolls sideways`).toBeLessThanOrEqual(window);
}

test('every column of every preview table is aligned, with equal gaps, at 402 and 1280', async ({
	page
}) => {
	await preview(page);
	const phone = await measure(page);
	expectAligned(phone, 'At 402 pixels');
	expectEqualGaps(phone, 'At 402 pixels');
	await expectNoSidewaysScroll(page, 'At 402 pixels');
	// Only a text wider than its line wraps, and in a table that scrolls the column is that line's
	// width. The bad rows' table is as wide as the window, and its reasons have more.
	expect(wrappedCells(phone)).toEqual(WRAPPED);
	for (const column of phone
		.filter((t) => t.scroll > t.box)
		.flatMap((t) => t.columns)
		.filter(wrappedIn)) {
		expect(
			Math.abs(column.right - column.left - PROSE_PX),
			`At 402 pixels: ${column.name} wraps at ${(column.right - column.left).toFixed(2)}px`
		).toBeLessThanOrEqual(GAP_PX);
	}
	// Each table wider than the window scrolls in its own box.
	for (const table of phone.filter((t) => t.id !== 'bad-caption')) {
		expect(table.scroll, `${table.id} does not scroll in its box`).toBeGreaterThan(table.box);
	}

	await page.setViewportSize({ width: 1280, height: 900 });
	const desktop = await measure(page);
	expectAligned(desktop, 'At 1280 pixels');
	// Nothing wraps at this width, so every gap of every table is compared.
	expect(wrappedCells(desktop)).toEqual([]);
	const gaps = expectEqualGaps(desktop, 'At 1280 pixels');
	expect(gaps).toHaveLength(Object.values(TABLES).reduce((sum, c) => sum + c.length - 1, 0));
	await expectNoSidewaysScroll(page, 'At 1280 pixels');
	for (const table of desktop) {
		expect(table.scroll, `${table.id} scrolls at 1280 pixels`).toBeLessThanOrEqual(table.box);
	}
});

test('a long description wraps in its own column, and the other gaps stay equal', async ({
	page
}) => {
	const long = `Fictional ${'purchase with a long description '.repeat(5)}for the import preview`;
	await preview(
		page,
		`${FILE}"2199-01-15","Non-Air","${long}","0.0","1.0","0.0","0.0","0.0","0.0"\n`
	);
	for (const width of [402, 1280]) {
		await page.setViewportSize({ width, height: 900 });
		const tables = await measure(page);
		expectAligned(tables, `With a long description at ${width} pixels`);
		expectEqualGaps(tables, `With a long description at ${width} pixels`);
		const activity = tables.find((t) => t.id === 'new-activity-caption')!;
		expect(wrappedIn(activity.columns.find((c) => c.name === 'Description')!)).toBe(true);
		await expectNoSidewaysScroll(page, `With a long description at ${width} pixels`);
	}
});

test('a description is read and copied once, and adds no height to its row', async ({ page }) => {
	// The page sizes the column by a second copy of the text, which MUST reach no reader. At this
	// width the column is as wide without it, so that a row's height can be compared.
	await page.setViewportSize({ width: 1280, height: 900 });
	await preview(page);
	for (const text of [FITS, WRAPS]) {
		const cell = page.getByRole('cell', { name: text, exact: true });
		await expect(cell).toHaveCount(1);
		const seen = await cell.evaluate((element) => {
			const selection = getSelection()!;
			selection.selectAllChildren(element);
			const copied = selection.toString();
			selection.removeAllRanges();
			const size = () => {
				const { width, height } = element.getBoundingClientRect();
				return [width, height];
			};
			const before = size();
			const read = (element as HTMLElement).innerText;
			const style = getComputedStyle(element, '::after');
			const copy = [style.visibility, style.height];
			element.removeAttribute('data-text');
			return { read, copied, copy, before, after: size() };
		});
		expect(seen).toMatchObject({ read: text, copied: text, copy: ['hidden', '0px'] });
		expect(seen.before).toEqual(seen.after);
	}
});

test('every route is centred on its “to”, and reads and copies as “AAA to BBB”', async ({
	page
}) => {
	await preview(page);
	const tables = await page.evaluate(() =>
		[...document.querySelectorAll('table')]
			.filter((table) => table.querySelector('td.route') !== null)
			.map((table) =>
				[...table.querySelectorAll('td.route')].map((cell) => {
					const [from, to, dest] = [...cell.children];
					/** The drawn edges of a code's text, measured in a span and put back. */
					const drawn = (box: Element) => {
						const text = box.firstChild!;
						const span = document.createElement('span');
						box.replaceChild(span, text);
						span.appendChild(text);
						const rect = span.getBoundingClientRect();
						box.replaceChild(text, span);
						return rect;
					};
					const selection = getSelection()!;
					selection.selectAllChildren(cell);
					const copied = selection.toString();
					selection.removeAllRanges();
					return {
						text: cell.textContent,
						read: (cell as HTMLElement).innerText,
						copied,
						align: getComputedStyle(cell).textAlign,
						origin: drawn(from).right,
						to: to.getBoundingClientRect().left,
						destination: drawn(dest).left,
						width: drawn(from).width
					};
				})
			)
	);
	expect(tables.map((routes) => routes.map((r) => r.text))).toEqual([
		['NRT to CDG', 'JNB to GRU'],
		['JNB to NRT', 'CDG to SYD'],
		['NRT to CDG', 'GRU to JNB']
	]);
	for (const routes of tables) {
		// The codes differ in width, so that a route with no boxes would move its “to”.
		expect(Math.abs(routes[0].width - routes[1].width)).toBeGreaterThan(SAME_PX);
		for (const route of routes) {
			expect(route.read).toBe(route.text);
			expect(route.copied).toBe(route.text);
			// The boxes fill the widest cell, so the alignment is checked by its style.
			expect(route.align, `"${route.text}"`).toBe('center');
			for (const edge of ['origin', 'to', 'destination'] as const) {
				expect(
					Math.abs(route[edge] - routes[0][edge]),
					`"${route.text}" has its ${edge} off the others'`
				).toBeLessThan(SAME_PX);
			}
		}
	}
});

/** A negative number as WebKit draws it, in CSS pixels. */
interface Drawn {
	/** The width of the sign's own ink, and the space from it to the first digit's ink. */
	sign: number;
	gap: number;
	/** A figure's width in the cell. */
	figure: number;
}

/**
 * Measures the ink of the negative number in `cell`: a screenshot of the cell, read in the page
 * through a canvas, gives the runs of pixel columns that differ from the cell's background, of which
 * the first is the sign and the second the first digit. Only the middle of the cell's height is
 * read, which holds the sign and part of every digit, and not the cell's rules.
 */
async function ink(page: Page, cell: ElementHandle<Element>): Promise<Drawn> {
	const figure = await cell.evaluate((element) => {
		const span = document.createElement('span');
		span.textContent = '0';
		element.appendChild(span);
		const { width } = span.getBoundingClientRect();
		span.remove();
		return width;
	});
	const image = (await cell.screenshot()).toString('base64');
	const runs = await page.evaluate(async (image) => {
		const picture = new Image();
		picture.src = `data:image/png;base64,${image}`;
		await picture.decode();
		const canvas = document.createElement('canvas');
		canvas.width = picture.width;
		canvas.height = picture.height;
		const context = canvas.getContext('2d')!;
		context.drawImage(picture, 0, 0);
		const top = Math.round(picture.height * 0.25);
		const height = Math.round(picture.height * 0.5);
		const { data } = context.getImageData(0, top, picture.width, height);
		const isInk = (x: number) => {
			for (let y = 0; y < height; y++) {
				const at = 4 * (y * picture.width + x);
				const apart = [0, 1, 2].map((c) => Math.abs(data[at + c] - data[4 * 3 + c]));
				if (Math.max(...apart) > 64) return true;
			}
			return false;
		};
		const found: [number, number][] = [];
		for (let x = 3; x < picture.width; x++) {
			if (!isInk(x)) continue;
			const last = found.at(-1);
			if (last !== undefined && last[1] === x) last[1] = x + 1;
			else found.push([x, x + 1]);
		}
		return found.map((run) => run.map((x) => x / devicePixelRatio));
	}, image);
	expect(runs.length, 'A sign and a digit are drawn').toBeGreaterThan(1);
	return { sign: runs[0][1] - runs[0][0], gap: runs[1][0] - runs[0][1], figure };
}

/** Every cell in a number column of the page, as text. */
const numbers = (page: Page) => page.locator('tbody :is(th, td).num').allTextContents();

/**
 * Requires the number column's cell that reads as `text`, which starts with the minus sign, to draw
 * its sign close to its first digit: the space between them MUST be narrower than a figure, narrower
 * than the space a hyphen leaves in the same cell, and at most a third of a figure, and the sign
 * wider than that hyphen. The accessible name a screen reader gets MUST be the whole text.
 */
async function expectMinus(page: Page, what: string, text: string): Promise<void> {
	const cell = page.getByRole('cell', { name: text, exact: true });
	await expect(cell, `${what} has no cell that reads ${text}`).toHaveCount(1);
	expect(await cell.evaluate((element) => getComputedStyle(element).fontVariantNumeric)).toBe(
		'tabular-nums'
	);
	const element = await cell.elementHandle();
	const minus = await ink(page, element);
	// The same cell with a hyphen, as it was drawn before, shows that the test can tell them apart.
	await element.evaluate((cell, hyphen) => (cell.textContent = hyphen), text.replace(MINUS, '-'));
	const hyphen = await ink(page, element);
	console.log(
		`${what}: ${text} has a sign of ${minus.sign.toFixed(2)}px and ${minus.gap.toFixed(2)}px after ` +
			`it; a hyphen ${hyphen.sign.toFixed(2)}px and ${hyphen.gap.toFixed(2)}px; a figure is ` +
			`${minus.figure.toFixed(2)}px`
	);
	expect(minus.gap, `${what}: The space after ${text}'s sign`).toBeLessThan(minus.figure);
	expect(minus.gap, `${what}: The space after ${text}'s sign`).toBeLessThanOrEqual(
		minus.figure / 3
	);
	expect(minus.gap, `${what}: The space after ${text}'s sign`).toBeLessThan(hyphen.gap);
	expect(minus.sign, `${what}: ${text}'s sign`).toBeGreaterThan(hyphen.sign);
}

test('a negative PQP has a true minus sign, close to its first digit, in every number column', async ({
	page
}) => {
	await preview(page);
	const shown = (await numbers(page)).filter((text) => /^\D/.test(text));
	// The saved PQP of a corrected flight, a new activity row's PQP and a duplicate's.
	expect(shown).toEqual([`${MINUS}250`, `${MINUS}1,250.5`, `${MINUS}60`]);
	for (const text of shown) await expectMinus(page, 'The import preview', text);

	for (const [path, text] of [
		['/flights', `${MINUS}250`],
		['/activity', `${MINUS}60`]
	]) {
		await page.goto(path);
		await settle(page);
		await expect(page.locator('tbody tr').first()).toBeVisible({ timeout: FIRST_VISIT_MS });
		expect((await numbers(page)).filter((t) => /^[^\d$]/.test(t))).toEqual([text]);
		await expectMinus(page, path, text);
	}
});
