// Checks in WebKit, with the app's own Inter file, the activity list's Year column and alignment,
// and the spacing between columns of the activity and flight lists (card #129).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - The lists' reads of the API are answered with `ACTIVITY` and `FLIGHTS`, fictional rows in two
//   years far in the future, with `long`, `LONG_ACTIVITY`, whose description is wider than a 1,280
//   pixel window, or, with `seed`, the seeded flights of `e2e/seed.sql`. A flights read MAY be given
//   one price in euros, a made-up currency for a seeded flight. Nothing is saved.
// - An activity check MUST NOT read the seeded activity: `e2e/cancel.e2e.ts` writes over its long
//   description and puts it back, and can do so in another worker at the same time (card #130).
// - It runs under the phone guard's configuration, `playwright.config.ts`, against `npm run dev`, at
//   402 by 874 pixels or at 1280 by 900, and reads no secret.
// - A column is found by its header's text, and its cells by where they are drawn: in each row, the
//   cell whose left edge is the header's, or the year's cell that spans the row. `ACTIVITY_COLUMNS`
//   names every header with its alignment, so that a column added later fails the test instead of
//   passing unchecked. A column that the page does not draw at the window's width is not measured.
// - The activity list's Annual column (card #153) MUST be drawn at 1,024 pixels and wider and MUST NOT
//   be drawn below that, as at 874 pixels, a phone in landscape, and at 1,023. On a phone
//   the list MUST scroll no further sideways than it does with the column's cells taken out of the
//   page.
// - What a cell draws is measured, never the cell's box: each visible text through a Range's
//   rectangles, each icon through its svg, and each inline-block box the layout reserves, such as a
//   price's mark boxes and a route's code boxes, through its own rectangle. A column's drawn extent
//   runs from the leftmost of its cells' drawn content, its header's included, to the rightmost.
// - The gap between two neighbouring columns is from the right of one column's drawn extent to the
//   left of the next one's. Every gap MUST be the same within a pixel, except after the column that
//   takes the rest of the width when it has some to spare. Every column but that one MUST be as wide
//   as its drawn extent within a pixel, so that the spare width is not shared out among the columns.
// - A text is trimmed of white space, no-break spaces included, before it is measured, so that a
//   space at a cell's end cannot pass for content.
// - In every row, the first Edit icon MUST start at the Actions header's text, the Edit and Delete
//   targets MUST be 32px square and MUST NOT overlap, and they MUST stand apart by `--mdt-space-1`
//   and one word space. Every target's focus ring, its box grown by its outline's width and offset,
//   MUST sit inside the scrolling box's clip, at 402 pixels scrolled to the end and at 1280.
// - A page's first visit can wait a minute for `npm run dev` to build its modules, as
//   `e2e/phone.e2e.ts` and `e2e/flights-alignment.e2e.ts` allow.
import { expect, test, type Page } from '@playwright/test';

/** How long a page's first visit may take while `npm run dev` builds it, in milliseconds. */
const FIRST_VISIT_MS = 60_000;

/** How far apart two gaps, or a column and what it draws, may be, in CSS pixels. */
const GAP_PX = 1;

/** How much narrower than the other cells' padding the flight list's Ticket column's is, at each side. */
const NARROWED_PX = 3;

/** How far a cell's content may be from where its alignment puts it, in CSS pixels. */
const PLACED_PX = 0.5;

/**
 * How far a year may be from its cell's middle, down, in CSS pixels. The heavier rule above a later
 * year's body is shared with the row above, so it moves that year's cell box by part of its width.
 */
const MIDDLE_PX = 1.5;

test.describe.configure({ timeout: 3 * FIRST_VISIT_MS });

/** One fictional PQP activity row as the API sends it. */
function activity(
	n: number,
	activityDate: string,
	description: string,
	pqp: number,
	pqf = 0,
	annualRecurring = false
) {
	return {
		id: `00000000-0000-4000-8000-0000000096${String(n).padStart(2, '0')}`,
		activityDate,
		description,
		pqp,
		pqf,
		annualRecurring
	};
}

