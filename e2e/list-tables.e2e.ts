// Checks in WebKit, with the app's own Inter file, the activity list's Year column and alignment,
// and the spacing between columns of the activity and flight lists (card #129).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - The lists' reads of the API are answered with `ACTIVITY` and `FLIGHTS`, fictional rows in two
//   years far in the future, or, with `seed`, the seeded rows of `e2e/seed.sql`. A flights read MAY
//   be given one price in euros, a made-up currency for a seeded flight. Nothing is saved.
// - It runs under the phone guard's configuration, `playwright.config.ts`, against `npm run dev`, at
//   402 by 874 pixels or at 1280 by 900, and reads no secret.
// - A column is found by its header's text, and its cells by where they are drawn: in each row, the
//   cell whose left edge is the header's, or the year's cell that spans the row. `ACTIVITY_COLUMNS`
//   names every header with its alignment, so that a column added later fails the test instead of
//   passing unchecked.
// - The gap between two neighbouring columns is from the right of one column's content box, its
//   cell less its padding, to the left of the next one's. Every gap MUST be the same within a pixel,
//   and every column but the one that takes the rest of the width MUST be as wide as its widest
//   content within a pixel, so that the spare width is not shared out among the columns. A content's
//   width is measured from a span that holds the cell's children for the measurement, because WebKit
//   snaps a range's rectangle inside a text node to whole pixels.
// - A page's first visit can wait a minute for `npm run dev` to build its modules, as
//   `e2e/phone.e2e.ts` and `e2e/flights-alignment.e2e.ts` allow.
import { expect, test, type Page } from '@playwright/test';

/** How long a page's first visit may take while `npm run dev` builds it, in milliseconds. */
const FIRST_VISIT_MS = 60_000;

/** How far apart two gaps, or a column and its widest content, may be, in CSS pixels. */
const GAP_PX = 1;

/** How far a cell's content may be from where its alignment puts it, in CSS pixels. */
const PLACED_PX = 0.5;

/**
 * How far a year may be from its cell's middle, down, in CSS pixels. The heavier rule above a later
 * year's body is shared with the row above, so it moves that year's cell box by part of its width.
 */
const MIDDLE_PX = 1.5;

test.describe.configure({ timeout: 3 * FIRST_VISIT_MS });

/** One fictional PQP activity row as the API sends it. */
function activity(n: number, activityDate: string, description: string, pqp: number, pqf = 0) {
	return {
		id: `00000000-0000-4000-8000-0000000096${String(n).padStart(2, '0')}`,
		activityDate,
		description,
		pqp,
		pqf
	};
}

/** Every value is fictional: made-up rows on dates far in the future. */
const ACTIVITY = [
	activity(0, '2199-12-30', 'Fictional card spend', 12345.5),
	activity(1, '2199-06-15', 'Fictional seat purchase', 7, 1),
	activity(2, '2199-01-02', 'Fictional starter PQP', -250),
	activity(3, '2198-11-20', 'Fictional partner flight', 1000, 1),
	activity(4, '2198-02-01', 'Fictional upgrade', 42.5)
];

/** One fictional flight as the API sends it. */
function flight(n: number, departureDate: string, priceCents: number, currency: string) {
	return {
		id: `00000000-0000-4000-8000-0000000095${String(n).padStart(2, '0')}`,
		departureDate,
		origin: n % 2 === 0 ? 'ZZA' : 'ZZB',
		destination: n % 2 === 0 ? 'ZZB' : 'ZZA',
		airline: 'UA',
		flightNumber: 9990 + n,
		cabin: 'economy',
		fareClass: 'Y',
		priceCents,
		currency,
		pqp: 10 * (n + 1),
		pqf: n % 2 === 0,
		flownMiles: 1000 * (n + 1)
	};
}

