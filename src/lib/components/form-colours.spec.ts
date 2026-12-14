// Checks, from the source alone and with no browser, the parts of the forms, the import and the
// export that the CI contrast check cannot reach (card #119): their styles hold no colour literal,
// a field error and a bad row are marked by more than colour, an invalid field's border stays 3px
// wide in the error colour, and the cabin select's arrow takes its colour from a variable. Each
// check is also run on a copy of the source with one defect put in, and MUST fail on it, so that a
// check which stopped looking would be seen.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { colourLiterals, withoutComments } from '#lib/styles/palette-support.ts';

const FILES = {
	flightForm: new URL('./FlightForm.svelte', import.meta.url),
	activityForm: new URL('./ActivityForm.svelte', import.meta.url),
	airportInput: new URL('./AirportInput.svelte', import.meta.url),
	importPage: new URL('../../routes/flights/import/+page.svelte', import.meta.url),
	exportPage: new URL('../../routes/export/+page.svelte', import.meta.url)
};

const source = Object.fromEntries(
	Object.entries(FILES).map(([name, url]) => [name, readFileSync(url, 'utf8')])
) as Record<keyof typeof FILES, string>;

/** The CSS of a component's `<style>` block, with its comments taken out. */
function styleOf(svelte: string): string {
	const match = /<style>([\s\S]*?)<\/style>/.exec(svelte);
	return match === null ? '' : withoutComments(match[1]);
}

interface Rule {
	selector: string;
	declarations: [property: string, value: string][];
}

/** The rules of a stylesheet that has no nesting and no at-rules, in order. */
function rulesOf(svelte: string): Rule[] {
	return [...styleOf(svelte).matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => ({
		selector: selector.trim().replace(/\s+/g, ' '),
		declarations: [...body.matchAll(/([\w-]+)\s*:\s*([^;]+);?/g)].map(
			([, property, value]) => [property.trim(), value.trim()] as [string, string]
		)
	}));
}

/** Replaces `from` with `to` in `text`, and fails the test if `from` is not there once. */
function mutate(text: string, from: string | RegExp, to = ''): string {
	const changed = text.replace(from, to);
	expect(changed, `The mutation found nothing to change: ${String(from)}`).not.toBe(text);
	return changed;
}

/** (a) Colour literals in the style: a hex colour, a colour function or a named colour. */
function literalProblems(svelte: string): string[] {
	return colourLiterals(styleOf(svelte)).map((literal) => `Colour literal ${literal}`);
}

const ALT = /\/\s*(''|"")\s*$/;

/** The last `content` of the rules whose selector matches, which is the one a browser uses. */
function lastContent(svelte: string, selector: RegExp): string | undefined {
	const values = rulesOf(svelte)
		.filter((rule) => selector.test(rule.selector))
		.flatMap((rule) => rule.declarations.filter(([property]) => property === 'content'))
		.map(([, value]) => value);
	return values.at(-1);
}

/** (b) The field error's `::before` sign, with an empty alternative text. */
function errorMarkerProblems(svelte: string): string[] {
	const content = lastContent(svelte, /\.error::before$/);
	if (content === undefined) return ['The .error::before sign has no content'];
	if (!ALT.test(content))
		return [`The .error::before content has no empty alternative: ${content}`];
	return [];
}

/**
 * (c) The border an invalid field ends with, after every rule that selects `[aria-invalid='true']`
 * is applied in order, as the cascade applies them: 3px or wider, in `--mdt-error`.
 */