/** Every value is fictional: made-up rows on dates far in the future. */
const ACTIVITY = [
	activity(0, '2199-12-30', 'Fictional card spend', 12345.5),
	activity(1, '2199-06-15', 'Fictional seat purchase', 7, 1),
	activity(2, '2199-01-02', 'Fictional starter PQP', -250, 0, true),
	activity(3, '2198-11-20', 'Fictional partner flight', 1000, 1),
	activity(4, '2198-02-01', 'Fictional upgrade', 42.5)
];

/** A fictional row with a description of 200 characters, the longest a row holds, and a short one. */
const LONG_ACTIVITY = [
	activity(
		5,
		'2199-07-04',
		'Fictional seat purchase '.repeat(9).slice(0, 199).trimEnd().padEnd(200, '.'),
		10000.6
	),
	activity(6, '2198-03-15', 'Fictional card spend', 500)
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
		flownMiles: 1000 * (n + 1),
		estimatedPriceCents: null,
		ticketId: null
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
	Annual: 'center',
	Actions: 'start'
};

/** The headers of the activity list that a phone does not draw. */
const COMPUTER_ONLY = ['Annual'];

/** The header of the column that takes the rest of each list's width. */
const FILL = { '/activity': 'Description', '/flights': 'Actions' } as const;

type List = keyof typeof FILL;

/**
 * Opens `path` and waits until the page is stable: Inter loaded, the page revealed and its rows
 * drawn. Its read is answered with the fictional rows, for /activity those of `LONG_ACTIVITY` with
 * `long`, or with `seed`, the seeded flights, and with `euros`, the first one's price is in euros.
 */
async function open(
	page: Page,
	path: List,
	{
		seed = false,
		euros = false,
		long = false
	}: { seed?: boolean; euros?: boolean; long?: boolean } = {}
): Promise<void> {
	const rows = path === '/flights' ? FLIGHTS : long ? LONG_ACTIVITY : ACTIVITY;
	// A route of an earlier open would answer this one's read.
	await page.unrouteAll({ behavior: 'wait' });
	if (!seed) {
		await page.route(path === '/activity' ? '**/api/*/pqp-activity' : '**/api/*/flights', (route) =>
			route.fulfill({ json: rows })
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
		await expect(page.locator('tbody tr')).toHaveCount(rows.length, { timeout: FIRST_VISIT_MS });
	} else {
		await expect(page.locator('tbody tr').first()).toBeVisible({ timeout: FIRST_VISIT_MS });
	}
}

/** One column as drawn: its header, its content box and its drawn extent, in CSS pixels. */
interface Column {
	name: string;
	/** The column's content box: its header cell less the cell's padding and border. */
	left: number;
	right: number;
	/** The column's drawn extent: from the leftmost drawn content of its cells to the rightmost. */
	drawnLeft: number;
	drawnRight: number;
	/** Each cell's padding at its start and end, the header's included. */
	paddings: number[];
	/** Rows that have no cell under the header. */
	missing: number;
	/** Each cell's text, and where its content is drawn against its content box. */
	cells: {
		text: string;
		/** Whether the cell draws anything: an Actions cell draws icons and no text. */
		drawn: boolean;
		start: number;
		centre: number;
		end: number;
		variant: string;
	}[];
}

/** Measures every column of the page's table, found by its header's text. */
function measure(page: Page): Promise<Column[]> {
	return page.evaluate(() => {
		/**
		 * The Range rectangles of `node`'s text from its first character that is not white space to its
		 * last, a no-break space being white space. The text is split for the measurement, so that the
		 * Range holds a whole text node, which WebKit does not snap to whole pixels, and joined again.
		 */
		const textRects = (node: Text) => {
			const first = node.data.search(/\S/);
			if (first < 0) return [];
			const last = node.data.length - node.data.split('').reverse().join('').search(/\S/);
			const original = node.data;
			const tail = node.splitText(last);
			const core = first > 0 ? node.splitText(first) : node;
			const range = document.createRange();
			range.selectNodeContents(core);
			const rects = [...range.getClientRects()];
			if (core !== node) core.remove();
			tail.remove();
			node.data = original;
			return rects;
		};
		/**
		 * What `cell` draws: each visible text's Range rectangles, trimmed of white space, each icon's
		 * svg and each inline-block box, the boxes a price's marks and a route's codes sit in. A text
		 * hidden from the eye, in a box 1px wide, is left out. In an Actions cell the last target's box
		 * counts too, because its glyph is centred in it and it ends at the cell's content edge.
		 */
		const drawnRects = (cell: HTMLElement) => {
			const rects: DOMRect[] = [];
			const texts: Text[] = [];
			const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
			for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
				texts.push(node as Text);
			}
			for (const node of texts) {
				if (node.parentElement!.getBoundingClientRect().width <= 1) continue;
				rects.push(...textRects(node));
			}
			const targets = cell.querySelectorAll('.action');
			if (targets.length > 0) rects.push(targets[targets.length - 1].getBoundingClientRect());
			for (const element of cell.querySelectorAll('*')) {
				const shown = element.tagName.toLowerCase() === 'svg';
				if (shown || getComputedStyle(element).display === 'inline-block') {
					rects.push(element.getBoundingClientRect());
				}
			}
			return rects.filter((rect) => rect.width > 0);
		};
		/** Where `cell`'s drawn content sits against its content box. */
		const placed = (cell: HTMLElement) => {
			const box = cell.getBoundingClientRect();
			const style = getComputedStyle(cell);
			const left = box.left + parseFloat(style.paddingLeft) + parseFloat(style.borderLeftWidth);
			const right = box.right - parseFloat(style.paddingRight) - parseFloat(style.borderRightWidth);
			const rects = drawnRects(cell);
			const drawn = {
				left: Math.min(...rects.map((rect) => rect.left)),
				right: Math.max(...rects.map((rect) => rect.right))
			};
			return {
				text: (cell.textContent ?? '').trim(),
				drawn: rects.length > 0,
				drawnLeft: drawn.left,
				drawnRight: drawn.right,
				start: drawn.left - left,
				centre: (drawn.left + drawn.right) / 2 - (left + right) / 2,
				end: right - drawn.right,
				variant: style.fontVariantNumeric,
				paddings: [parseFloat(style.paddingLeft), parseFloat(style.paddingRight)],
				left,
				right
			};
		};
		const headers = ([...document.querySelectorAll('thead th')] as HTMLElement[]).filter(
			(header) => getComputedStyle(header).display !== 'none'
		);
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
				drawnLeft: Math.min(...cells.map((cell) => cell.drawnLeft)),
				drawnRight: Math.max(...cells.map((cell) => cell.drawnRight)),
				paddings: cells.flatMap((cell) => cell.paddings),
				missing: under.filter((cell) => cell === undefined).length,
				cells: cells.map(({ text, drawn, start, centre, end, variant }) => ({
					text,
					drawn,
					start,
					centre,
					end,
					variant
				}))
			};
		});
	});
}