/** Every value is fictional: made-up routes on dates far in the future, one price in euros. */
const FLIGHTS = [
	flight(0, '2199-12-30', 1234567, 'USD'),
	flight(1, '2199-06-15', 500, 'USD'),
	flight(2, '2198-11-20', 123450, 'EUR'),
	flight(3, '2198-02-01', 4567, 'USD')
];

/** Every header of the activity list, with how its header and its cells are aligned. */
const ACTIVITY_COLUMNS: Record<string, 'center' | 'end' | 'start'> = {
	Year: 'center',
	Date: 'center',
	Description: 'start',
	PQP: 'end',
	PQF: 'center',
	Actions: 'start'
};

/** The header of the column that takes the rest of each list's width. */
const FILL = { '/activity': 'Description', '/flights': 'Actions' } as const;

type List = keyof typeof FILL;

/**
 * Opens `path` and waits until the page is stable: Inter loaded, the page revealed and its rows
 * drawn. Its read is answered with the fictional rows, or with `seed`, the seeded ones, and with
 * `euros`, the first seeded flight's price is in euros.
 */
async function open(
	page: Page,
	path: List,
	{ seed = false, euros = false }: { seed?: boolean; euros?: boolean } = {}
): Promise<void> {
	// A route of an earlier open would answer this one's read.
	await page.unrouteAll({ behavior: 'wait' });
	if (!seed) {
		await page.route(path === '/activity' ? '**/api/*/pqp-activity' : '**/api/*/flights', (route) =>
			route.fulfill({ json: path === '/activity' ? ACTIVITY : FLIGHTS })
		);
	} else if (euros) {
		await page.route('**/api/*/flights', async (route) => {
			const response = await route.fetch();
			const flights = (await response.json()) as { currency: string }[];
			flights[0].currency = 'EUR';
			await route.fulfill({ response, json: flights });
		});
	}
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
	if (!seed) {
		const count = path === '/activity' ? ACTIVITY.length : FLIGHTS.length;
		await expect(page.locator('tbody tr')).toHaveCount(count, { timeout: FIRST_VISIT_MS });
	} else {
		await expect(page.locator('tbody tr').first()).toBeVisible({ timeout: FIRST_VISIT_MS });
	}
}

/** One column as drawn: its header, its content box and its widest content, in CSS pixels. */
interface Column {
	name: string;
	/** The column's content box: its header cell less the cell's padding and border. */
	left: number;
	right: number;
	/** The widest content of the header or any cell under it. */
	widest: number;
	/** Each cell's padding at its start and end, the header's included. */
	paddings: number[];
	/** Rows that have no cell under the header. */
	missing: number;
	/** Each cell's text, and where its content is drawn against its content box. */
	cells: { text: string; start: number; centre: number; end: number; variant: string }[];
}

/** Measures every column of the page's table, found by its header's text. */
function measure(page: Page): Promise<Column[]> {
	return page.evaluate(() => {
		/** Where `cell`'s content is drawn, from a span that holds its children for the measurement. */
		const placed = (cell: HTMLElement) => {
			const box = cell.getBoundingClientRect();
			const style = getComputedStyle(cell);
			const left = box.left + parseFloat(style.paddingLeft) + parseFloat(style.borderLeftWidth);
			const right = box.right - parseFloat(style.paddingRight) - parseFloat(style.borderRightWidth);
			const span = document.createElement('span');
			const children = [...cell.childNodes];
			cell.appendChild(span);
			for (const child of children) span.appendChild(child);
			const drawn = span.getBoundingClientRect();
			for (const child of children) cell.appendChild(child);
			span.remove();
			return {
				text: (cell.textContent ?? '').trim(),
				width: drawn.width,
				start: drawn.left - left,
				centre: (drawn.left + drawn.right) / 2 - (left + right) / 2,
				end: right - drawn.right,
				variant: style.fontVariantNumeric,
				paddings: [parseFloat(style.paddingLeft), parseFloat(style.paddingRight)],
				left,
				right
			};
		};
		const headers = [...document.querySelectorAll('thead th')] as HTMLElement[];
		const rows = [...document.querySelectorAll('tbody tr')];
		return headers.map((header) => {
			const edge = header.getBoundingClientRect().left;
			const under = rows.map((row) => {
				const cell = [...row.children].find(
					(child) => Math.abs(child.getBoundingClientRect().left - edge) < 0.5
				);
				// A cell that spans rows is under its header in each row it spans.
				const spanning = [...row.closest('tbody')!.querySelectorAll('[rowspan]')].find(
					(child) => Math.abs(child.getBoundingClientRect().left - edge) < 0.5
				);
				return (cell ?? spanning) as HTMLElement | undefined;
			});
			const cells = [header, ...new Set(under.filter((cell) => cell !== undefined))].map(placed);
			return {
				name: (header.textContent ?? '').trim(),
				left: cells[0].left,
				right: cells[0].right,
				widest: Math.max(...cells.map((cell) => cell.width)),
				paddings: cells.flatMap((cell) => cell.paddings),
				missing: under.filter((cell) => cell === undefined).length,
				cells: cells.map(({ text, start, centre, end, variant }) => ({
					text,
					start,
					centre,
					end,
					variant
				}))
			};
		});
	});
}

