// Checks the global stylesheet's palette, its font and its import (card #112). The contrast pairs
// are computed from the values in global.css, so a changed colour that drops a pair below AAA fails
// here before any page is drawn. The CI contrast check (card #114) measures the drawn pages.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, matchesGlob } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { FADE_ANIMATION, FADE_MS } from '../scheme.ts';
import {
	GLOBAL_CSS,
	colourLiterals,
	contrast,
	variables as readVariables,
	withoutComments as strip
} from './palette-support.ts';

const css = readFileSync(GLOBAL_CSS, 'utf8');
const withoutComments = strip(css);

/** The `--mdt-*` declarations of the block whose selector is exactly `selector`. */
function variables(selector: string): Record<string, string> {
	const found = readVariables(css, selector);
	expect(found, `No ${selector} block in global.css`).toBeDefined();
	return found ?? {};
}

/** The stylesheet with its two palette blocks taken out. */
function outsidePalette(): string {
	return withoutComments.replace(/(?<=^|\})\s*:root(?:\[[^\]]*\])?\s*\{[^}]*\}/g, '');
}

const dark = variables(':root');
const light = variables(":root[data-theme='light']");
const schemes = { dark, light };

const HEX = /^#[0-9a-f]{6}$/;
const colourNames = Object.keys(dark).filter((name) => HEX.test(dark[name]));

/**
 * Every pair of a text colour and a background it is drawn on, by variable name. A new text colour
 * or background MUST be added here, so that its pairs are checked.
 */
const TEXT_PAIRS: [string, string][] = [
	['--mdt-ink', '--mdt-page'],
	['--mdt-ink', '--mdt-stripe'],
	['--mdt-ink', '--mdt-surface'],
	['--mdt-ink', '--mdt-hover'],
	['--mdt-ink', '--mdt-field'],
	['--mdt-muted', '--mdt-page'],
	['--mdt-muted', '--mdt-stripe'],
	['--mdt-muted', '--mdt-surface'],
	['--mdt-muted', '--mdt-field'],
	['--mdt-muted', '--mdt-field-disabled'],
	['--mdt-link', '--mdt-page'],
	['--mdt-link', '--mdt-stripe'],
	['--mdt-link', '--mdt-surface'],
	['--mdt-link-visited', '--mdt-page'],
	['--mdt-link-visited', '--mdt-stripe'],
	['--mdt-link-visited', '--mdt-surface'],
	['--mdt-error', '--mdt-page'],
	['--mdt-error', '--mdt-stripe'],
	['--mdt-error', '--mdt-surface'],
	['--mdt-on-navy', '--mdt-navy'],
	['--mdt-on-tab', '--mdt-tab'],
	['--mdt-on-signal', '--mdt-signal'],
	['--mdt-on-ok', '--mdt-ok'],
	['--mdt-on-impossible', '--mdt-impossible'],
	['--mdt-on-danger', '--mdt-danger'],
	['--mdt-on-danger', '--mdt-danger-hover'],
	['--mdt-on-primary', '--mdt-primary'],
	['--mdt-on-primary', '--mdt-primary-hover'],
	['--mdt-on-option-highlight', '--mdt-option-highlight']
];

/**
 * Shapes held to 7:1 as the flight checks have been since v0.06, and shapes held to WCAG 1.4.11's
 * 3:1: the focus ring against what it sits on, a field's border against the field and page, and the
 * pace bar's fills and marks against the page and the empty bar. A mark is under 3:1 on a fill, so
 * it has an edge of the page's colour there, and the pairs of the page with a mark and with each
 * fill are that edge's too.
 */
const SHAPE_PAIRS: [string, string, number][] = [
	['--mdt-check-met', '--mdt-page', 7],
	['--mdt-check-met-tick', '--mdt-check-met', 7],
	['--mdt-check-unmet', '--mdt-page', 7],
	['--mdt-focus', '--mdt-page', 3],
	['--mdt-focus', '--mdt-stripe', 3],
	['--mdt-focus', '--mdt-surface', 3],
	['--mdt-focus', '--mdt-hover', 3],
	['--mdt-focus-on-navy', '--mdt-navy', 3],
	['--mdt-focus-on-navy', '--mdt-tab', 3],
	['--mdt-field-border', '--mdt-field', 3],
	['--mdt-field-border', '--mdt-page', 3],
	['--mdt-field-border', '--mdt-surface', 3],
	// A field marked invalid takes the error colour as its border.
	['--mdt-error', '--mdt-field', 3],
	['--mdt-error', '--mdt-page', 3],
	['--mdt-error', '--mdt-surface', 3],
	['--mdt-bar-flown', '--mdt-page', 3],
	['--mdt-bar-flown', '--mdt-bar-track', 3],
	['--mdt-bar-projected', '--mdt-page', 3],
	['--mdt-bar-projected', '--mdt-bar-track', 3],
	['--mdt-bar-mark', '--mdt-page', 3],
	['--mdt-bar-mark', '--mdt-bar-track', 3]
];

