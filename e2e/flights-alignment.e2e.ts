// Checks in WebKit, with the app's own Inter file, how the flight list lines up its columns (card
// #126).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - The list's read of the API is answered with `FLIGHTS`, fictional flights in two years, far in
//   the future, with prices of different lengths, one in another currency, one blank, and airport
//   codes of Inter's widest and narrowest capitals. Nothing is saved.
// - It runs under the phone guard's configuration, `playwright.config.ts`, against `npm run dev`, at
//   402 by 874 pixels, and reads no secret. The table is wider than that and scrolls in its own box,
//   which the test requires, so that every column is measured where it is drawn. One test opens the
//   seeded list of `e2e/seed.sql` at 1280 pixels, where the table MUST fit its box.
// - Each position is an inline span's, because WebKit snaps a range's rectangle inside a text node to
//   whole pixels. Where the page has no span around the text measured, the test moves the text into a
//   span for the measurement and back again.
// - A column is found by its header's text, and its cells by where they are drawn: in each row, the
//   cell whose left edge is the header's. `COLUMNS` names every header with its alignment, so that a
//   column added later fails the test instead of passing unchecked.
// - The columns of card #185, PQP per $, $ per mile and Ticket, and the New ticket button MUST be drawn
//   from 1,024 pixels up and MUST NOT be drawn on a phone. At 1280 pixels, with them, the seeded
//   table MUST still fit its box with Actions visible (the tests of card #129 below), and at 1440 pixels
//   so MUST a table with a ticket. The Ticket cell reads only the ticket's number of flights, and the
//   Ticket column alone has a narrower padding (card #188), so that the seeded list, with a ticket in
//   the seed, fits at 1280 pixels (`e2e/list-tables.e2e.ts`). `COSTS`, fictional flights with an estimate and two
//   on one ticket, is served for those checks: its numbers are right-aligned in tabular figures, an
//   estimate shows `est.` in the mark after its figures and so ends where every price does, and a
//   ticket's cell links to `/tickets/<id>`.
// - A page's first visit can wait a minute for `npm run dev` to build its modules, as
//   `e2e/phone.e2e.ts` and `e2e/figures.e2e.ts` allow.
import { expect, test, type Page } from '@playwright/test';

/** How long a page's first visit may take while `npm run dev` builds it, in milliseconds. */
const FIRST_VISIT_MS = 60_000;

/** How far apart two positions that line up may be, in CSS pixels. */
const SAME_PX = 0.05;

/** How far a cell's content may be from where its alignment puts it, in CSS pixels. */
const PLACED_PX = 0.5;

/**
 * How far a year may be from its cell's middle, down, in CSS pixels. The heavier rule above a later
 * year's body is shared with the row above, so it moves that year's cell box by part of its width.
 */
const MIDDLE_PX = 1.5;

test.describe.configure({ timeout: 3 * FIRST_VISIT_MS });

/** One fictional flight as the API sends it. */
function flight(
	n: number,
	departureDate: string,
	origin: string,
	destination: string,
	priceCents: number | null,
	currency: string,
	pqp: number,
	flownMiles: number | null,
	extra: Record<string, unknown> = {}
) {
	return {
		id: `00000000-0000-4000-8000-0000000097${String(n).padStart(2, '0')}`,
		departureDate,
		origin,
		destination,
		airline: 'UA',
		flightNumber: 9990 + n,
		cabin: 'economy',
		fareClass: 'Y',
		priceCents,
		currency,
		pqp,
		pqf: n % 2 === 0,
		flownMiles,
		estimatedPriceCents: null,
		ticketId: null,
		...extra
	};
}

/** Every value is fictional: made-up routes on dates far in the future. */
const FLIGHTS = [
	flight(0, '2199-12-30', 'WWW', 'III', 1234567, 'USD', 1234, 12345),
	flight(1, '2199-06-15', 'III', 'WWW', 500, 'USD', 5, null, { cabin: 'premium_economy' }),
	flight(2, '2199-01-02', 'MMM', 'ZZA', 98765, 'USD', 40, 900),
	flight(3, '2198-11-20', 'ZZA', 'MMM', null, 'USD', 12, null, {
		flightNumber: null,
		fareClass: null,
		cabin: null
	}),
	flight(4, '2198-05-05', 'ZZB', 'ZZA', 123450, 'EUR', 300, 4321),
	flight(5, '2198-02-01', 'ZZA', 'ZZB', 4567, 'USD', 7, 77)
];

