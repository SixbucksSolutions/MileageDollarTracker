import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import FlightsPage from '../../routes/flights/+page.svelte';
import ActivityPage from '../../routes/activity/+page.svelte';
import type { ActivityRow } from '#lib/activity-reads.ts';
import type { Flight } from '#lib/server/flights.ts';
import {
	GLOBAL_CSS,
	colourLiterals,
	contrast,
	readPalette,
	resolve,
	withoutComments
} from '#lib/styles/palette-support.ts';

// Card #118 (E1.02-T02-S07): the flight and activity lists and their delete dialogs take every
// colour from a --mdt-* variable, and each pair meets WCAG 2.x in both schemes. The contrast check
// of scripts/check-contrast.js sees /flights with its delete dialog open at rest; the states below,
// which a reader reaches by interaction, it does not see, so this spec computes them from the CSS.

const FILES = [
	'../../routes/flights/+page.svelte',
	'../../routes/activity/+page.svelte',
	'./ListTable.svelte',
	'./DeleteButton.svelte',
	'./DeleteFlightConfirm.svelte',
	'./DeleteFlightDialog.svelte',
	'./DeleteActivityDialog.svelte'
];

function styleOf(file: string): string {
	const source = readFileSync(new URL(file, import.meta.url), 'utf8');
	return withoutComments(/<style>([\s\S]*?)<\/style>/.exec(source)?.[1] ?? '');
}