/** How much wider a column's content box is than what it draws, in CSS pixels. */
const spareOf = (column: Column) =>
	column.right - column.left - (column.drawnRight - column.drawnLeft);

/**
 * Requires the gaps between the page's columns' drawn content to be equal, the same padding in every
 * cell, and every column but `fill` as wide as what it draws, and prints the gaps. The gap after
 * `fill` is left out when it has width to spare, which it takes from the table.
 *
 * The flight list's Ticket column alone has a narrower padding, 5px against the others' 8px (card #188,
 * Terry, 2026-12-18: "Narrow its padding"). It is the one exception: that column's padding MUST be the
 * same at both sides and narrower than the others' by `NARROWED_PX` at each, and the two gaps beside it
 * MUST be narrower than the other gaps by that much at each of its sides, no more or less. No other
 * column MAY have a different padding, and the tolerance is not relaxed.
 */
async function expectEqualGaps(page: Page, what: string, fill: string): Promise<void> {
	const columns = await measure(page);
	expect(columns.map((c) => c.name)).toContain(fill);
	const gaps = columns.slice(1).map((column, index) => ({
		before: columns[index],
		after: column,
		gap: column.drawnLeft - columns[index].drawnRight
	}));
	console.log(
		`${what}: Gaps ${gaps.map(({ gap }) => gap.toFixed(2)).join(', ')}; spare ` +
			columns.map((c) => `${c.name} ${spareOf(c).toFixed(2)}`).join(', ')
	);
	const compared = gaps.filter(({ before }) => before.name !== fill || spareOf(before) <= GAP_PX);
	expect(compared.length, `${what}: Too few gaps to compare`).toBeGreaterThan(2);
	const first = compared.find(
		({ before, after }) => before.name !== 'Ticket' && after.name !== 'Ticket'
	)!.gap;
	for (const { before, after, gap } of compared) {
		// A gap beside the Ticket column is narrower by the one side of its padding that is narrowed.
		const beside = before.name === 'Ticket' || after.name === 'Ticket';
		const expected = beside ? first - NARROWED_PX : first;
		expect(
			Math.abs(gap - expected),
			`${what}: The gap between ${before.name} and ${after.name} is ${gap.toFixed(2)}px, ` +
				`against ${expected.toFixed(2)}px`
		).toBeLessThanOrEqual(GAP_PX);
	}
	const others = columns.filter((column) => column.name !== 'Ticket');
	const paddings = others.flatMap((column) => column.paddings);
	expect(new Set(paddings).size, `${what}: The cells' side paddings differ`).toBe(1);
	for (const column of columns.filter((each) => each.name === 'Ticket')) {
		expect(new Set(column.paddings).size, `${what}: The Ticket column's side paddings differ`).toBe(
			1
		);
		expect(
			paddings[0] - column.paddings[0],
			`${what}: The Ticket column's padding is not narrower by ${NARROWED_PX}px`
		).toBeCloseTo(NARROWED_PX, 1);
	}
	expect(first, `${what}: No gap between columns`).toBeGreaterThan(GAP_PX);
	for (const column of columns) {
		const spare = spareOf(column);
		expect(spare, `${what}: ${column.name} draws outside its box`).toBeGreaterThan(-GAP_PX);
		if (column.name !== fill) {
			expect(spare, `${what}: ${column.name} is wider than what it draws`).toBeLessThanOrEqual(
				GAP_PX
			);
		}
	}
}