/**
 * Requires the page's columns to have equal gaps between them, the same padding in every cell, and
 * every column but `fill` as wide as its widest content, and prints the gaps.
 */
async function expectEqualGaps(page: Page, what: string, fill: string): Promise<void> {
	const columns = await measure(page);
	expect(columns.map((c) => c.name)).toContain(fill);
	const gaps = columns.slice(1).map((column, index) => column.left - columns[index].right);
	console.log(
		`${what}: gaps ${gaps.map((gap) => gap.toFixed(2)).join(', ')}; spare ` +
			columns.map((c) => `${c.name} ${(c.right - c.left - c.widest).toFixed(2)}`).join(', ')
	);
	for (const [index, gap] of gaps.entries()) {
		expect(
			Math.abs(gap - gaps[0]),
			`${what}: the gap between ${columns[index].name} and ${columns[index + 1].name} is ` +
				`${gap.toFixed(2)}px, against ${gaps[0].toFixed(2)}px`
		).toBeLessThanOrEqual(GAP_PX);
	}
	const paddings = columns.flatMap((column) => column.paddings);
	expect(new Set(paddings).size, `${what}: the cells' side paddings differ`).toBe(1);
	expect(gaps[0], `${what}: no gap between columns`).toBeGreaterThan(GAP_PX);
	for (const column of columns) {
		const spare = column.right - column.left - column.widest;
		expect(spare, `${what}: ${column.name} is narrower than its content`).toBeGreaterThan(-GAP_PX);
		if (column.name !== fill) {
			expect(spare, `${what}: ${column.name} is wider than its content`).toBeLessThanOrEqual(
				GAP_PX
			);
		}
	}
}

/** The table's width, its box's, the page's and the window's, in CSS pixels. */
function widths(page: Page) {
	return page.evaluate(() => {
		const scroller = document.querySelector('.scroller')!;
		return {
			table: scroller.scrollWidth,
			box: scroller.clientWidth,
			page: document.documentElement.scrollWidth,
			window: innerWidth
		};
	});
}