/** The declarations of the first rule whose selector list is exactly `selectors`, by property. */
function rule(style: string, selectors: string): Record<string, string> {
	const bare = (text: string) => text.replace(/\s+/g, '');
	const found = [...style.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find(
		(m) => bare(m[1]) === bare(selectors)
	);
	return Object.fromEntries(
		[...(found?.[2] ?? '').matchAll(/([a-z-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()])
	);
}

/** A colour of `value`, a `var(--mdt-*)`, read from the palette, or the test fails. */
function colour(value: string | undefined, palette: Record<string, string>, what: string): string {
	const found = resolve(value ?? '', palette);
	expect(found, what).toMatch(/^#[0-9a-f]{6}$/);
	return found!;
}

const schemes = Object.entries(readPalette());
const AAA = 7;
const NON_TEXT = 3;

describe('the list and delete dialog styles', () => {
	it.each(FILES)('%s writes no colour literal', (file) => {
		expect(colourLiterals(styleOf(file))).toEqual([]);
	});

	// Signal yellow is for the header rule, the logo and the Fly more badge only (architect, #118).
	it.each(FILES)('%s does not use signal yellow', (file) => {
		expect(styleOf(file)).not.toContain('--mdt-signal');
	});
});

describe.each(schemes)('the %s scheme', (scheme, palette) => {
	const delet = styleOf('./DeleteButton.svelte');
	const flights = styleOf('../../routes/flights/+page.svelte');
	const activity = styleOf('../../routes/activity/+page.svelte');
	const dialog = styleOf('./DeleteFlightDialog.svelte');
	const activityDialog = styleOf('./DeleteActivityDialog.svelte');
	const confirm = styleOf('./DeleteFlightConfirm.svelte');
	const focus = colour('var(--mdt-focus)', palette, 'focus');

	it('keeps the Delete button AAA at rest, under the pointer and disabled', () => {
		const rest = rule(delet, '.delete');
		const hover = rule(delet, '.delete:hover:not(:disabled)');
		const disabled = rule(delet, '.delete:disabled');
		const surface = colour('var(--mdt-surface)', palette, 'surface');
		const pairs = {
			rest: [rest.color, rest.background],
			hover: [hover.color ?? rest.color, hover.background],
			disabled: [disabled.color, 'var(--mdt-surface)']
		};
		for (const [state, [text, back]] of Object.entries(pairs)) {
			const ratio = contrast(
				colour(text, palette, `${state} text`),
				colour(back, palette, `${state} background`)
			);
			expect(ratio, `${scheme} ${state}: ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(AAA);
		}
		// Under the pointer the fill stays red, from the palette's own variable, and differs from the rest
		// fill, so the button is not swapped to a white or an outlined one.
		expect(hover.background).toBe('var(--mdt-danger-hover)');
		const restFill = colour(rest.background, palette, 'rest fill');
		const hoverFill = colour(hover.background, palette, 'hover fill');
		expect(hoverFill, `${scheme} hover fill`).not.toBe(restFill);
		const [red, green, blue] = [16, 8, 0].map(
			(shift) => (parseInt(hoverFill.slice(1), 16) >> shift) & 255
		);
		expect(red, `${scheme} hover fill is red`).toBeGreaterThan(2 * Math.max(green, blue));
		// Hovering changes the fill only, so the focus ring of a hovered, focused button is unchanged.
		expect(Object.keys(hover)).toEqual(['background']);
		// Its border sets it apart from the dialog: at least 3:1 against the dialog's surface.
		expect(
			contrast(colour(rest['border-color'], palette, 'border'), surface),
			`${scheme} border`
		).toBeGreaterThanOrEqual(NON_TEXT);
		expect(rest['font-weight']).toBe('700');
	});

	it('draws the focus ring, which is global.css’s, at least 3:1 on every surface it touches', () => {
		// The ring is offset at least 1px (the focus rings spec below), so it touches the dialog and not the
		// button: in the light scheme it is 1.19:1 against the red fill, which only the offset's gap hides.
		// The Delete button sets no ring of its own, so global.css's `:focus-visible` applies.
		expect(Object.keys(rule(delet, '.delete:focus-visible'))).toEqual([]);
		for (const name of ['surface', 'page', 'stripe', 'hover']) {
			const ratio = contrast(focus, colour(`var(--mdt-${name})`, palette, name));
			expect(ratio, `${scheme} ring on ${name}: ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(
				NON_TEXT
			);
		}
	});

	it.each([
		['flights', flights],
		['activity', activity]
	])('keeps the %s list’s icons and scrolling region visible', (_name, style) => {
		const action = rule(style, '.action');
		const hover = rule(style, '.action:hover');
		const ring = rule(style, '.action:focus-visible');
		const region = rule(style, '.scroller:focus-visible');
		expect(action.width).toBe('32px');
		expect(action.height).toBe('32px');
		const ink = colour(action.color, palette, 'icon colour');
		for (const [back, name] of [
			['page', 'off a stripe'],
			['stripe', 'on a stripe'],
			['hover', 'under the pointer']
		]) {
			const ratio = contrast(ink, colour(`var(--mdt-${back})`, palette, back));
			expect(ratio, `${scheme} icon ${name}: ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(AAA);
		}
		expect(hover.background).toBe('var(--mdt-hover)');
		for (const outline of [ring.outline, region.outline]) {
			expect(outline).toMatch(/^3px solid var\(--mdt-focus\)$/);
		}
		const caption = contrast(
			colour('var(--mdt-muted)', palette, 'caption'),
			colour('var(--mdt-page)', palette, 'page')
		);
		expect(caption, `${scheme} caption`).toBeGreaterThanOrEqual(AAA);
	});

	it.each([
		['the flight dialog’s message', confirm],
		['the activity dialog’s message', activityDialog]
	])('keeps %s, a failed delete’s error, AAA on the dialog', (_name, style) => {
		const error = rule(style, '.error');
		const ratio = contrast(
			colour(error.color, palette, 'error'),
			colour('var(--mdt-surface)', palette, 'surface')
		);
		expect(ratio, `${scheme}: ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(AAA);
	});

	it.each([
		['flight', dialog],
		['activity', activityDialog]
	])('draws the %s dialog’s frame at least 3:1 against its surface', (_name, style) => {
		const border = /^2px solid (var\(--mdt-[a-z-]+\))$/.exec(rule(style, 'dialog').border ?? '');
		expect(border).not.toBeNull();
		const ratio = contrast(
			colour(border![1], palette, 'frame'),
			colour('var(--mdt-surface)', palette, 'surface')
		);
		expect(ratio, `${scheme}: ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(NON_TEXT);
		// The page, dimmed by the backdrop, is not set to a colour here: global.css draws it.
		expect(Object.keys(rule(style, 'dialog::backdrop'))).toEqual([]);
	});
});

describe('the focus rings', () => {
	// Every ring the Delete button, the icons and the scrolling region show MUST be at least 3px wide
	// and offset at least 1px from what it rings, which keeps it visible on a red fill where the ring
	// colour alone, in the light scheme, is 1.19:1 against it. The Delete button sets no ring of its
	// own (the spec above), so the ring it shows is global.css's `:focus-visible` rule.
	const dark = readPalette().dark;
	const globalCss = withoutComments(readFileSync(GLOBAL_CSS, 'utf8'));

	/** A length in pixels, from a literal or from a variable of the palette. */
	function pixels(value: string | undefined): number {
		const name = /^var\((--mdt-[a-z0-9-]+)\)$/.exec(value ?? '')?.[1];
		const text = name === undefined ? value : dark[name];
		const match = /^(\d+(?:\.\d+)?)px$/.exec(text ?? '');
		expect(match, `${value} is not a length in pixels`).not.toBeNull();
		return Number(match![1]);
	}

	/** The width and the offset of the ring that `style`'s rule for `selector` draws. */
	function ring(style: string, selector: string): { width: number; offset: number } {
		const declarations = rule(style, selector);
		const outline = /^(\S+) solid var\(--mdt-focus\)$/.exec(declarations.outline ?? '');
		expect(outline, `${selector} outline: ${declarations.outline}`).not.toBeNull();
		return { width: pixels(outline![1]), offset: pixels(declarations['outline-offset']) };
	}

	it.each([
		[
			'global.css’s :focus-visible, which the Delete button and every control use',
			globalCss,
			':focus-visible'
		],
		[
			'the flight list’s Edit and Delete icons',
			styleOf('../../routes/flights/+page.svelte'),
			'.action:focus-visible'
		],
		[
			'the flight list’s scrolling region',
			styleOf('../../routes/flights/+page.svelte'),
			'.scroller:focus-visible'
		],
		[
			'the activity list’s Edit and Delete icons',
			styleOf('../../routes/activity/+page.svelte'),
			'.action:focus-visible'
		],
		[
			'the activity list’s scrolling region',
			styleOf('../../routes/activity/+page.svelte'),
			'.scroller:focus-visible'
		]
	])('draws %s at least 3px wide and offset at least 1px', (_name, style, selector) => {
		const { width, offset } = ring(style, selector);
		expect(width).toBeGreaterThanOrEqual(3);
		expect(offset).toBeGreaterThanOrEqual(1);
	});

	it('gives the Delete button no ring of its own, and no rule outside global.css removes one', () => {
		for (const file of FILES) {
			// The page's heading takes focus from script after a delete, and shows no ring: it is not a control.
			expect(styleOf(file).replace(/h1:focus\s*\{[^}]*\}/, ''), file).not.toMatch(
				/outline(?:-style)?\s*:\s*(?:none|0)\b/
			);
		}
		expect(Object.keys(rule(styleOf('./DeleteButton.svelte'), '.delete:focus-visible'))).toEqual(
			[]
		);
	});
});

describe('the lists’ numbers', () => {
	// Every value is fictional: a made-up route on a date far in the future.
	const flight: Flight = {
		id: '3f2b8c1e-9d4a-4e7b-8a6c-0b1d2e3f4a5b',
		airline: 'UA',
		departureDate: '2199-11-30',
		origin: 'ZZA',
		destination: 'ZZB',
		flightNumber: 1234,
		cabin: 'economy',
		fareClass: 'Y',
		priceCents: 10000,
		currency: 'USD',
		pqp: 100,
		pqf: false,
		flownMiles: 5000,
		ticketId: null,
		price: null
	};
	const activity: ActivityRow = {
		id: '3f2b8c1e-9d4a-4e7b-8a6c-0b1d2e3f4a5b',
		activityDate: '2099-01-01',
		description: 'Fictional seat purchase',
		pqpTenths: 125,
		pqf: false,
		annualRecurring: false
	};
	const flightsProps = {
		data: {
			flights: [flight],
			schema: { ok: true as const, version: 8 },
			backup: { status: 'none' as const }
		},
		params: {},
		form: null
	};
	const activityProps = {
		data: {
			activity: [activity],
			schema: { ok: true as const, version: 8 },
			backup: { status: 'none' as const }
		},
		params: {},
		form: null
	};

	/*
		Card #126. RFC 2119 keywords; the capitals are load-bearing. The flight list's first column, Year,
		spans its rows, so a body row's cells MUST NOT be matched to a header by position. Each column's
		alignment is a class on its header and on every one of its cells, and this test names every
		header, so that a column added later fails it instead of taking another column's alignment.
	*/
	const FLIGHT_COLUMNS: Record<string, 'mid' | 'end' | 'num' | 'start'> = {
		Year: 'mid',
		Date: 'mid',
		Route: 'mid',
		Airline: 'mid',
		// A flight number is a label, not a number a reader compares down the column (architect, #122).
		Flight: 'end',
		Cabin: 'mid',
		'Fare class': 'mid',
		Price: 'num',
		PQP: 'num',
		PQF: 'mid',
		'Miles Flown': 'num',
		// The ratios are numbers a reader compares down their column, and the ticket is a link
		// (card #185).
		'PQP per $': 'num',
		'$ per mile': 'num',
		Ticket: 'start',
		Actions: 'start'
	};

	/** Each body row of `body`, as the class of the cell under each header, a spanning cell in each row it spans. */
	function classesByHeader(body: string, headers: string[]): Map<string, string>[] {
		const result: Map<string, string>[] = [];
		for (const tbody of body.matchAll(/<tbody\b[^>]*>([\s\S]*?)<\/tbody>/g)) {
			const spanning: { classes: string; left: number }[] = [];
			for (const tr of tbody[1].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)) {
				const row = new Map<string, string>();
				let column = 0;
				const skipSpanned = () => {
					while (spanning[column]?.left > 0) {
						row.set(headers[column], spanning[column].classes);
						spanning[column].left--;
						column++;
					}
				};
				for (const cell of tr[1].matchAll(/<t[hd]\b([^>]*)>/g)) {
					skipSpanned();
					const classes = /class="([^"]*)"/.exec(cell[1])?.[1] ?? '';
					const span = Number(/rowspan="(\d+)"/.exec(cell[1])?.[1] ?? '1');
					spanning[column] = { classes, left: span - 1 };
					row.set(headers[column], classes);
					column++;
				}
				skipSpanned();
				expect(column, 'a row has as many cells as the header').toBe(headers.length);
				result.push(row);
			}
		}
		return result;
	}

	/*
		Card #129. RFC 2119 keywords; the capitals are load-bearing. The activity list has a Year column
		that spans its rows, as the flight list has, so it MUST be aligned by class in the same way. PQP
		is the one number a reader compares; PQF is Yes or No, so it is centred, as on the flight list
		(architect, on card #129), and so is Annual (card #153). Description is prose, and is left-aligned.
	*/
	const ACTIVITY_COLUMNS: Record<string, 'mid' | 'end' | 'num' | 'start'> = {
		Year: 'mid',
		Date: 'mid',
		Description: 'start',
		PQP: 'num',
		PQF: 'mid',
		Annual: 'mid',
		Actions: 'start'
	};

	/** The header cells of `body`'s table, with their text and their classes. */
	function headerCells(body: string): { text: string; classes: string }[] {
		const thead = /<thead\b[^>]*>([\s\S]*?)<\/thead>/.exec(body)?.[1] ?? '';
		return [...thead.matchAll(/<th\b([^>]*)>([^<]*)<\/th>/g)].map((m) => ({
			text: m[2].trim(),
			classes: /class="([^"]*)"/.exec(m[1])?.[1] ?? ''
		}));
	}

	const alignment = (classes: string) =>
		(['mid', 'end', 'num'] as const).filter((name) => classes.split(/\s+/).includes(name));

	/** Requires every column of `body` to carry the class `columns` names, in its header and every cell. */
	function expectAligned(body: string, columns: Record<string, string>, rowCount: number) {
		const cells = headerCells(body);
		const headers = cells.map((cell) => cell.text);
		// Every header is named, and nothing else is.
		expect(headers.toSorted()).toEqual(Object.keys(columns).toSorted());
		const rows = classesByHeader(body, headers);
		expect(rows).toHaveLength(rowCount);
		for (const [name, wanted] of Object.entries(columns)) {
			const expected = wanted === 'start' ? [] : [wanted];
			const header = cells.find((cell) => cell.text === name)!;
			expect(alignment(header.classes), `the ${name} header`).toEqual(expected);
			rows.forEach((row, index) => {
				expect(alignment(row.get(name) ?? ''), `the ${name} cell of row ${index + 1}`).toEqual(
					expected
				);
			});
		}
		// Exactly one column takes the rest of the width: its header has the class fill.
		return cells.filter((cell) => cell.classes.split(/\s+/).includes('fill')).map((c) => c.text);
	}

	it('aligns every flight list column by its header’s class, found by header text', () => {
		const flights = [
			flight,
			{ ...flight, id: '7c0d1e2f-3a4b-4c5d-9e6f-1a2b3c4d5e6f', departureDate: '2199-01-02' },
			{ ...flight, id: 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d', departureDate: '2198-06-15' }
		];
		const body = render(FlightsPage as never, {
			props: { ...flightsProps, data: { ...flightsProps.data, flights } } as never
		}).body;
		expect(expectAligned(body, FLIGHT_COLUMNS, 3)).toEqual(['Actions']);
	});

	it('aligns every activity list column by its header’s class, found by header text', () => {
		const activities = [
			activity,
			{ ...activity, id: '7c0d1e2f-3a4b-4c5d-9e6f-1a2b3c4d5e6f', activityDate: '2099-01-02' },
			{ ...activity, id: 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d', activityDate: '2098-06-15' }
		];
		const body = render(ActivityPage as never, {
			props: { ...activityProps, data: { ...activityProps.data, activity: activities } } as never
		}).body;
		expect(expectAligned(body, ACTIVITY_COLUMNS, 3)).toEqual(['Description']);
	});

	it('draws both lists’ alignment classes in ListTable, and picks no column by position', () => {
		for (const file of [
			'../../routes/flights/+page.svelte',
			'../../routes/activity/+page.svelte'
		]) {
			const page = readFileSync(new URL(file, import.meta.url), 'utf8');
			// Each list draws its table with the shared ListTable (card #129).
			expect(page, file).toMatch(/<ListTable\b/);
			expect(page, file).not.toMatch(/<table\b/);
			// No rule picks a column by position, and the page centres nothing or sets figures of its own.
			const style = styleOf(file);
			expect(style, file).not.toContain('nth-child');
			expect(style, file).not.toMatch(/text-align\s*:\s*center/);
			expect(style, file).not.toMatch(/tabular-nums|['"]tnum['"]/i);
		}
		const style = styleOf('./ListTable.svelte');
		expect(style).not.toContain('nth-child');
		expect(rule(style, 'table :global(:is(th, td).mid)')).toEqual({ 'text-align': 'center' });
		expect(rule(style, 'table :global(:is(th, td).end)')).toEqual({ 'text-align': 'end' });
		expect(rule(style, 'table :global(:is(th, td).num)')).toEqual({
			'text-align': 'end',
			'font-variant-numeric': 'tabular-nums'
		});
		// Card #122: only the numbers a reader compares are in tabular figures, and no other rule sets them.
		const tabular = [...style.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
			.filter((m) => /tabular-nums|['"]tnum['"]/.test(m[2]))
			.map((m) => m[1].trim());
		expect(tabular).toEqual(['table :global(:is(th, td).num)']);
		expect(rule(style, 'table').width).toBe('100%');
		// Card #129: every cell has the same padding at each side, and one column takes the rest.
		expect(rule(style, 'table :global(:is(th, td))').padding).toBe(
			'var(--mdt-space-1) var(--mdt-space-2)'
		);
		expect(rule(style, 'table :global(th.fill)')).toEqual({ width: '100%' });
		const padded = [...style.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
			.filter((m) => /(?:^|;|\s)padding/.test(m[2]))
			.map((m) => m[1].trim());
		// Card #188: the flight list's Ticket column alone has a narrower padding, from its own variable.
		expect(padded).toEqual(['table :global(:is(th, td))', 'table :global(:is(th, td).ticket)']);
		expect(rule(style, 'table :global(:is(th, td).ticket)')).toEqual({
			'padding-inline': 'var(--mdt-ticket-cell-padding)'
		});
	});

	/*
		Card #130. RFC 2119 keywords; the capitals are load-bearing. The import preview's columns MUST be
		aligned as the same kind of column is on the two lists: Line and each PQP are numbers, Flight is a
		label at the right, Date, Route, each PQF and Carrier in file are centred, and prose is
		left-aligned. The preview is drawn only in a browser, from a file, so this reads the header cells
		in the source; e2e/import-tables.e2e.ts measures every header and cell as WebKit draws it.
	*/
	const PREVIEW_COLUMNS: Record<string, 'mid' | 'end' | 'num' | 'start'> = {
		Line: 'num',
		Date: 'mid',
		Flight: 'end',
		Route: 'mid',
		PQP: 'num',
		'Saved PQP': 'num',
		'Posted PQP': 'num',
		PQF: 'mid',
		'Saved PQF': 'mid',
		'Posted PQF': 'mid',
		'Carrier in file': 'mid',
		'Saved flight': 'start',
		Matches: 'start',
		Description: 'start',
		'Read as': 'start',
		Reason: 'start'
	};
	const IMPORT = '../../routes/flights/import/+page.svelte';

	it('aligns the import preview’s headers as the lists align the same kind of column', () => {
		const page = readFileSync(new URL(IMPORT, import.meta.url), 'utf8');
		const heads = [...page.matchAll(/<thead>([\s\S]*?)<\/thead>/g)].map((m) =>
			headerCells(m[0].replace(/\{[#/][^}]*\}/g, ''))
		);
		// The corrected flights, the bad rows, the flights and the activity, the last two drawn twice.
		expect(heads.map((cells) => cells.length)).toEqual([10, 2, 8, 7]);
		const cells = heads.flat();
		expect(new Set(cells.map((cell) => cell.text))).toEqual(new Set(Object.keys(PREVIEW_COLUMNS)));
		for (const { text, classes } of cells) {
			const wanted = PREVIEW_COLUMNS[text];
			expect(alignment(classes), `the ${text} header`).toEqual(wanted === 'start' ? [] : [wanted]);
			// Each table is as wide as its columns, so no column takes spare width.
			expect(classes.split(/\s+/), `the ${text} header`).not.toContain('fill');
		}
	});

	it('draws the preview’s tables with ListTable, as wide as their columns, all but the bad rows', () => {
		const page = readFileSync(new URL(IMPORT, import.meta.url), 'utf8');
		expect(page.match(/<ListTable\b[^>]*>/g)).toEqual(Array(3).fill('<ListTable fit>'));
		expect(page.match(/<table\b[^>]*>/g)).toEqual(['<table class="bad">']);
		const style = styleOf(IMPORT);
		expect(style).not.toContain('nth-child');
		expect(style).not.toMatch(/text-align\s*:\s*center/);
		expect(rule(styleOf('./ListTable.svelte'), 'table.fit')).toEqual({ width: 'auto' });
	});

	/** Every selector of `style`'s rules, in order. */
	const selectors = (style: string) =>
		[...style.matchAll(/([^{}]+)\{[^{}]*\}/g)].map((m) => m[1].trim().replace(/\s+/g, ' '));

	it('draws the bad rows’ table by ListTable’s own values, with nothing more on either side', () => {
		// Its bar and its cross are scoped rules, which reach only a table the page draws, so the page
		// repeats the rules its two columns need, and they MUST NOT drift from ListTable's. Whole sets of
		// declarations are compared, so that one added to either side fails.
		const bad = styleOf(IMPORT);
		const list = styleOf('./ListTable.svelte');
		const pairs: [ours: string, theirs: string, extra?: Record<string, string>][] = [
			['table.bad caption', 'table :global(caption)'],
			['table.bad :is(th, td)', 'table :global(:is(th, td))'],
			[
				'table.bad thead th',
				'table :global(thead th)',
				// The header of rows that are refused is in the danger colour.
				{ background: 'var(--mdt-danger)', color: 'var(--mdt-on-danger)' }
			],
			['table.bad tbody th', 'table :global(tbody th)'],
			['table.bad :is(th, td).num', 'table :global(:is(th, td).num)']
		];
		for (const [ours, theirs, extra] of pairs) {
			const wanted = rule(list, theirs);
			expect(Object.keys(wanted).length, theirs).toBeGreaterThan(0);
			expect(rule(bad, ours), ours).toEqual({ ...wanted, ...extra });
		}
		// The table itself is as wide as its columns, as a ListTable with `fit` is.
		expect(rule(bad, 'table.bad')).toEqual({ ...rule(list, 'table'), ...rule(list, 'table.fit') });
		// A rule added to ListTable is either repeated above or named here as one that reaches no cell
		// of the bad rows: they have no centred, plain right-aligned, route, filling, year or Ticket cell
		// (card #188), and one body.
		expect(selectors(list).toSorted()).toEqual(
			[
				'table',
				'table.fit',
				...pairs.map(([, theirs]) => theirs),
				'table :global(:is(th, td).mid)',
				'table :global(:is(th, td).end)',
				'table :global(:is(th, td).ticket)',
				'table :global(.route .from), table :global(.route .dest)',
				'table :global(.route .from)',
				'table :global(.route .dest)',
				'table :global(th.fill)',
				'table :global(th.year)',
				'table :global(tbody + tbody)'
			].toSorted()
		);
		// The page's rules for this table are those, the sentence's wrap, the bar and the cross.
		expect(
			selectors(bad)
				.filter((selector) => selector.includes('.bad'))
				.toSorted()
		).toEqual(
			[
				'table.bad',
				...pairs.map(([ours]) => ours),
				'td.prose, table.bad td.prose',
				'table.bad th.mark',
				'table.bad th.mark::before'
			].toSorted()
		);
	});

	it('centres a route on its “to” in ListTable, in boxes as wide as “WWW”, for both pages', () => {
		// 3.1em holds "WWW" in WebKit and in Chromium at 150% zoom (the measurements are beside the
		// rule). The preview's test airports are narrower, so only this and the flight list's e2e see
		// a narrower box.
		const list = styleOf('./ListTable.svelte');
		expect(rule(list, 'table :global(.route .from), table :global(.route .dest)')).toEqual({
			display: 'inline-block',
			width: '3.1em'
		});
		expect(rule(list, 'table :global(.route .from)')).toEqual({ 'text-align': 'end' });
		expect(rule(list, 'table :global(.route .dest)')).toEqual({ 'text-align': 'start' });
		// Neither page has a rule of its own for a route.
		for (const file of ['../../routes/flights/+page.svelte', IMPORT]) {
			expect(styleOf(file), file).not.toMatch(/\.(?:route|from|dest)\b/);
		}
	});
});