/**
 * Requires the first Edit icon of every row to start where the Actions header's text starts, within
 * a pixel, and gives the largest offset, in CSS pixels.
 */
async function expectIconsUnderHeader(page: Page, what: string): Promise<number> {
	const offsets = await page.evaluate(() => {
		const header = [...document.querySelectorAll('thead th')].find(
			(th) => th.textContent?.trim() === 'Actions'
		)!;
		const range = document.createRange();
		range.selectNodeContents(header.firstChild!);
		const text = range.getBoundingClientRect().left;
		return [...document.querySelectorAll('tbody tr')].map((row) => {
			const icon = row.querySelector('.action svg');
			return icon === null ? null : icon.getBoundingClientRect().left - text;
		});
	});
	console.log(`${what}: Icon less header text, ${offsets.map((o) => o?.toFixed(2)).join(', ')}`);
	expect(offsets.length, `${what}: No rows`).toBeGreaterThan(0);
	for (const offset of offsets) {
		expect(offset, `${what}: A row has no icon`).not.toBeNull();
		expect(
			Math.abs(offset!),
			`${what}: An icon starts ${offset!.toFixed(2)}px from the Actions header's text`
		).toBeLessThanOrEqual(GAP_PX);
	}
	return Math.max(...offsets.map((offset) => Math.abs(offset!)));
}

/**
 * Requires every row's Edit and Delete targets to be 32px square, not to overlap, and to stand apart
 * by `--mdt-space-1`, which the page's `.action + .action` sets, and the word space of the markup
 * between them, so that the glyphs centred in them are that and twice each target's slack around
 * its 20px glyph apart, and prints the spaces.
 */