test('each activity year is one cell that spans its rows, centred, off the stripes', async ({
	page
}) => {
	await open(page, '/activity');
	const years = await page.evaluate(() => {
		const page = getComputedStyle(document.body).backgroundColor;
		return [...document.querySelectorAll('tbody')].map((tbody) => {
			const rows = [...tbody.querySelectorAll('tr')];
			const cells = [...tbody.querySelectorAll('th[scope="rowgroup"]')] as HTMLElement[];
			const cell = cells[0];
			const box = cell.getBoundingClientRect();
			const span = document.createElement('span');
			const text = [...cell.childNodes].find((node) => /\d/.test(node.textContent ?? ''))!;
			cell.replaceChild(span, text);
			span.appendChild(text);
			const drawn = span.getBoundingClientRect();
			cell.replaceChild(text, span);
			return {
				cells: cells.length,
				year: cell.textContent?.trim(),
				rowSpan: (cell as HTMLTableCellElement).rowSpan,
				rows: rows.length,
				inFirstRow: cell.parentElement === rows[0],
				top: box.top - rows[0].getBoundingClientRect().top,
				bottom: box.bottom - rows.at(-1)!.getBoundingClientRect().bottom,
				across: (drawn.left + drawn.right) / 2 - (box.left + box.right) / 2,
				down: (drawn.top + drawn.bottom) / 2 - (box.top + box.bottom) / 2,
				background: getComputedStyle(cell).backgroundColor,
				page,
				rule: `${getComputedStyle(tbody).borderTopWidth} ${getComputedStyle(tbody).borderTopStyle}`,
				stripes: rows.map((row) => getComputedStyle(row).backgroundColor),
				dates: rows.map((row) => row.querySelector('th[scope="row"]')?.textContent?.trim())
			};
		});
	});
	expect(years.map((y) => y.year)).toEqual(['2199', '2198']);
	// The date keeps its full ISO 8601 form, newest first.
	expect(years.flatMap((y) => y.dates)).toEqual(ACTIVITY.map((a) => a.activityDate));
	expect(years.slice(1).map((y) => y.rule)).toEqual(['2px solid']);
	for (const y of years) {
		expect(y.cells, `${y.year} has one year cell`).toBe(1);
		expect(y.inFirstRow, `${y.year}'s cell is in its first row`).toBe(true);
		expect(y.rowSpan, `${y.year}'s cell spans its rows`).toBe(y.rows);
		expect(Math.abs(y.top), `${y.year}'s cell starts at its first row`).toBeLessThan(PLACED_PX);
		expect(Math.abs(y.bottom), `${y.year}'s cell ends at its last row`).toBeLessThan(PLACED_PX);
		expect(Math.abs(y.across), `${y.year} is centred across`).toBeLessThan(PLACED_PX);
		expect(Math.abs(y.down), `${y.year} is centred down`).toBeLessThan(MIDDLE_PX);
		expect(y.background, `${y.year}'s cell is on the page colour`).toBe(y.page);
		const plain = y.stripes[0];
		y.stripes.forEach((stripe, index) => {
			if (index % 2 === 0) expect(stripe, `${y.year} row ${index + 1} is plain`).toBe(plain);
			else expect(stripe, `${y.year} row ${index + 1} is striped`).not.toBe(plain);
		});
	}
});

test('every activity column is aligned as its header says, found by header text', async ({
	page
}) => {
	await open(page, '/activity');
	// The table is wider than the phone's window and scrolls in its own box, and the page does not.
	const size = await widths(page);
	expect(size.page, 'the page scrolls sideways').toBeLessThanOrEqual(size.window);
	expect(size.table, 'the table does not scroll in its box').toBeGreaterThan(size.box);
	const columns = await measure(page);
	expect(columns.map((c) => c.name).toSorted()).toEqual(Object.keys(ACTIVITY_COLUMNS).toSorted());
	for (const column of columns) {
		const align = ACTIVITY_COLUMNS[column.name];
		expect(column.missing, `${column.name} has rows with no cell under it`).toBe(0);
		for (const cell of column.cells.filter((c) => c.text !== '')) {
			const off = align === 'center' ? cell.centre : align === 'end' ? cell.end : cell.start;
			expect(
				Math.abs(off),
				`"${cell.text}" in ${column.name} is not aligned ${align}: ${off.toFixed(2)}px off`
			).toBeLessThan(PLACED_PX);
		}
		// PQP alone is in tabular figures (card #122): PQF is Yes or No.
		const variant = column.name === 'PQP' ? 'tabular-nums' : 'normal';
		expect(new Set(column.cells.map((c) => c.variant)), `${column.name}'s figures`).toEqual(
			new Set([variant])
		);
	}
	const text = (name: string) => columns.find((c) => c.name === name)!.cells.map((c) => c.text);
	expect(text('PQP')).toEqual(['PQP', '12,345.5', '7', '-250', '1,000', '42.5']);
	expect(text('PQF')).toEqual(['PQF', 'No', 'Yes', 'No', 'Yes', 'No']);
});