/** The text each row's Route and Price read as, in the list's order. */
const ROUTES = FLIGHTS.map((f) => `${f.origin} to ${f.destination}`);
const PRICES = ['$12,345.67', '$5.00', '$987.65', '', '1,234.50 EUR', '$45.67'];

/** Every header of the list, with how its header and its cells are aligned. */
const COLUMNS: Record<string, 'center' | 'end' | 'start'> = {
	Year: 'center',
	Date: 'center',
	Route: 'center',
	Airline: 'center',
	Flight: 'end',
	Cabin: 'center',
	'Fare class': 'center',
	Price: 'end',
	PQP: 'end',
	PQF: 'center',
	'Miles Flown': 'end',
	'PQP per $': 'end',
	'$ per mile': 'end',
	Ticket: 'start',
	Actions: 'start'
};

/** The headers that a computer's width adds (card #185), which a phone does not draw. */
const COMPUTER_ONLY = ['PQP per $', '$ per mile', 'Ticket'];

/**
 * Opens /flights and waits until the page is stable: Inter loaded and the page revealed. The list
 * is `FLIGHTS`, or with `seed`, the seeded flights of `e2e/seed.sql`.
 */
async function open(page: Page, seed = false, flights: unknown[] = FLIGHTS): Promise<void> {
	if (!seed) await page.route('**/api/*/flights', (route) => route.fulfill({ json: flights }));
	await page.goto('/flights');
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
		await expect(page.locator('tbody tr')).toHaveCount(flights.length, { timeout: FIRST_VISIT_MS });
	} else {
		await expect(page.locator('tbody tr').first()).toBeVisible({ timeout: FIRST_VISIT_MS });
	}
}

test('each year is one cell that spans its rows, centred, off the stripes', async ({ page }) => {
	await open(page);
	const years = await page.evaluate(() => {
		const page = getComputedStyle(document.body).backgroundColor;
		return [...document.querySelectorAll('tbody')].map((tbody) => {
			const rows = [...tbody.querySelectorAll('tr')];
			const cells = [...tbody.querySelectorAll('th[scope="rowgroup"]')] as HTMLElement[];
			const cell = cells[0];
			const box = cell.getBoundingClientRect();
			const style = getComputedStyle(cell);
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
				// The cell runs from its first row's top to its last row's bottom.
				top: box.top - rows[0].getBoundingClientRect().top,
				bottom: box.bottom - rows.at(-1)!.getBoundingClientRect().bottom,
				across: (drawn.left + drawn.right) / 2 - (box.left + box.right) / 2,
				down: (drawn.top + drawn.bottom) / 2 - (box.top + box.bottom) / 2,
				background: style.backgroundColor,
				page,
				// The rule above the year's body: none above the first year, which the header closes.
				rule: `${getComputedStyle(tbody).borderTopWidth} ${getComputedStyle(tbody).borderTopStyle}`,
				// Each row's background, so that the stripes are seen to alternate inside the year.
				stripes: rows.map((row) => getComputedStyle(row).backgroundColor)
			};
		});
	});
	console.log(
		years
			.map(
				(y) => `${y.year}: spans ${y.rowSpan} of ${y.rows} rows; stripes ${y.stripes.join(', ')}`
			)
			.join('\n')
	);
	expect(years.map((y) => y.year)).toEqual(['2199', '2198']);
	// A heavier rule between one year's rows and the next.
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
		// The stripes start again in each year: its first row is plain and every other row striped.
		const plain = y.stripes[0];
		y.stripes.forEach((stripe, index) => {
			if (index % 2 === 0) expect(stripe, `${y.year} row ${index + 1} is plain`).toBe(plain);
			else expect(stripe, `${y.year} row ${index + 1} is striped`).not.toBe(plain);
		});
	}
});