async function expectIconSpacing(page: Page, what: string): Promise<void> {
	const rows = await page.evaluate(() => {
		const probe = document.createElement('div');
		probe.style.width = 'var(--mdt-space-1)';
		document.body.appendChild(probe);
		const space = probe.getBoundingClientRect().width;
		probe.remove();
		return [...document.querySelectorAll('tbody tr')].map((row) => {
			// One word space in the Actions cell's font: "x x" less "xx", each in a span in the cell.
			const cell = row.querySelector('.action')!.parentElement!;
			const widthOf = (text: string) => {
				const span = document.createElement('span');
				span.textContent = text;
				cell.appendChild(span);
				const width = span.getBoundingClientRect().width;
				span.remove();
				return width;
			};
			const word = widthOf('x x') - widthOf('xx');
			const targets = [...row.querySelectorAll('.action')].map((target) => ({
				box: target.getBoundingClientRect().toJSON() as DOMRect,
				glyph: target.querySelector('svg')!.getBoundingClientRect().toJSON() as DOMRect
			}));
			return { space: space + word, targets };
		});
	});
	expect(rows.length, `${what}: No rows`).toBeGreaterThan(0);
	const glyphGaps: number[] = [];
	for (const { space, targets } of rows) {
		expect(targets.length, `${what}: A row has not two targets`).toBe(2);
		for (const { box, glyph } of targets) {
			expect([box.width, box.height], `${what}: A target is not 32px square`).toEqual([32, 32]);
			expect([glyph.width, glyph.height], `${what}: A glyph is not 20px square`).toEqual([20, 20]);
		}
		const [edit, del] = targets;
		const between = del.box.left - edit.box.right;
		expect(between, `${what}: The Edit and Delete targets overlap`).toBeGreaterThanOrEqual(0);
		expect(
			Math.abs(between - space),
			`${what}: The targets are ${between.toFixed(2)}px apart, not ${space.toFixed(2)}px`
		).toBeLessThanOrEqual(PLACED_PX);
		const glyphs = del.glyph.left - edit.glyph.right;
		glyphGaps.push(glyphs);
		expect(
			Math.abs(glyphs - (space + 32 - 20)),
			`${what}: The glyphs are ${glyphs.toFixed(2)}px apart, not ${(space + 32 - 20).toFixed(2)}px`
		).toBeLessThanOrEqual(PLACED_PX);
	}
	console.log(
		`${what}: Glyphs apart ${[...new Set(glyphGaps.map((g) => g.toFixed(2)))].join(', ')}`
	);
}

/**
 * Focuses every row's first and last action from the keyboard's modality, and requires the whole of
 * its focus ring, the target grown by its outline's width and offset, to sit inside the scrolling
 * box's clip, the box less its borders and scroll bar. With `toEnd`, the box is scrolled to its end
 * first. Gives the smallest clearance, in CSS pixels.
 */