describe('the contrast formula', () => {
	it('gives 21:1 for black on white and 1:1 for a colour on itself', () => {
		expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
		expect(contrast('#0e1f38', '#0e1f38')).toBe(1);
	});

	it('finds a known pair below AAA, so a pass below means something', () => {
		// The dark mockup's first On pace badge, which the architect's audit failed (#111).
		expect(contrast('#ffffff', '#2e7d32')).toBeLessThan(7);
		expect(contrast('#ffffff', '#2e7d32')).toBeCloseTo(5.13, 2);
	});
});

describe('the palette', () => {
	it('sets every colour variable in both schemes, as a six-digit hex value', () => {
		expect(colourNames.length).toBeGreaterThan(20);
		const lightColours = Object.keys(light).filter((name) => HEX.test(light[name]));
		expect(lightColours.sort()).toEqual([...colourNames].sort());
		expect(Object.keys(light).sort()).toEqual(
			Object.keys(dark)
				.filter((name) => name in light)
				.sort()
		);
	});

	it('names only variables that the palette sets', () => {
		const used = new Set(
			[...TEXT_PAIRS.flat(), ...SHAPE_PAIRS.flatMap(([a, b]) => [a, b])].filter((name) =>
				name.startsWith('--mdt-')
			)
		);
		for (const name of used) expect(colourNames, name).toContain(name);
	});

	it('sets every variable that the stylesheet uses', () => {
		const used = [...outsidePalette().matchAll(/var\((--mdt-[a-z0-9-]+)\)/g)].map((m) => m[1]);
		expect(used.length).toBeGreaterThan(20);
		for (const name of used) expect(Object.keys(dark), name).toContain(name);
	});

	it('keeps the adopted mockup’s values (#112)', () => {
		expect(light).toMatchObject({
			'--mdt-page': '#ffffff',
			'--mdt-ink': '#0e1f38',
			'--mdt-muted': '#44516a',
			'--mdt-signal': '#f5b700',
			'--mdt-on-signal': '#0e1f38',
			'--mdt-ok': '#1b5e20',
			'--mdt-on-ok': '#ffffff'
		});
		expect(dark).toMatchObject({
			'--mdt-page': '#0b1424',
			'--mdt-ink': '#e6ebf2',
			'--mdt-muted': '#a9b4c6',
			'--mdt-tab': '#22375c',
			'--mdt-stripe': '#101c31',
			'--mdt-navy': '#050b16',
			'--mdt-ok': '#1b5e20',
			'--mdt-on-ok': '#ffffff'
		});
	});

	for (const [scheme, palette] of Object.entries(schemes)) {
		it(`meets AAA, 7:1, for every text pair in the ${scheme} scheme`, () => {
			for (const [text, background] of TEXT_PAIRS) {
				const ratio = contrast(palette[text], palette[background]);
				expect(ratio, `${text} on ${background}: ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(7);
			}
		});

		it(`keeps the checks at 7:1 and the focus ring, field borders and pace bar at 3:1 in the ${scheme} scheme`, () => {
			for (const [shape, background, minimum] of SHAPE_PAIRS) {
				const ratio = contrast(palette[shape], palette[background]);
				expect(ratio, `${shape} on ${background}: ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(
					minimum
				);
			}
		});
	}

	it('draws Impossible in the light gray on dark gray Terry saw, in both schemes (#141)', () => {
		for (const palette of [dark, light]) {
			expect(palette).toMatchObject({
				'--mdt-impossible': '#363d48',
				'--mdt-on-impossible': '#d3d8e0'
			});
		}
		expect(contrast(dark['--mdt-on-impossible'], dark['--mdt-impossible'])).toBeCloseTo(7.65, 2);
	});

	it('never draws signal yellow as text', () => {
		expect(withoutComments).not.toMatch(/(?:^|[;{\s])color:\s*var\(--mdt-signal\)/);
	});

	it('writes no colour outside the two palette blocks', () => {
		expect(colourLiterals(outsidePalette())).toEqual([]);
	});
});

describe('the colour-literal finder', () => {
	it('finds hex, colour functions and named colours', () => {
		expect(
			colourLiterals(
				'a { color: gray; background: #fff; border-color: rgb(0 0 0); } ' +
					'b { color: oklch(50% 0.1 200); fill: lab(50 0 0); stroke: color-mix(in srgb, red, blue); } ' +
					'c { outline-color: hsl(0 0% 0%); }'
			)
		).toEqual(['gray', '#fff', 'rgb(', 'oklch(', 'lab(', 'color-mix(', 'red', 'blue', 'hsl(']);
	});

	it('passes keywords that are not literal colours, and words outside a value', () => {
		expect(
			colourLiterals(
				'.white-space, td.red { white-space: nowrap; background: transparent; color: currentColor; ' +
					'fill: CanvasText; stroke: Canvas; border-color: inherit; outline: 3px solid var(--mdt-focus); ' +
					"font-family: 'Inter', system-ui, sans-serif; }"
			)
		).toEqual([]);
	});
});

/**
 * The scoped rules that card #112 moved onto the palette (the architect's ruling of 2026-12-14),
 * each with the property, the variable it MUST use, and the file it lives in, under src/.
 */
const MOVED_RULES: [string, string, string, string][] = [
	['routes/flights/+page.svelte', '.action:hover', 'background', '--mdt-hover'],
	['routes/flights/+page.svelte', '.action:focus-visible', 'outline', '--mdt-focus'],
	['routes/activity/+page.svelte', '.action:hover', 'background', '--mdt-hover'],
	['routes/activity/+page.svelte', '.action:focus-visible', 'outline', '--mdt-focus'],
	['routes/flights/import/+page.svelte', '.error', 'color', '--mdt-error'],
	['lib/components/FlightForm.svelte', '.error', 'color', '--mdt-error'],
	['lib/components/ActivityForm.svelte', '.error', 'color', '--mdt-error'],
	['lib/components/AirportInput.svelte', '.error', 'color', '--mdt-error'],
	['lib/components/DeleteFlightConfirm.svelte', '.error', 'color', '--mdt-error'],
	['lib/components/DeleteActivityDialog.svelte', '.error', 'color', '--mdt-error'],
	['lib/components/FlightForm.svelte', "[aria-invalid='true']", 'border-color', '--mdt-error'],
	['lib/components/ActivityForm.svelte', "[aria-invalid='true']", 'border-color', '--mdt-error'],
	['lib/components/AirportInput.svelte', "[aria-invalid='true']", 'border-color', '--mdt-error'],
	['lib/components/AirportInput.svelte', 'li.highlight', 'background', '--mdt-option-highlight'],
	['lib/components/AirportInput.svelte', 'li.highlight', 'color', '--mdt-on-option-highlight'],
	['lib/components/FlightChecks.svelte', '.box.filled', 'fill', '--mdt-check-met'],
	['lib/components/FlightChecks.svelte', '.box.outlined', 'stroke', '--mdt-check-unmet'],
	['lib/components/FlightChecks.svelte', '.tick.on-fill', 'stroke', '--mdt-check-met-tick'],
	['lib/components/FlightChecks.svelte', '.tick.on-page', 'stroke', '--mdt-check-unmet']
];

describe('the scoped rules moved onto the palette', () => {
	const src = fileURLToPath(new URL('../..', import.meta.url));

	/** The first rule in `file`'s style whose selector is exactly `selector`, outside any media query. */
	function ruleBody(file: string, selector: string): string | undefined {
		const style = strip(readFileSync(join(src, file), 'utf8').split('<style>')[1] ?? '');
		const outer = style.split('@media')[0];
		const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
		return new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(outer)?.[1];
	}

	for (const [file, selector, property, variable] of MOVED_RULES) {
		it(`gives ${selector} in ${file} its ${property} from ${variable}, with no colour literal`, () => {
			const body = ruleBody(file, selector);
			expect(body, `No ${selector} rule in ${file}`).toBeDefined();
			const value = new RegExp(`(?:^|[;{\\s])${property}:\\s*([^;]+);`).exec(body ?? '')?.[1];
			expect(value).toContain(`var(${variable})`);
			expect(colourLiterals(`x {${body ?? ''}}`)).toEqual([]);
		});
	}

	it('leaves no colour literal anywhere in FlightChecks, whose forced colours are system colours', () => {
		const style = readFileSync(join(src, 'lib/components/FlightChecks.svelte'), 'utf8').split(
			'<style>'
		)[1];
		expect(colourLiterals(style)).toEqual([]);
		expect(style).toMatch(/CanvasText/);
	});
});

describe('the rules shared with the scheme script (card #113)', () => {
	it('draws dark with no data-theme attribute, and light only under data-theme="light"', () => {
		expect(withoutComments).toMatch(/(?:^|\})\s*:root\s*\{[^}]*color-scheme:\s*dark;/);
		expect(withoutComments).toMatch(/:root\[data-theme='light'\]\s*\{[^}]*color-scheme:\s*light;/);
		expect(withoutComments).not.toMatch(/data-theme='dark'|data-theme="dark"/);
	});

	it('hides the body while the html element has the class mdt-loading', () => {
		expect(withoutComments).toMatch(/html\.mdt-loading body\s*\{\s*visibility:\s*hidden;\s*\}/);
	});

	it("fades the body in over scheme.ts's FADE_MS once the class is off, and not under reduced motion", () => {
		const squeeze = (text: string) => text.replace(/\s+/g, '');
		const rules = squeeze(withoutComments);
		expect(rules).toContain(
			squeeze(`
				html[data-theme]:not(.mdt-loading) body {
					animation: ${FADE_ANIMATION} ${FADE_MS}ms ease-out;
				}
				@keyframes ${FADE_ANIMATION} {
					from {
						opacity: 0;
					}
				}
				@media (prefers-reduced-motion: reduce) {
					html[data-theme]:not(.mdt-loading) body {
						animation-duration: 0s;
					}
				}
			`)
		);
		// No other rule animates anything but the cross-fade's pseudo-elements, so nothing else can
		// start or restart the fade.
		expect(rules.match(/animation[a-z-]*:/g)).toEqual([
			'animation:',
			'animation-duration:',
			'animation-duration:',
			'animation-timing-function:',
			'animation-duration:'
		]);
		expect(rules.match(/@keyframes/g)).toHaveLength(1);
	});

	it("cross-fades a scheme change over scheme.ts's FADE_MS, with an ease curve, and at once under reduced motion (#127)", () => {
		const squeeze = (text: string) => text.replace(/\s+/g, '');
		const rules = squeeze(withoutComments);
		const pictures =
			'::view-transition-group(root),::view-transition-old(root),::view-transition-new(root)';
		expect(rules).toContain(
			`${pictures}{animation-duration:${FADE_MS}ms;animation-timing-function:ease;}`
		);
		const reduced = [
			...rules.matchAll(/@media\(prefers-reduced-motion:reduce\)\{((?:[^{}]*\{[^{}]*\})*)\}/g)
		]
			.map((match) => match[1])
			.join('');
		expect(reduced).toContain(`${pictures}{animation-duration:0s;}`);
		// Only the root takes part, so no element is pictured apart from the page.
		expect(rules).not.toMatch(/view-transition-name/);
		// No CSS transition on the html element or the body would animate a scheme change outside the
		// view transition, which would read the new colours half-way.
		for (const [, selectors, body] of rules.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
			if (
				/(?:^|,)(?:html|body|:root)(?:[[:.\s]|$)/.test(selectors) ||
				/(?:^|,)[^,]*\b(?:html|body)$/.test(selectors)
			) {
				expect(body, selectors).not.toMatch(/(?:^|;)transition(?:-[a-z]+)?:/);
			}
		}
		expect(
			rules.match(/::view-transition-[a-z-]+\(([^)]*)\)/g)?.every((p) => p.endsWith('(root)'))
		).toBe(true);
	});
});

describe('Inter', () => {
	const face = /@font-face\s*\{([^}]*)\}/.exec(withoutComments)?.[1] ?? '';

	it('is one variable face, blocked until it loads', () => {
		expect(withoutComments.match(/@font-face/g)).toHaveLength(1);
		expect(face).toMatch(/font-family:\s*'Inter';/);
		expect(face).toMatch(/font-weight:\s*100 900;/);
		expect(face).toMatch(/font-display:\s*block;/);
	});

	it('comes from the file beside this stylesheet, never a font service', () => {
		const src = /src:\s*url\('([^']+)'\)\s*format\('woff2'\);/.exec(face)?.[1];
		expect(src).toBe('./fonts/inter-latin-wght-normal.woff2');
		const file = new URL(src ?? '', import.meta.url);
		expect(existsSync(file)).toBe(true);
		// A woff2 file starts with the signature wOF2.
		expect(readFileSync(file).subarray(0, 4).toString('latin1')).toBe('wOF2');
		expect(withoutComments).not.toMatch(/https?:|\/\/fonts\.|@import/);
	});

	it('has its licence, the SIL Open Font License 1.1, beside it', () => {
		const licence = readFileSync(new URL('./fonts/OFL.txt', import.meta.url), 'utf8');
		expect(licence).toContain('The Inter Project Authors');
		expect(licence).toContain('SIL OPEN FONT LICENSE Version 1.1');
	});

	it('is the body’s first font, in its proportional figures', () => {
		expect(dark['--mdt-font']).toMatch(/^'Inter',/);
		expect(withoutComments).toMatch(/body\s*\{[^}]*font-family:\s*var\(--mdt-font\);/);
		// Card #122: Inter's tabular figures widen its hyphen, so the body MUST NOT have them.
		expect(withoutComments).toMatch(/(?:^|\})\s*body\s*\{/);
		expect(withoutComments).not.toMatch(/(?:^|\})\s*body\s*\{[^}]*(?:font-variant|tnum)/i);
	});
});