test('the gaps between columns are equal on /activity and /flights, on a phone', async ({
	page
}) => {
	for (const path of ['/activity', '/flights'] as const) {
		await open(page, path);
		await expectEqualGaps(page, `${path} at 402 pixels`, FILL[path]);
	}
	await open(page, '/activity', { seed: true });
	await expectEqualGaps(page, '/activity seeded at 402 pixels', FILL['/activity']);
});

test('at 1280 pixels the gaps are equal, and the spare width goes to one column', async ({
	page
}) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	for (const path of ['/activity', '/flights'] as const) {
		await open(page, path);
		await expectEqualGaps(page, `${path} at 1280 pixels`, FILL[path]);
		// The short fictional rows leave spare width, which the table fills, so the test sees it go to
		// the one column.
		const size = await widths(page);
		expect(size.table, `${path}: the table does not fill its box`).toBe(size.box);
		const fill = (await measure(page)).find((c) => c.name === FILL[path])!;
		expect(fill.right - fill.left - fill.widest, `${path}: no spare width`).toBeGreaterThan(GAP_PX);
	}
	// The seed's long description is wider than the window: the table scrolls in its own box.
	await open(page, '/activity', { seed: true });
	await expectEqualGaps(page, '/activity seeded at 1280 pixels', FILL['/activity']);
	const size = await widths(page);
	expect(size.page, 'the page scrolls sideways').toBeLessThanOrEqual(size.window);
	expect(size.table, 'the seeded table does not scroll in its box').toBeGreaterThan(size.box);
});

test('at 1280 pixels the seeded flights with a price in euros fit, with Actions visible', async ({
	page
}) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	await open(page, '/flights', { seed: true, euros: true });
	// The price is drawn and read in euros, so the mark after the figures is in the list.
	await expect(page.getByRole('cell', { name: / EUR$/ })).toHaveCount(1);
	await expectEqualGaps(page, '/flights seeded with euros at 1280 pixels', FILL['/flights']);
	const fit = await page.evaluate(() => {
		const scroller = document.querySelector('.scroller')!;
		const box = scroller.getBoundingClientRect();
		const header = [...document.querySelectorAll('thead th')].find(
			(th) => th.textContent?.trim() === 'Actions'
		)!;
		const left = header.getBoundingClientRect().left;
		const cells = [
			header,
			...[...document.querySelectorAll('tbody tr')].map((row) =>
				[...row.children].find(
					(child) => Math.abs(child.getBoundingClientRect().left - left) < 0.5
				)!
			)
		];
		// Every Edit and Delete icon is inside the box.
		const icons = [...document.querySelectorAll('tbody .action')];
		return {
			table: scroller.scrollWidth,
			box: scroller.clientWidth,
			page: document.documentElement.scrollWidth,
			window: innerWidth,
			rows: cells.length - 1,
			icons: icons.length,
			outside: [...cells, ...icons].filter((element) => {
				const r = element.getBoundingClientRect();
				return r.left < box.left - 0.5 || r.right > box.right + 0.5;
			}).length
		};
	});
	console.log(`At 1280 pixels with euros: table ${fit.table}px in a ${fit.box}px box`);
	expect(fit.rows, 'the seed has no flights').toBeGreaterThan(0);
	expect(fit.icons, 'each row has an Edit and a Delete icon').toBe(2 * fit.rows);
	expect(fit.page, 'the page scrolls sideways').toBeLessThanOrEqual(fit.window);
	expect(fit.table, 'the table scrolls in its box').toBeLessThanOrEqual(fit.box);
	expect(fit.outside, 'Actions cells or icons outside the box').toBe(0);
});