test('every route’s “to” starts at the same left, and the route reads “AAA to BBB”', async ({
	page
}) => {
	await open(page);
	const routes = await page.evaluate(() =>
		[...document.querySelectorAll('td.route')].map((cell) => {
			const to = cell.querySelector('.to')!;
			const selection = getSelection()!;
			selection.selectAllChildren(cell);
			const copied = selection.toString();
			selection.removeAllRanges();
			// Each code is drawn inside its box: the box is not narrower than the code's text.
			const fits = [...cell.querySelectorAll('.from, .dest')].map((box) => {
				const text = box.firstChild!;
				const span = document.createElement('span');
				box.replaceChild(span, text);
				span.appendChild(text);
				const width = span.getBoundingClientRect().width;
				box.replaceChild(text, span);
				return box.getBoundingClientRect().width - width;
			});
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
			return {
				origin: drawn(cell.querySelector('.from')!).right,
				destination: drawn(cell.querySelector('.dest')!).left,
				to: to.getBoundingClientRect().left,
				text: cell.textContent,
				read: (cell as HTMLElement).innerText,
				copied,
				fits: Math.min(...fits)
			};
		})
	);
	console.log(`Route "to" lefts: ${routes.map((r) => r.to.toFixed(2)).join(', ')}`);
	expect(routes.map((r) => r.text)).toEqual(ROUTES);
	expect(routes.map((r) => r.read)).toEqual(ROUTES);
	expect(routes.map((r) => r.copied)).toEqual(ROUTES);
	for (const route of routes) {
		expect(
			Math.abs(route.to - routes[0].to),
			`"${route.text}" has its "to" off the others' left`
		).toBeLessThan(SAME_PX);
		expect(route.fits, `"${route.text}" has a code wider than its box`).toBeGreaterThanOrEqual(0);
		expect(
			Math.abs(route.origin - routes[0].origin),
			`"${route.text}" has its origin ending off the others' right`
		).toBeLessThan(SAME_PX);
		expect(
			Math.abs(route.destination - routes[0].destination),
			`"${route.text}" has its destination starting off the others' left`
		).toBeLessThan(SAME_PX);
	}
});