/*
	Cards #122 and #146. RFC 2119 keywords; the capitals are load-bearing. With tabular figures, Inter
	draws its hyphen at a figure's width, which widens it in a date or a label, and draws its period,
	comma and colon narrower. Numbers that a reader compares down a column or a list, such as a price,
	PQP or miles, MUST be in tabular figures, so that their digits line up. They MUST be set only on the
	number itself, which in a table is its cell, and on that column's header, and MUST NOT be set on the
	body, prose, a whole table or list, a date, a label such as a flight number, or a definition list's
	values as a whole, which hold words too. `NUMBER_CELLS` names every rule allowed to set them, by
	file and selector, and the scan MUST find exactly those. e2e/figures.e2e.ts measures the widths in
	WebKit, and e2e/years-sum.e2e.ts the digits' places on /years.
*/
describe('tabular figures (cards #122 and #146)', () => {
	const src = fileURLToPath(new URL('../..', import.meta.url));

	/**
	 * Every selector allowed to set tabular figures, by path from src. A new column or list of numbers
	 * MUST be added here by name.
	 */
	const NUMBER_CELLS: Record<string, string[]> = {
		// The flight and activity lists' cells with the class num: Price, PQP and Miles Flown on the
		// flight list, and PQP on the activity list. Each list's Year column spans its rows, so a
		// position does not name a column there (cards #126 and #129); list-colours.spec.ts requires
		// the class on exactly those columns' headers and cells, found by header text.
		'lib/components/ListTable.svelte': ['table :global(:is(th, td).num)'],
		// The import preview's table of bad rows, whose line numbers have the class num. Its other tables
		// are ListTable's (card #130). The test below names every cell with the class.
		'routes/flights/import/+page.svelte': ['table.bad :is(th, td).num'],
		// The numbers that line up in a list on /years: the PQP sum, and each tier's Needed and Earned
		// (card #146). A list whose rows are words has the class words, and a count is in no such list.
		// The typical PQP of each row of what is to book, its figure alone and not its words (card #176).
		// The cost of each cabin's trips shares the typical PQP's rule, as it is a figure of its own too
		// (card #186), and the number cells of the table of flight costs (card #186).
		'routes/years/[[year]]/+page.svelte': [
			'.numbers:not(.words) .number',
			'.figured .figure',
			'.costs td.num'
		],
		// A tier's chance beside its badge on /years, its figure alone and not its words (card #173).
		'lib/components/TierStatus.svelte': ['.chance .figure'],
		// The figures of the ratios block on a flight's page, each figure alone and not its label
		// (card #185).
		'lib/components/FlightForm.svelte': ['.ratios .figure']
	};

	/**
	 * The import preview's cells that MAY carry the class num, by their content: the line numbers,
	 * the PQP and their headers. A date, a flight, a route or any other text MUST NOT.
	 */
	const IMPORT_NUMBER_CELLS = [
		'Line',
		'PQP',
		'Saved PQP',
		'Posted PQP',
		'{entry.line}',
		'{row.line}',
		'{formatCount(entry.flight.pqp)}',
		'{formatCount(entry.savedPqp)}',
		'{formatPqpCell(entry.activity.pqpTenths)}'
	];

	/** Every stylesheet in src, by path from src: global.css, and each Svelte file's style block. */
	function stylesheets(dir: string): [string, string][] {
		return readdirSync(dir).flatMap((name): [string, string][] => {
			const path = join(dir, name);
			if (statSync(path).isDirectory()) return stylesheets(path);
			const text = /\.(css|svelte)$/.test(name) ? readFileSync(path, 'utf8') : '';
			const style = name.endsWith('.svelte')
				? [...text.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]).join('\n')
				: text;
			return style === '' ? [] : [[path.slice(src.length), strip(style)]];
		});
	}

	/** The selectors of each rule in `style` that sets tabular figures, by any property or case. */
	function tabularSelectors(style: string): string[] {
		return [...style.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
			.filter((m) => /tabular-nums|['"]tnum['"]/i.test(m[2]))
			.flatMap((m) => m[1].split(/,(?![^()]*\))/))
			.map((selector) => selector.trim().replace(/\s+/g, ' '));
	}

	/** The selectors in the stylesheet at `path` that set tabular figures and are not named. */
	function unnamed(path: string, style: string): string[] {
		const allowed = NUMBER_CELLS[path] ?? [];
		return tabularSelectors(style).filter((selector) => !allowed.includes(selector));
	}

	it.each([
		['body', 'lib/styles/global.css'],
		[':root', 'lib/styles/global.css'],
		['*', 'lib/styles/global.css'],
		['main', 'routes/+layout.svelte'],
		['footer', 'routes/+layout.svelte'],
		[':global(body)', 'routes/+layout.svelte'],
		['table', 'routes/flights/+page.svelte'],
		['td', 'routes/flights/+page.svelte'],
		[':is(th, td)', 'routes/flights/+page.svelte'],
		[':is(th, td):nth-child(1)', 'routes/flights/+page.svelte'],
		[':is(th, td):nth-child(4)', 'routes/flights/+page.svelte'],
		['tbody th', 'routes/activity/+page.svelte'],
		['table.bad', 'routes/flights/import/+page.svelte'],
		['td.num', 'routes/flights/+page.svelte'],
		['dd', 'routes/years/[[year]]/+page.svelte'],
		['.number', 'routes/years/[[year]]/+page.svelte'],
		['.numbers', 'routes/years/[[year]]/+page.svelte'],
		['.numbers .number', 'routes/years/[[year]]/+page.svelte'],
		['.numbers.words .number', 'routes/years/[[year]]/+page.svelte'],
		['.count .number', 'routes/years/[[year]]/+page.svelte'],
		['.computer-only', 'routes/years/[[year]]/+page.svelte'],
		['dd', 'lib/components/DeleteActivityDialog.svelte'],
		['.label', 'lib/components/FlightChecks.svelte']
	])('refuses tabular figures on %s in %s', (selector, path) => {
		expect(unnamed(path, `${selector} {\n\tfont-variant-numeric: tabular-nums;\n}`)).toEqual([
			selector
		]);
	});

	it('finds them in any case and by font-variant or font-feature-settings too', () => {
		expect(
			tabularSelectors(
				'main { FONT-VARIANT-NUMERIC: TABULAR-NUMS; }\n' +
					'table { font-variant: tabular-nums; }\n' +
					"body { font-feature-settings: 'TNUM'; }"
			)
		).toEqual(['main', 'table', 'body']);
	});

	it('sets them on exactly the named numbers, in every stylesheet', () => {
		const sheets = stylesheets(src);
		expect(sheets.map(([path]) => path)).toContain('lib/styles/global.css');
		expect(sheets.map(([path]) => path)).toContain('routes/years/[[year]]/+page.svelte');
		const found = Object.fromEntries(
			sheets
				.map(([path, style]): [string, string[]] => [path, tabularSelectors(style)])
				.filter(([, selectors]) => selectors.length > 0)
		);
		expect(found).toEqual(NUMBER_CELLS);
	});

	it('gives the import preview’s class num only to its number cells', () => {
		const page = readFileSync(join(src, 'routes/flights/import/+page.svelte'), 'utf8');
		const markup = page.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '');
		// Each opening tag with num in its class, and its content up to its closing tag.
		const marked = [
			...markup.matchAll(/<(\w+)\b[^>]*\bclass\s*=\s*["'{][^"'}]*\bnum\b[^>]*>/gi)
		].map((m) => {
			const rest = markup.slice((m.index ?? 0) + m[0].length);
			return { tag: m[1].toLowerCase(), content: rest.slice(0, rest.indexOf(`</${m[1]}>`)).trim() };
		});
		expect(marked.length).toBeGreaterThan(0);
		for (const { tag, content } of marked) {
			expect(['th', 'td'], `<${tag}> has the class num`).toContain(tag);
			expect(IMPORT_NUMBER_CELLS, `a cell holding ${content} has the class num`).toContain(content);
		}
		// Every number cell is marked, so that the list above is not wider than the page.
		expect(new Set(marked.map(({ content }) => content))).toEqual(new Set(IMPORT_NUMBER_CELLS));
	});
});

describe('the import', () => {
	const src = fileURLToPath(new URL('../..', import.meta.url));

	function sources(dir: string): string[] {
		return readdirSync(dir).flatMap((name) => {
			const path = join(dir, name);
			if (statSync(path).isDirectory()) return sources(path);
			return /\.(svelte|ts|js|css)$/.test(name) && !/\.spec\.ts$/.test(name) ? [path] : [];
		});
	}

	/**
	 * A pattern that finds an import of a path ending in `name`: a JavaScript import, with or
	 * without bindings, a dynamic `import()`, or a CSS `@import`, with or without `url()` and quotes,
	 * and with or without a query suffix such as `?url` or `?inline` (card #120). Each of these
	 * would load the file again or give its contents to another module.
	 */
	function importPattern(name: string): RegExp {
		const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
		return new RegExp(
			`(?:import\\s*\\(?\\s*(?:[^;]*from\\s*)?|@import\\s*(?:url\\(\\s*)?)['"]?[^'"()\\s]*${escaped}(?:\\?[^'")\\s]*)?['"]?\\)?`
		);
	}

	/**
	 * `code` without its comments: block, line and HTML comments. It reads quoted strings on one
	 * line first and keeps them whole, so that a comment opener inside a string, such as `' /*'`
	 * or `'<!--'`, opens no comment and a URL or a glob such as `'./**\/*.css'` is kept. A block or
	 * line comment also only opens after the start of a line, white space or punctuation that ends
	 * code. A prose comment that names a file is not an import.
	 */
	function withoutCodeComments(code: string): string {
		return code.replace(
			/(['"`])(?:\\.|(?!\1)[^\\\n])*\1|<!--[\s\S]*?-->|(^|[\s;,{}()[\]])(?:\/\*[\s\S]*?\*\/|\/\/.*$)/gm,
			(match: string, quote?: string, lead?: string) => (quote !== undefined ? match : (lead ?? ''))
		);
	}

	/** The patterns that each `import.meta.glob` call in `code` names, its exclusions included. */
	function globPatterns(code: string): string[][] {
		const calls = code.matchAll(
			/import\.meta\.glob(?:Eager)?\s*(?:<[^>]*>)?\s*\(\s*(\[[^\]]*\]|(['"`])[^'"`]*\2)/g
		);
		return [...calls].map(([, args]) =>
			[...args.matchAll(/['"`]([^'"`]+)['"`]/g)].map((m) => m[1])
		);
	}

	/**
	 * Whether an `import.meta.glob` with these patterns, in the file at `path`, loads the file at
	 * `target`. A pattern is relative to the file, to the project's root when it starts with `/`, or
	 * to `src/lib` when it starts with `#lib/` or `$lib/`, as Vite resolves them.
	 */
	function globLoads(path: string, patterns: string[], target: string): boolean {
		const resolved = (pattern: string) =>
			pattern.startsWith('/')
				? join(src, '..', pattern)
				: /^[#$]lib\//.test(pattern)
					? join(src, 'lib', pattern.slice(5))
					: join(dirname(path), pattern);
		const included = patterns.filter((p) => !p.startsWith('!'));
		const excluded = patterns.filter((p) => p.startsWith('!')).map((p) => p.slice(1));
		return (
			included.some((p) => matchesGlob(target, resolved(p))) &&
			!excluded.some((p) => matchesGlob(target, resolved(p)))
		);
	}

	/**
	 * The source files, outside the specs, that import a path ending in `file`, or whose
	 * `import.meta.glob` loads the file at `target`, with their comments left out.
	 */
	function importersOf(file: string, target = join(src, 'lib/styles', file)): string[] {
		const pattern = importPattern(file);
		return sources(src)
			.filter((path) => {
				const code = withoutCodeComments(readFileSync(path, 'utf8'));
				return (
					pattern.test(code) ||
					globPatterns(code).some((patterns) => globLoads(path, patterns, target))
				);
			})
			.map((path) => path.slice(src.length));
	}

	it('is made once, by the root layout', () => {
		expect(importersOf('global.css')).toEqual(['routes/+layout.svelte']);
		expect(readFileSync(join(src, 'routes/+layout.svelte'), 'utf8')).toContain(
			"import '#lib/styles/global.css';"
		);
	});

	it.each([
		['an import with bindings', "import styles from './global.css';"],
		['a bare import', "import '../../lib/styles/global.css';"],
		['a CSS @import of a quoted url()', "@import url('./global.css');"],
		['a CSS @import of a string', "@import './global.css';"],
		['a dynamic import()', "await import('./global.css');"],
		['a dynamic import() with spaces', 'import ( "#lib/styles/global.css" )'],
		['a CSS @import of an unquoted url()', '@import url(./global.css);'],
		['an import with the ?url suffix', "import href from './global.css?url';"],
		['an import with the ?inline suffix', "import css from './global.css?inline';"],
		['a dynamic import() with a suffix', "import('./global.css?inline')"]
	])('finds %s', (_, line) => {
		expect(importPattern('global.css').test(line)).toBe(true);
	});

	it('finds a dynamic import() of palette-support, with or without its extension', () => {
		expect(importPattern('palette-support.ts').test("import('./palette-support.ts')")).toBe(true);
		expect(importPattern('palette-support').test("import('$lib/styles/palette-support')")).toBe(
			true
		);
	});

	it.each([
		['a line comment', '// Only the root layout MAY import global.css.'],
		['a block comment', '/* A page MUST NOT import global.css itself. */'],
		['a JSDoc comment', '/**\n * Imports global.css once.\n */'],
		['an HTML comment', '<!-- @import url(./global.css) is not used here. -->']
	])('does not take %s for an import', (_, line) => {
		expect(importPattern('global.css').test(withoutCodeComments(line))).toBe(false);
	});

	it.each([
		['a block comment opener', "const a = ' /*'; import './global.css'; const b = '*/';"],
		['an HTML comment opener', 'const a = "<!--"; import \'./global.css\'; const b = "-->";'],
		['a line comment opener', "const a = ' //'; import './global.css';"]
	])('keeps an import after %s inside a string', (_, code) => {
		expect(importPattern('global.css').test(withoutCodeComments(code))).toBe(true);
	});

	it('keeps code after a URL or a glob in a string when it leaves comments out', () => {
		const code = "fetch('https://example.test/a'); import './global.css'; // a note";
		expect(importPattern('global.css').test(withoutCodeComments(code))).toBe(true);
		const glob = "import.meta.glob('./**/*.css') /* note */";
		expect(globPatterns(withoutCodeComments(glob))).toEqual([['./**/*.css']]);
	});

	const STYLES = join(src, 'lib/styles');
	const GLOBAL = join(STYLES, 'global.css');

	it.each([
		['the file by its path', "import.meta.glob('./global.css')", 'lib/styles/a.ts'],
		['a pattern from the root', "import.meta.glob('/src/lib/**/*.css')", 'routes/a.ts'],
		['a pattern through #lib', "import.meta.glob('#lib/styles/*', { eager: true })", 'a.ts'],
		[
			'a type argument and braces',
			"import.meta.glob<string>('../styles/*.{css,ts}')",
			'lib/x/a.ts'
		],
		['an array', "import.meta.glob(['./*.svg', './*.css'])", 'lib/styles/a.ts'],
		['import.meta.globEager', "import.meta.globEager('./global.css')", 'lib/styles/a.ts']
	])('finds an import.meta.glob of %s', (_, code, file) => {
		const loads = globPatterns(code).some((p) => globLoads(join(src, file), p, GLOBAL));
		expect(loads).toBe(true);
	});

	it.each([
		['another type of file', "import.meta.glob('./*.svg')", 'lib/styles/a.ts'],
		['another folder', "import.meta.glob('/src/routes/**/*.css')", 'routes/a.ts'],
		[
			'a pattern that excludes it',
			"import.meta.glob(['./*.css', '!./global.css'])",
			'lib/styles/a.ts'
		]
	])('does not take an import.meta.glob of %s for an import', (_, code, file) => {
		const loads = globPatterns(code).some((p) => globLoads(join(src, file), p, GLOBAL));
		expect(loads).toBe(false);
	});

	it('does not take a URL built from the path for an import', () => {
		const line = "readFileSync(new URL('./global.css', import.meta.url))";
		expect(importPattern('global.css').test(line)).toBe(false);
	});

	it('keeps palette-support.ts for the specs: no other source file imports it', () => {
		expect(importersOf('palette-support.ts')).toEqual([]);
		expect(importersOf('palette-support', join(src, 'lib/styles/palette-support.ts'))).toEqual([]);
	});
});
