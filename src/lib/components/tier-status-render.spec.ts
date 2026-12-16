import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import TierStatus from './TierStatus.svelte';
import type { TierStatus as Status } from '../pace-display.ts';
import { withoutComments } from '../styles/palette-support.ts';

const source = readFileSync(new URL('./TierStatus.svelte', import.meta.url), 'utf8');
const css = withoutComments(/<style>([\s\S]*?)<\/style>/.exec(source)?.[1] ?? '');

/** The declarations of every rule that has exactly `selector` in its list, by property. */
function rule(selector: string): Record<string, string> {
	const found = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) =>
		m[1].split(',').some((each) => each.trim() === selector)
	);
	expect(found.length, `No rule ${selector}`).toBeGreaterThan(0);
	return Object.fromEntries(
		found.flatMap((m) =>
			[...m[2].matchAll(/([a-z-]+)\s*:\s*([^;]+);/g)].map((each) => [each[1], each[2].trim()])
		)
	);
}

function html(fields: Partial<Status> = {}, named = true): string {
	const status: Status = {
		tier: 'silver',
		name: 'Silver',
		badge: 'met',
		asOf: 'as of 2097-09-14',
		line: 'Safety margin: 25%',
		...fields
	};
	return render(TierStatus, { props: { status, named } })
		.body.replace(/<!--[\s\S]*?-->/g, '')
		.replace(/ svelte-[a-z0-9]+"/g, '"');
}

/** The text of each paragraph, exactly as its text nodes read. */
const paragraphs = (body: string) =>
	[...body.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/g)].map((m) => m[1].replace(/<[^>]*>/g, ''));

describe('a tier’s badge and line', () => {
	it('reads as the tier, the badge with its date, and then the line, each once', () => {
		const body = html();
		expect(paragraphs(body)).toEqual(['Silver: Met as of 2097-09-14', 'Safety margin: 25%']);
		// A label beside the text would have a screen reader say it twice.
		expect(body).not.toMatch(/aria-|role=|title=/);
	});

	it('has no date and no placeholder for a tier that is not met, and nothing for no line', () => {
		expect(
			paragraphs(html({ badge: 'flyMore', asOf: null, line: 'Projected: 85% of required PQP' }))
		).toEqual(['Silver: Fly more', 'Projected: 85% of required PQP']);
		const bare = html({ name: 'Gold', badge: 'impossible', asOf: null, line: null });
		expect(paragraphs(bare)).toEqual(['Gold: Impossible']);
		expect(bare).not.toContain('class="line"');
		expect(bare).not.toContain('class="as-of"');
	});

	it('leaves the name out where a heading gives it', () => {
		expect(paragraphs(html({}, false))).toEqual(['Met as of 2097-09-14', 'Safety margin: 25%']);
		expect(html({}, false)).not.toContain('<strong');
	});

	it('gives each badge its own class, with its words in normal case', () => {
		const badge = (value: Status['badge']) =>
			/<span class="(badge [^"]*)">([^<]*)<\/span>/.exec(html({ badge: value }))?.slice(1);
		expect((['met', 'onPace', 'flyMore', 'impossible'] as const).map(badge)).toEqual([
			['badge met', 'Met'],
			['badge on-pace', 'On pace'],
			['badge fly-more', 'Fly more'],
			['badge impossible', 'Impossible']
		]);
		expect(rule('.badge')['text-transform']).toBe('uppercase');
	});

	it('draws each badge in its own pair of colours', () => {
		const colours = (selector: string) => [rule(selector).background, rule(selector).color];
		const green = ['var(--mdt-ok)', 'var(--mdt-on-ok)'];
		expect(colours('.badge.met')).toEqual(green);
		expect(colours('.badge.on-pace')).toEqual(green);
		expect(colours('.badge.fly-more')).toEqual(['var(--mdt-signal)', 'var(--mdt-on-signal)']);
		expect(colours('.badge.impossible')).toEqual([
			'var(--mdt-impossible)',
			'var(--mdt-on-impossible)'
		]);
	});

	it('keeps the date and the line in the text colour and out of tabular figures', () => {
		expect(css).not.toMatch(/\.(?:as-of|line|status)[^{]*\{[^}]*(?:^|[;{\s])color:/);
		expect(css).not.toContain('tabular');
	});

	it('gives nothing a fixed width and stops no line from wrapping', () => {
		expect(css).not.toMatch(/(?:^|[;{\s])(?:width|inline-size):\s*\d/);
		expect(css).not.toMatch(/white-space:\s*nowrap/);
	});
});