async function expectRingsInside(page: Page, what: string, toEnd: boolean): Promise<number> {
	// A key press makes a focus from script show its ring, as a Tab would.
	await page.keyboard.press('Shift');
	const rings = await page.evaluate((toEnd) => {
		const scroller = document.querySelector('.scroller') as HTMLElement;
		const result: {
			row: number;
			which: string;
			visible: boolean;
			clearance: number;
			across: number;
		}[] = [];
		[...document.querySelectorAll('tbody tr')].forEach((row, index) => {
			const targets = [...row.querySelectorAll('.action')] as HTMLElement[];
			for (const [which, target] of [
				['first', targets[0]],
				['last', targets.at(-1)!]
			] as const) {
				if (toEnd) scroller.scrollLeft = scroller.scrollWidth;
				target.focus();
				const style = getComputedStyle(target);
				const grow = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
				const box = target.getBoundingClientRect();
				const frame = scroller.getBoundingClientRect();
				const clip = {
					left: frame.left + scroller.clientLeft,
					top: frame.top + scroller.clientTop,
					right: frame.left + scroller.clientLeft + scroller.clientWidth,
					bottom: frame.top + scroller.clientTop + scroller.clientHeight
				};
				result.push({
					row: index + 1,
					which,
					visible: target.matches(':focus-visible') && style.outlineStyle === 'solid',
					clearance: Math.min(
						box.left - grow - clip.left,
						box.top - grow - clip.top,
						clip.right - (box.right + grow),
						clip.bottom - (box.bottom + grow)
					),
					across: Math.min(box.left - grow - clip.left, clip.right - (box.right + grow))
				});
			}
		});
		(document.activeElement as HTMLElement | null)?.blur();
		return result;
	}, toEnd);
	expect(rings.length, `${what}: No rows`).toBeGreaterThan(0);
	for (const ring of rings) {
		expect(ring.visible, `${what}: Row ${ring.row}'s ${ring.which} action shows no ring`).toBe(
			true
		);
		expect(
			ring.clearance,
			`${what}: Row ${ring.row}'s ${ring.which} ring is clipped by ${(-ring.clearance).toFixed(2)}px`
		).toBeGreaterThanOrEqual(0);
	}
	const least = Math.min(...rings.map((ring) => ring.clearance));
	const across = Math.min(...rings.map((ring) => ring.across));
	console.log(
		`${what}: Least ring clearance ${least.toFixed(2)}px, ${across.toFixed(2)}px at the sides`
	);
	return least;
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

/**
 * Requires the activity list to draw the columns `names` and no other, each header and cell aligned
 * as `ACTIVITY_COLUMNS` says, and gives the columns.
 */
async function expectActivityAligned(page: Page, names: string[]): Promise<Column[]> {
	const columns = await measure(page);
	expect(columns.map((c) => c.name).toSorted()).toEqual(names.toSorted());
	for (const column of columns) {
		const align = ACTIVITY_COLUMNS[column.name];
		expect(column.missing, `${column.name} has rows with no cell under it`).toBe(0);
		// Every cell draws something, an Actions cell its icons.
		expect(column.cells.filter((c) => !c.drawn).length, `${column.name} has a blank cell`).toBe(0);
		for (const cell of column.cells) {
			const off = align === 'center' ? cell.centre : align === 'end' ? cell.end : cell.start;
			const name = cell.text === '' ? 'An icon' : `"${cell.text}"`;
			expect(
				Math.abs(off),
				`${name} in ${column.name} is not aligned ${align}: ${off.toFixed(2)}px off`
			).toBeLessThan(PLACED_PX);
		}
		// PQP alone is in tabular figures (card #122): PQF is Yes or No.
		const variant = column.name === 'PQP' ? 'tabular-nums' : 'normal';
		expect(new Set(column.cells.map((c) => c.variant)), `${column.name}'s figures`).toEqual(
			new Set([variant])
		);
	}
	const text = (name: string) => columns.find((c) => c.name === name)!.cells.map((c) => c.text);
	expect(text('PQP')).toEqual(['PQP', '12,345.5', '7', '\u2212250', '1,000', '42.5']);
	expect(text('PQF')).toEqual(['PQF', 'No', 'Yes', 'No', 'Yes', 'No']);
	return columns;
}

test('every activity column is aligned as its header says, found by header text', async ({
	page
}) => {
	await open(page, '/activity');
	// The table is wider than the phone's window and scrolls in its own box, and the page does not.
	const size = await widths(page);
	expect(size.page, 'The page scrolls sideways').toBeLessThanOrEqual(size.window);
	expect(size.table, 'The table does not scroll in its box').toBeGreaterThan(size.box);
	const phone = Object.keys(ACTIVITY_COLUMNS).filter((name) => !COMPUTER_ONLY.includes(name));
	await expectActivityAligned(page, phone);
	await page.setViewportSize({ width: 1280, height: 900 });
	const columns = await expectActivityAligned(page, Object.keys(ACTIVITY_COLUMNS));
	const annual = columns.find((c) => c.name === 'Annual')!.cells.map((c) => c.text);
	expect(annual).toEqual(['Annual', 'No', 'No', 'Yes', 'No', 'No']);
});

test('the Annual column makes the list scroll no further on a phone, and fits at 1280 pixels', async ({
	page
}) => {
	for (const long of [false, true]) {
		const what = long ? 'The long list' : 'The list';
		for (const [width, height] of [
			[320, 568],
			[402, 874]
		]) {
			await page.setViewportSize({ width, height });
			await open(page, '/activity', { long });
			const size = await widths(page);
			// The cells are there, so that taking them out tests something.
			const without = await page.evaluate(() => {
				const header = [...document.querySelectorAll('thead th')].find(
					(th) => th.textContent?.trim() === 'Annual'
				)!;
				const cells = document.querySelectorAll('tbody tr td:nth-last-child(2)');
				for (const cell of [header, ...cells]) cell.remove();
				return { removed: cells.length, table: document.querySelector('.scroller')!.scrollWidth };
			});
			expect(without.removed, `${what} has no Annual cells`).toBe(
				(long ? LONG_ACTIVITY : ACTIVITY).length
			);
			expect(size.table, `${what} at ${width} pixels is wider for Annual`).toBe(without.table);
			expect(size.page, `${what} at ${width} pixels scrolls the page`).toBeLessThanOrEqual(width);
		}
	}
	await page.setViewportSize({ width: 1280, height: 900 });
	await open(page, '/activity');
	await expect(page.getByRole('columnheader', { name: 'Annual' })).toBeVisible();
	const size = await widths(page);
	expect(size.table, 'The list scrolls in its box').toBeLessThanOrEqual(size.box);
});

test('the Annual column is drawn from 1024 pixels up, and not on a phone in landscape', async ({
	page
}) => {
	await open(page, '/activity');
	// The header and every cell are in the page at every width, so a count of 0 drawn is the rule's.
	const cells = page.locator('.annual');
	await expect(cells).toHaveCount(ACTIVITY.length + 1);
	for (const [width, height, drawn] of [
		[874, 402, 0],
		[1023, 800, 0],
		[1024, 800, ACTIVITY.length + 1]
	]) {
		await page.setViewportSize({ width, height });
		await expect(cells.filter({ visible: true }), `At ${width} pixels`).toHaveCount(drawn);
	}
});

test('the gaps between columns are equal on /activity and /flights, on a phone', async ({
	page
}) => {
	for (const path of ['/activity', '/flights'] as const) {
		await open(page, path);
		await expectEqualGaps(page, `${path} at 402 pixels`, FILL[path]);
		await expectIconsUnderHeader(page, `${path} at 402 pixels`);
		await expectIconSpacing(page, `${path} at 402 pixels`);
	}
	await open(page, '/activity', { long: true });
	await expectEqualGaps(page, '/activity with a long row at 402 pixels', FILL['/activity']);
});

test('at 1280 pixels the gaps are equal, and the spare width goes to one column', async ({
	page
}) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	for (const path of ['/activity', '/flights'] as const) {
		await open(page, path);
		await expectEqualGaps(page, `${path} at 1280 pixels`, FILL[path]);
		await expectIconsUnderHeader(page, `${path} at 1280 pixels`);
		await expectIconSpacing(page, `${path} at 1280 pixels`);
		// The short fictional rows leave spare width, which the table fills, so the test sees it go to
		// the one column.
		const size = await widths(page);
		expect(size.table, `${path}: The table does not fill its box`).toBe(size.box);
		const fill = (await measure(page)).find((c) => c.name === FILL[path])!;
		expect(spareOf(fill), `${path}: No spare width`).toBeGreaterThan(GAP_PX);
	}
	// The long description is wider than the window: the table scrolls in its own box.
	await open(page, '/activity', { long: true });
	await expectEqualGaps(page, '/activity with a long row at 1280 pixels', FILL['/activity']);
	const size = await widths(page);
	expect(size.page, 'The page scrolls sideways').toBeLessThanOrEqual(size.window);
	expect(size.table, 'The long table does not scroll in its box').toBeGreaterThan(size.box);
});

