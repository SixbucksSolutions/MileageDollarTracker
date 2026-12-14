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

	// Signal yellow is for the header rule, the logo and Behind pace only (architect, #118).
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
		flownMiles: 5000
	};
	const activity: ActivityRow = {
		id: '3f2b8c1e-9d4a-4e7b-8a6c-0b1d2e3f4a5b',
		activityDate: '2099-01-01',
		description: 'Fictional seat purchase',
		pqpTenths: 125,
		pqf: false
	};
	const flightsProps = {
		data: {
			flights: [flight],
			schema: { ok: true as const, version: 7 },
			backup: { status: 'none' as const }
		},
		params: {},
		form: null
	};
	const activityProps = {
		data: {
			activity: [activity],
			schema: { ok: true as const, version: 7 },
			backup: { status: 'none' as const }
		},
		params: {},
		form: null
	};

	/** The header texts of the table, in order, and the number of cells in its first body row. */
	function columns(body: string): { headers: string[]; cells: number } {
		const thead = /<thead\b[^>]*>([\s\S]*?)<\/thead>/.exec(body)?.[1] ?? '';
		const row = /<tbody\b[^>]*>(?:<!--.*?-->|\s)*<tr\b[^>]*>([\s\S]*?)<\/tr>/.exec(body)?.[1] ?? '';
		return {
			headers: [...thead.matchAll(/<th\b[^>]*>([^<]*)<\/th>/g)].map((m) => m[1].trim()),
			cells: [...row.matchAll(/<t[hd]\b/g)].length
		};
	}

	it.each([
		[
			'activity',
			ActivityPage,
			activityProps,
			'../../routes/activity/+page.svelte',
			['PQP'],
			['PQP']
		]
	] as const)(
		'right-aligns exactly the %s columns whose headers are named, found by header text, and sets the compared ones in tabular figures',
		(_name, Page, props, file, numeric, compared) => {
			const body = render(Page as never, { props: props as never }).body;
			const { headers, cells } = columns(body);
			// The header row and the rows have the same columns, so a position names one column.
			expect(cells).toBe(headers.length);
			const positions = (names: readonly string[]) =>
				names
					.map((text) => {
						expect(headers, `no "${text}" column`).toContain(text);
						return headers.indexOf(text) + 1;
					})
					.toSorted((a, b) => a - b);
			const style = styleOf(file);
			/** The columns, by position, of the selectors of every rule whose declarations match. */
			const columnsWhere = (declaration: RegExp, inColumns: boolean) =>
				[...style.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
					.filter((m) => declaration.test(m[2]) && (!inColumns || m[1].includes(':nth-child(')))
					.flatMap((m) => m[1].split(/,(?![^()]*\))/).map((part) => part.replace(/\s+/g, '')))
					.map((selector) => {
						// Each selector covers the header cell and the body cells of one column, by position.
						const match = /^:is\(th,td\):nth-child\((\d+)\)$/.exec(selector);
						expect(match, `unexpected selector ${selector}`).not.toBeNull();
						return Number(match![1]);
					})
					.toSorted((a, b) => a - b);
			expect(columnsWhere(/text-align\s*:\s*end\s*;/, true)).toEqual(positions(numeric));
			// Card #122: the columns of numbers a reader compares alone are in tabular figures, and no
			// other rule, the table's included, sets them, because Inter's tabular hyphen widens each
			// date.
			expect(columnsWhere(/tabular-nums|['"]tnum['"]/i, false)).toEqual(positions(compared));
			expect(rule(style, 'table').width).toBe('100%');
		}
	);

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

	it('aligns every flight list column by its header’s class, found by header text', () => {
		const flights = [
			flight,
			{ ...flight, id: '7c0d1e2f-3a4b-4c5d-9e6f-1a2b3c4d5e6f', departureDate: '2199-01-02' },
			{ ...flight, id: 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d', departureDate: '2198-06-15' }
		];
		const body = render(FlightsPage as never, {
			props: { ...flightsProps, data: { ...flightsProps.data, flights } } as never
		}).body;
		const thead = /<thead\b[^>]*>([\s\S]*?)<\/thead>/.exec(body)?.[1] ?? '';
		const headerCells = [...thead.matchAll(/<th\b([^>]*)>([^<]*)<\/th>/g)].map((m) => ({
			text: m[2].trim(),
			classes: /class="([^"]*)"/.exec(m[1])?.[1] ?? ''
		}));
		const headers = headerCells.map((cell) => cell.text);
		// Every header is named here, and nothing else is.
		expect(headers.toSorted()).toEqual(Object.keys(FLIGHT_COLUMNS).toSorted());
		const alignment = (classes: string) =>
			(['mid', 'end', 'num'] as const).filter((name) => classes.split(/\s+/).includes(name));
		const rows = classesByHeader(body, headers);
		expect(rows).toHaveLength(3);
		for (const [name, wanted] of Object.entries(FLIGHT_COLUMNS)) {
			const expected = wanted === 'start' ? [] : [wanted];
			const header = headerCells.find((cell) => cell.text === name)!;
			expect(alignment(header.classes), `the ${name} header`).toEqual(expected);
			rows.forEach((row, index) => {
				expect(alignment(row.get(name) ?? ''), `the ${name} cell of row ${index + 1}`).toEqual(
					expected
				);
			});
		}

		const style = styleOf('../../routes/flights/+page.svelte');
		// No rule picks a column by position.
		expect(style).not.toContain('nth-child');
		expect(rule(style, ':is(th, td).mid')).toEqual({ 'text-align': 'center' });
		expect(rule(style, ':is(th, td).end')).toEqual({ 'text-align': 'end' });
		expect(rule(style, ':is(th, td).num')).toEqual({
			'text-align': 'end',
			'font-variant-numeric': 'tabular-nums'
		});
		// Card #122: only the numbers a reader compares are in tabular figures, and no other rule sets them.
		const tabular = [...style.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
			.filter((m) => /tabular-nums|['"]tnum['"]/.test(m[2]))
			.map((m) => m[1].trim());
		expect(tabular).toEqual([':is(th, td).num']);
		expect(rule(style, 'table').width).toBe('100%');
	});
});