test('every price’s sign and decimal point start at the same left', async ({ page }) => {
	await open(page);
	const prices = await page.evaluate(() =>
		[...document.querySelectorAll('td.price')].map((cell) => {
			/** The left of the text from `at` in `node`, measured in a span and put back. */
			const leftOf = (node: Text, at: number) => {
				const parent = node.parentNode!;
				const tail = at > 0 ? node.splitText(at) : node;
				const span = document.createElement('span');
				parent.replaceChild(span, tail);
				span.appendChild(tail);
				const left = span.getBoundingClientRect().left;
				span.replaceWith(tail);
				parent.normalize();
				return left;
			};
			const read = cell.querySelector('.visually-hidden')!;
			const parts = cell.querySelector('.parts')!;
			const text = read.textContent ?? '';
			const sign = cell.querySelector('.before')!.firstChild as Text | null;
			const figures = cell.querySelector('.figures')!.firstChild as Text | null;
			const point = figures?.data.indexOf('.') ?? -1;
			const selection = getSelection()!;
			selection.selectAllChildren(cell);
			const copied = selection.toString();
			selection.selectAllChildren(cell.parentElement!);
			const row = selection.toString();
			selection.removeAllRanges();
			// Each mark's text is no wider than its box.
			const spill = [...cell.querySelectorAll('.before, .after')].map((box) => {
				const text = box.firstChild;
				if (text === null || text.textContent === '') return 0;
				const span = document.createElement('span');
				box.replaceChild(span, text);
				span.appendChild(text);
				const width = span.getBoundingClientRect().width;
				box.replaceChild(text, span);
				return width - box.getBoundingClientRect().width;
			});
			// The mark after keeps its leading space when drawn: its text, measured in place in a span,
			// is wider than the text without the space, measured in a span appended after it.
			const after = cell.querySelector('.after')!;
			const mark = after.firstChild;
			let space: number | null = null;
			if (mark !== null && mark.textContent !== '') {
				const span = document.createElement('span');
				after.replaceChild(span, mark);
				span.appendChild(mark);
				const drawn = span.getBoundingClientRect().width;
				after.replaceChild(mark, span);
				const bare = document.createElement('span');
				bare.textContent = (mark.textContent ?? '').trimStart();
				after.appendChild(bare);
				space = drawn - bare.getBoundingClientRect().width;
				bare.remove();
			}
			return {
				text,
				copied,
				space,
				// The row's copy, cut to this cell's place in it.
				inRow: row.split('\t').filter((part) => part === text).length,
				hidden: parts.getAttribute('aria-hidden'),
				spill: Math.max(...spill),
				sign: sign === null || sign.data === '' ? null : leftOf(sign, 0),
				point: figures === null || point < 0 ? null : leftOf(figures, point),
				variant: getComputedStyle(cell).fontVariantNumeric,
				drawn: parts.textContent
			};
		})
	);
	console.log(
		prices
			.map((p) => `"${p.text}": sign ${p.sign?.toFixed(2)}, point ${p.point?.toFixed(2)}`)
			.join('\n')
	);
	// A reader and a copy get the price as formatPrice wrote it, once: the drawn parts are hidden from
	// a screen reader and cannot be selected, and a hidden span holds the text whole.
	expect(prices.map((p) => p.text)).toEqual(PRICES);
	expect(prices.map((p) => p.copied)).toEqual(PRICES);
	expect(prices.filter((p) => p.text !== '').map((p) => p.inRow)).toEqual(
		PRICES.filter((p) => p !== '').map(() => 1)
	);
	expect(new Set(prices.map((p) => p.hidden))).toEqual(new Set(['true']));
	for (const price of PRICES.filter((p) => p !== '')) {
		await expect(page.getByRole('cell', { name: price, exact: true })).toHaveCount(1);
	}
	// The measuring put every drawn text back as it was.
	expect(prices.map((p) => p.drawn)).toEqual(PRICES);
	for (const p of prices) {
		expect(p.spill, `"${p.text}" has a mark wider than its box`).toBeLessThanOrEqual(0);
	}
	// " EUR" is drawn with its space, and read and copied with it (above).
	const spaced = prices.filter((p) => p.space !== null);
	expect(spaced.map((p) => p.text)).toEqual(['1,234.50 EUR']);
	for (const p of spaced) {
		expect(p.space!, `"${p.text}" is drawn without the space before its code`).toBeGreaterThan(2);
	}
	const signs = prices.filter((p) => p.sign !== null);
	const points = prices.filter((p) => p.point !== null);
	expect(signs.length, 'too few signs to compare').toBeGreaterThan(2);
	expect(points.length, 'too few decimal points to compare').toBeGreaterThan(3);
	for (const p of signs) {
		expect(Math.abs(p.sign! - signs[0].sign!), `"${p.text}" has its sign off`).toBeLessThan(
			SAME_PX
		);
	}
	for (const p of points) {
		expect(
			Math.abs(p.point! - points[0].point!),
			`"${p.text}" has its decimal point off`
		).toBeLessThan(SAME_PX);
	}
	for (const p of prices) expect(p.variant, `"${p.text}" in tabular figures`).toBe('tabular-nums');
});

/** What the list draws under each header it shows: the column's name, and where its cells' content sits. */
interface MeasuredColumn {
	name: string;
	missing: number;
	cells: { text: string; start: number; centre: number; end: number }[];
}

/** Measures every column the list draws at the window's width, found by header text. */
async function measureColumns(page: Page): Promise<MeasuredColumn[]> {
	return page.evaluate(() => {
		/** Where `cell`'s content is drawn, against its content box. */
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
				start: drawn.left - left,
				centre: (drawn.left + drawn.right) / 2 - (left + right) / 2,
				end: right - drawn.right
			};
		};
		// A column that the page does not draw at the window's width is not measured.
		const headers = ([...document.querySelectorAll('thead th')] as HTMLElement[]).filter(
			(header) => getComputedStyle(header).display !== 'none'
		);
		const rows = [...document.querySelectorAll('tbody tr')];
		return headers.map((header) => {
			const left = header.getBoundingClientRect().left;
			const cells = rows.map((row) => {
				const cell = [...row.children].find(
					(child) => Math.abs(child.getBoundingClientRect().left - left) < 0.5
				);
				// A cell that spans rows is under its header in each row it spans.
				const spanning = [...row.closest('tbody')!.querySelectorAll('[rowspan]')].find(
					(child) => Math.abs(child.getBoundingClientRect().left - left) < 0.5
				);
				return (cell ?? spanning) as HTMLElement | undefined;
			});
			return {
				name: (header.textContent ?? '').trim(),
				missing: cells.filter((cell) => cell === undefined).length,
				cells: [header, ...cells.filter((cell) => cell !== undefined)].map(placed)
			};
		});
	});
}