function invalidBorderProblems(svelte: string): string[] {
	let width: string | undefined;
	let colour: string | undefined;
	let found = false;
	for (const rule of rulesOf(svelte)) {
		if (!/\[aria-invalid=['"]true['"]\]/.test(rule.selector)) continue;
		for (const [property, value] of rule.declarations) {
			if (property === 'border-width') {
				found = true;
				width = value;
			} else if (property === 'border-color') {
				found = true;
				colour = value;
			} else if (property === 'border') {
				found = true;
				width = /(?:^|\s)(\d*\.?\d+px)(?:\s|$)/.exec(value)?.[1];
				colour = /var\([^)]*\)|#[0-9a-f]+|\b[a-z]+\([^)]*\)/i.exec(value)?.[0];
			}
		}
	}
	if (!found) return ['No rule gives an invalid field a border'];
	const problems = [];
	const pixels =
		width !== undefined && /^\d*\.?\d+px$/.test(width) ? Number.parseFloat(width) : NaN;
	if (!(pixels >= 3))
		problems.push(`An invalid field's border is ${width ?? 'unset'}, not 3px or more`);
	if (colour !== 'var(--mdt-error)') {
		problems.push(`An invalid field's border colour is ${colour ?? 'unset'}, not var(--mdt-error)`);
	}
	return problems;
}

/** (d) The bad row's cross before its line number, with an empty alternative text. */
function badRowMarkerProblems(svelte: string): string[] {
	const content = lastContent(svelte, /\.bad .*::before$/);
	if (content === undefined) return ['A bad row has no ::before cross'];
	const problems = [];
	if (!/\\2715|✕/.test(content)) problems.push(`The bad row's marker is not a cross: ${content}`);
	if (!ALT.test(content))
		problems.push(`The bad row's marker has no empty alternative: ${content}`);
	return problems;
}

/** (e) The cabin select's arrow draws its stroke from a `--mdt-*` variable. */
function chevronProblems(svelte: string): string[] {
	const strokes = rulesOf(svelte)
		.filter((rule) => rule.selector === '.chevron')
		.flatMap((rule) => rule.declarations.filter(([property]) => property === 'stroke'))
		.map(([, value]) => value);
	const stroke = strokes.at(-1);
	if (stroke === undefined) return ['The chevron has no stroke'];
	return /^var\(--mdt-[a-z0-9-]+\)$/.test(stroke)
		? []
		: [`The chevron's stroke is ${stroke}, not a --mdt-* variable`];
}

const WITH_ERROR_SIGN = ['flightForm', 'activityForm', 'airportInput', 'importPage'] as const;
const WITH_INVALID_BORDER = ['flightForm', 'activityForm', 'airportInput'] as const;

describe('the style of the forms, the import and the export', () => {
	it('has a style block in each file that is checked, so that no check looks at nothing', () => {
		for (const name of Object.keys(source) as (keyof typeof FILES)[]) {
			expect(rulesOf(source[name]).length, name).toBeGreaterThan(1);
		}
	});

	it('(a) holds no colour literal in any of the five files', () => {
		for (const name of Object.keys(source) as (keyof typeof FILES)[]) {
			expect(literalProblems(source[name]), name).toEqual([]);
		}
	});

	it('(b) gives a field error a sign before it, with an empty alternative text', () => {
		for (const name of WITH_ERROR_SIGN) expect(errorMarkerProblems(source[name]), name).toEqual([]);
	});

	it('(c) keeps an invalid field’s border 3px or wider, in --mdt-error', () => {
		for (const name of WITH_INVALID_BORDER) {
			expect(invalidBorderProblems(source[name]), name).toEqual([]);
		}
	});

	it('(d) marks a bad row with a cross, with an empty alternative text', () => {
		expect(badRowMarkerProblems(source.importPage)).toEqual([]);
	});

	it('(e) draws the cabin select’s arrow from a variable', () => {
		expect(chevronProblems(source.flightForm)).toEqual([]);
	});

	it('keeps the room for the cabin select’s arrow when it is invalid', () => {
		const rule = rulesOf(source.flightForm).find((r) =>
			r.selector.includes("select[aria-invalid='true']")
		);
		expect(rule?.declarations.find(([property]) => property === 'padding-inline-end')?.[1]).toMatch(
			/^calc\(2\.5rem - 1px\)$/
		);
	});
});

describe('each check fails on the defect it is for', () => {
	it('(a) fails on a hex colour, a colour function and a named colour', () => {
		for (const name of Object.keys(source) as (keyof typeof FILES)[]) {
			const text = source[name];
			expect(
				literalProblems(mutate(text, /(<style>\s*)/, '$1.x { color: #767676; }\n')),
				name
			).not.toEqual([]);
			expect(
				literalProblems(mutate(text, /(<style>\s*)/, '$1.x { color: rgb(1 2 3); }\n')),
				name
			).not.toEqual([]);
			expect(
				literalProblems(mutate(text, /(<style>\s*)/, '$1.x { border: 1px solid red; }\n')),
				name
			).not.toEqual([]);
		}
	});

	it('(a) fails on a literal in place of a variable that is there now', () => {
		expect(literalProblems(mutate(source.flightForm, 'var(--mdt-error)', '#8b0000'))).not.toEqual(
			[]
		);
		expect(
			literalProblems(mutate(source.airportInput, 'var(--mdt-surface)', '#ffffff'))
		).not.toEqual([]);
	});

	it('(a) passes transparent, which is not a colour literal', () => {
		expect(literalProblems(source.airportInput)).toEqual([]);
		expect(source.airportInput).toContain('transparent');
	});

	it('(b) fails when the error sign’s rule is deleted, or loses its empty alternative text', () => {
		for (const name of WITH_ERROR_SIGN) {
			const deleted = mutate(source[name], /\t\.error::before \{[^}]*\}\n/);
			expect(errorMarkerProblems(deleted), name).not.toEqual([]);
			const noAlt = mutate(source[name], /content: '\\26A0\\FE0E\\00A0' \/ '';/, '');
			expect(errorMarkerProblems(noAlt), name).not.toEqual([]);
		}
	});

	it('(c) fails on a 1px invalid border', () => {
		for (const name of WITH_INVALID_BORDER) {
			expect(
				invalidBorderProblems(mutate(source[name], 'border-width: 3px;', 'border-width: 1px;')),
				name
			).not.toEqual([]);
		}
	});

	it('(c) fails on an invalid border that is not in --mdt-error', () => {
		for (const name of WITH_INVALID_BORDER) {
			const text = mutate(
				source[name],
				/(\[aria-invalid='true'\] \{[^}]*)border-color: var\(--mdt-error\);/,
				'$1border-color: var(--mdt-ink);'
			);
			expect(invalidBorderProblems(text), name).not.toEqual([]);
		}
	});

	it('(c) fails on a later border shorthand that overrides it, in a rule or in a rule after it', () => {
		for (const name of WITH_INVALID_BORDER) {
			const inRule = mutate(
				source[name],
				'border-width: 3px;',
				'border-width: 3px;\n\t\tborder: 1px solid var(--mdt-error);'
			);
			expect(invalidBorderProblems(inRule), name).not.toEqual([]);
			const after = mutate(
				source[name],
				/<\/style>/,
				"\t[aria-invalid='true'] {\n\t\tborder: 1px solid var(--mdt-field-border);\n\t}\n</style>"
			);
			expect(invalidBorderProblems(after), name).not.toEqual([]);
		}
	});

	it('(d) fails when the bad row’s cross rule is deleted, or loses its empty alternative text', () => {
		const deleted = mutate(source.importPage, /\ttable\.bad th\.mark::before \{[^}]*\}\n/);
		expect(badRowMarkerProblems(deleted)).not.toEqual([]);
		const noAlt = mutate(source.importPage, /content: '\\2715\\FE0E\\00A0' \/ '';/, '');
		expect(badRowMarkerProblems(noAlt)).not.toEqual([]);
	});

	it('(e) fails on a literal colour on the chevron', () => {
		expect(
			chevronProblems(mutate(source.flightForm, 'stroke: var(--mdt-ink);', 'stroke: #767676;'))
		).not.toEqual([]);
		expect(chevronProblems(mutate(source.flightForm, /\tstroke: var\(--mdt-ink\);\n/))).not.toEqual(
			[]
		);
	});
});