test('at 1280 pixels the seeded flights with a price in euros fit, with Actions visible', async ({
	page
}) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	await open(page, '/flights', { seed: true, euros: true });
	// The price is drawn and read in euros, so the mark after the figures is in the list.
	await expect(page.getByRole('cell', { name: / EUR$/ })).toHaveCount(1);
	await expectEqualGaps(page, '/flights seeded with euros at 1280 pixels', FILL['/flights']);
	await expectIconsUnderHeader(page, '/flights seeded with euros at 1280 pixels');
	await expectIconSpacing(page, '/flights seeded with euros at 1280 pixels');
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
	expect(fit.rows, 'The seed has no flights').toBeGreaterThan(0);
	expect(fit.icons, 'Each row has an Edit and a Delete icon').toBe(2 * fit.rows);
	expect(fit.page, 'The page scrolls sideways').toBeLessThanOrEqual(fit.window);
	expect(fit.table, 'The table scrolls in its box').toBeLessThanOrEqual(fit.box);
	expect(fit.outside, 'Actions cells or icons outside the box').toBe(0);
});

test('every Edit and Delete focus ring sits inside the scrolling box, on both lists', async ({
	page
}) => {
	for (const path of ['/activity', '/flights'] as const) {
		await open(page, path);
		await expectRingsInside(page, `${path} at 402 pixels, scrolled to the end`, true);
	}
	await page.setViewportSize({ width: 1280, height: 900 });
	for (const path of ['/activity', '/flights'] as const) {
		await open(page, path);
		await expectRingsInside(page, `${path} at 1280 pixels`, false);
	}
	await open(page, '/flights', { seed: true, euros: true });
	await expectRingsInside(page, '/flights seeded with euros at 1280 pixels', false);
});