/** Requires the columns drawn to be exactly `names`, each aligned as `COLUMNS` says. */
function expectAligned(columns: MeasuredColumn[], names: string[]): void {
	expect(columns.map((c) => c.name).toSorted()).toEqual(names.toSorted());
	for (const column of columns) {
		const align = COLUMNS[column.name];
		expect(column.missing, `${column.name} has rows with no cell under it`).toBe(0);
		for (const cell of column.cells.filter((c) => c.text !== '')) {
			const off = align === 'center' ? cell.centre : align === 'end' ? cell.end : cell.start;
			expect(
				Math.abs(off),
				`"${cell.text}" in ${column.name} is not aligned ${align}: ${off.toFixed(2)}px off`
			).toBeLessThan(PLACED_PX);
		}
		console.log(`${column.name}: ${align}, ${column.cells.length} cells`);
	}
}

test('every column is aligned as its header says, found by header text', async ({ page }) => {
	await open(page);
	// The table is wider than the window and scrolls in its own box, and the page does not.
	const widths = await page.evaluate(() => {
		const scroller = document.querySelector('.scroller')!;
		return {
			page: document.documentElement.scrollWidth,
			window: innerWidth,
			table: scroller.scrollWidth,
			box: scroller.clientWidth
		};
	});
	expect(widths.page, 'the page scrolls sideways').toBeLessThanOrEqual(widths.window);
	expect(widths.table, 'the table does not scroll in its box').toBeGreaterThan(widths.box);

	const columns = await measureColumns(page);
	expectAligned(
		columns,
		Object.keys(COLUMNS).filter((name) => !COMPUTER_ONLY.includes(name))
	);
	// PQP and Miles Flown have thousands commas.
	const text = (name: string) => columns.find((c) => c.name === name)!.cells.map((c) => c.text);
	expect(text('PQP')).toContain('1,234');
	expect(text('Miles Flown')).toContain('12,345');
});

test('at 1280 pixels the seeded table fits its box, with Actions wholly visible', async ({
	page
}) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	await open(page, true);
	const fit = await page.evaluate(() => {
		const scroller = document.querySelector('.scroller')!;
		const box = scroller.getBoundingClientRect();
		const header = [...document.querySelectorAll('thead th')].find(
			(th) => th.textContent?.trim() === 'Actions'
		)!;
		const left = header.getBoundingClientRect().left;
		// The Actions header, and each row's cell under it.
		const cells = [
			header,
			...[...document.querySelectorAll('tbody tr')].map((row) =>
				[...row.children].find(
					(child) => Math.abs(child.getBoundingClientRect().left - left) < 0.5
				)!
			)
		];
		return {
			table: scroller.scrollWidth,
			box: scroller.clientWidth,
			page: document.documentElement.scrollWidth,
			window: innerWidth,
			rows: cells.length - 1,
			outside: cells.filter((cell) => {
				const r = cell.getBoundingClientRect();
				return r.left < box.left - 0.5 || r.right > box.right + 0.5;
			}).length
		};
	});
	console.log(`At 1280 pixels: table ${fit.table}px in a ${fit.box}px box, ${fit.rows} rows`);
	expect(fit.rows, 'the seed has no flights').toBeGreaterThan(0);
	expect(fit.page, 'the page scrolls sideways').toBeLessThanOrEqual(fit.window);
	expect(fit.table, 'the table scrolls in its box').toBeLessThanOrEqual(fit.box);
	expect(fit.outside, 'Actions cells outside the box').toBe(0);
});

/** The ticket of `COSTS`, a made-up id. */
const TICKET_ID = '5b1f3a7c-2d4e-4f60-8a1b-9c0d1e2f3a4b';

/**
 * Fictional flights for card #185: a priced one, one with only an estimate, and two on one ticket of
 * $1,284.50, whose shares are their prices.
 */
const COSTS = [
	flight(10, '2199-05-20', 'MMM', 'ZZA', 28840, 'USD', 301, 648),
	flight(11, '2199-04-11', 'ZZA', 'MMM', null, 'USD', 655, 648, { estimatedPriceCents: 65500 }),
	flight(12, '2199-03-02', 'ZZB', 'ZZA', 39782, 'USD', 402, 1445, { ticketId: TICKET_ID }),
	flight(13, '2199-03-02', 'ZZA', 'ZZB', 88668, 'USD', 896, 2677, { ticketId: TICKET_ID })
];

test('the ratio and ticket columns are not drawn on a phone', async ({ page }) => {
	await open(page, false, COSTS);
	for (const name of COMPUTER_ONLY) {
		await expect(page.getByRole('columnheader', { name, exact: true })).toBeHidden();
	}
	await expect(page.getByRole('link', { name: 'New ticket' })).toBeHidden();
});

test('at 1280 pixels the ratio and ticket columns are drawn and aligned', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	await open(page, false, COSTS);
	for (const name of COMPUTER_ONLY) {
		await expect(page.getByRole('columnheader', { name, exact: true })).toBeVisible();
	}
	await expect(page.getByRole('link', { name: 'New ticket' })).toHaveAttribute(
		'href',
		'/tickets/new'
	);
	const columns = await measureColumns(page);
	expectAligned(columns, Object.keys(COLUMNS));
	const texts = (name: string) =>
		columns
			.find((c) => c.name === name)!
			.cells.slice(1)
			.map((c) => c.text);
	// 301 PQP on $288.40 is 1.04, and $288.40 over 648 miles is 44.5 cents, rounded up. An estimate has
	// no PQP per $. Both flights of the ticket are 1.01.
	expect(texts('PQP per $')).toEqual(['1.04', '', '1.01', '1.01']);
	expect(texts('$ per mile')).toEqual(['$0.45', '$1.02', '$0.28', '$0.34']);
	expect(texts('Ticket')).toEqual(['', '', '2 flights', '2 flights']);
	await expect(page.getByRole('cell', { name: '$655.00 est.', exact: true })).toHaveCount(1);
	await expect(page.getByRole('link', { name: '2 flights' })).toHaveCount(2);
	await expect(page.getByRole('link', { name: '2 flights' }).first()).toHaveAttribute(
		'href',
		`/tickets/${TICKET_ID}`
	);
	// Every price's figures end at the same place, an estimate's included, because est. is drawn in the
	// mark's box.
	const ends = await page.evaluate(() =>
		[...document.querySelectorAll('td.price .figures')].map((box) => {
			const text = box.firstChild!;
			const span = document.createElement('span');
			box.replaceChild(span, text);
			span.appendChild(text);
			const right = span.getBoundingClientRect().right;
			box.replaceChild(text, span);
			return right;
		})
	);
	expect(ends).toHaveLength(COSTS.length);
	for (const end of ends) expect(Math.abs(end - ends[0])).toBeLessThan(SAME_PX);
	// The page never scrolls sideways, whatever the table does in its box.
	const page_ = await page.evaluate(() => ({
		page: document.documentElement.scrollWidth,
		window: innerWidth
	}));
	expect(page_.page, 'the page scrolls sideways').toBeLessThanOrEqual(page_.window);
});

test('at 1440 pixels the table with a ticket fits its box, with Actions visible', async ({
	page
}) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await open(page, false, COSTS);
	const fit = await page.evaluate(() => {
		const scroller = document.querySelector('.scroller')!;
		const box = scroller.getBoundingClientRect();
		const actions = [...document.querySelectorAll('tbody .action')];
		return {
			table: scroller.scrollWidth,
			box: scroller.clientWidth,
			page: document.documentElement.scrollWidth,
			window: innerWidth,
			icons: actions.length,
			outside: actions.filter((icon) => {
				const r = icon.getBoundingClientRect();
				return r.left < box.left - 0.5 || r.right > box.right + 0.5;
			}).length
		};
	});
	expect(fit.icons).toBe(2 * COSTS.length);
	expect(fit.page, 'the page scrolls sideways').toBeLessThanOrEqual(fit.window);
	expect(fit.table, 'the table scrolls in its box').toBeLessThanOrEqual(fit.box);
	expect(fit.outside, 'Edit and Delete icons outside the box').toBe(0);
});
