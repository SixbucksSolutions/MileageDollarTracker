// Proves that scripts/check-contrast.js fails where it MUST, and passes where it MUST (card #114).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// The verdict is run on a known pair below AAA, `#ffffff` on `#2e7d32` at 5.13:1, first as colours
// and then on a page fixture in WebKit, and each MUST fail. The other fixtures are the ways a page
// could hide a low contrast from a check that reads styles naively: a translucent background over a
// dark page, `opacity` on an ancestor, a transparent or overridden text colour, a gradient or image,
// an element positioned under or over the text, a modal dialog, a placeholder, a control's value,
// generated content, scaled text, text below the fold or scrolled out of a container, and inert
// content. Each fixture is fictional. The browser is WebKit, as in the check; CI installs it before
// it runs the tests.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { webkit } from '@playwright/test';
import {
	CANARY_HTML,
	PATHS_CHECKED,
	TARGETS,
	describeFailure,
	fails,
	failures,
	formatRatio,
	backgroundImageKind,
	hasInsetShadow,
	HEADINGS,
	judgeRun,
	SOLID_FILL_RULE,
	judgePair,
	measure,
	parseColor,
	runsAt,
	shortText,
	unjudgedTexts
} from './check-contrast.js';
import { readFileSync } from 'node:fs';
import { reportTierStatus } from '../src/lib/pace-display.ts';
import { parseYearReports } from '../src/lib/years-reads.ts';
import { PATHS, SEED_YEAR_FILE, TICKET_ID, seededAddress } from './page-paths.js';

describe('the verdict on a colour pair', () => {
	it('fails #ffffff on #2e7d32, at 5.13:1 against the 7:1 that AAA needs', () => {
		const verdict = judgePair({ fg: '#ffffff', bg: '#2e7d32' });
		expect(verdict.ok).toBe(false);
		expect(formatRatio(verdict.ratio)).toBe('5.13');
		expect(verdict.need).toBe(7);
	});

	it("passes the adopted design's colours that the architect measured", () => {
		expect(judgePair({ fg: '#0e1f38', bg: '#ffffff' }).ok).toBe(true);
		expect(judgePair({ fg: '#44516a', bg: '#ffffff' }).ok).toBe(true);
		expect(judgePair({ fg: '#0e1f38', bg: '#f5b700' }).ok).toBe(true);
		expect(judgePair({ fg: '#ffffff', bg: '#1b5e20' }).ok).toBe(true);
		expect(judgePair({ fg: '#595959', bg: '#ffffff' }).ok).toBe(true);
	});

	it('gives large text, and only large text, the 4.5:1 threshold', () => {
		const pair = { fg: '#ffffff', bg: '#2e7d32' };
		expect(judgePair({ ...pair, fontSizePx: 24 }).ok).toBe(true);
		expect(judgePair({ ...pair, fontSizePx: 18.66, fontWeight: 700 }).ok).toBe(true);
		expect(judgePair({ ...pair, fontSizePx: 18.66, fontWeight: 600 }).ok).toBe(false);
		expect(judgePair({ ...pair, fontSizePx: 18, fontWeight: 700 }).ok).toBe(false);
		expect(judgePair({ ...pair, fontSizePx: 23.9 }).ok).toBe(false);
		expect(judgePair({ ...pair, fontSizePx: 32, scaled: true }).ok).toBe(false);
	});

	it('composites a translucent text colour over its background before it judges it', () => {
		const verdict = judgePair({ fg: 'rgba(0, 0, 0, 0.5)', bg: '#ffffff' });
		expect(verdict.ok).toBe(false);
		expect(verdict.fg).toBe('#808080');
		expect(judgePair({ fg: 'rgba(0, 0, 0, 0)', bg: '#ffffff' }).ratio).toBe(1);
	});

	it('reads the colour forms the browser computes, and no others', () => {
		expect(parseColor('rgb(46, 125, 50)')).toEqual({ r: 46, g: 125, b: 50, a: 1 });
		expect(parseColor('rgba(255, 255, 255, 0.1)')).toEqual({ r: 255, g: 255, b: 255, a: 0.1 });
		expect(parseColor('rgb(255 0 0 / 50%)')).toEqual({ r: 255, g: 0, b: 0, a: 0.5 });
		expect(parseColor('color(srgb 1 0 0.5)')).toEqual({ r: 255, g: 0, b: 127.5, a: 1 });
		expect(parseColor('#2e7d32')).toEqual({ r: 46, g: 125, b: 50, a: 1 });
		expect(parseColor('transparent')).toEqual({ r: 0, g: 0, b: 0, a: 0 });
		expect(parseColor('oklch(0.5 0.1 200)')).toBeNull();
	});

	it('never prints a failing ratio as the threshold it missed', () => {
		expect(formatRatio(6.999, 7)).toBe('6.99');
		expect(formatRatio(7.004, 7)).toBe('7.00');
		expect(formatRatio(5.1273)).toBe('5.13');
	});

	it('tells a gradient from an image, and finds nothing in none', () => {
		expect(backgroundImageKind('none')).toBeNull();
		expect(backgroundImageKind('linear-gradient(rgb(255, 255, 255), rgb(0, 0, 0))')).toBe(
			'a gradient'
		);
		expect(
			backgroundImageKind('repeating-conic-gradient(rgb(0, 0, 0) 0deg, rgb(1, 1, 1) 9deg)')
		).toBe('a gradient');
		expect(backgroundImageKind('url("a.png")')).toBe('a background image');
		expect(backgroundImageKind('linear-gradient(red, blue), url("a.png")')).toBe(
			'a background image'
		);
		expect(backgroundImageKind('image-set("a.png" 1x)')).toBe('a background image');
	});

	it('finds an inset box-shadow that paints, and no other', () => {
		const read = (/** @type {string} */ text) => parseColor(text) ?? { r: 0, g: 0, b: 0, a: 1 };
		expect(hasInsetShadow('none', read)).toBe(false);
		expect(hasInsetShadow('rgb(0, 0, 0) 0px 1px 2px 0px', read)).toBe(false);
		expect(hasInsetShadow('rgb(0, 0, 0) 0px 0px 0px 200px inset', read)).toBe(true);
		expect(hasInsetShadow('rgba(0, 0, 0, 0) 0px 0px 0px 200px inset', read)).toBe(false);
		expect(
			hasInsetShadow('rgb(0, 0, 0) 0px 1px 2px 0px, rgba(1, 2, 3, 0.5) 0px 0px 4px inset', read)
		).toBe(true);
	});

	it('names the page, scheme, width, text cut to 30 characters, both colours and the ratio', () => {
		const line = describeFailure(
			{ label: '/pace', scheme: 'dark', width: 402 },
			{
				text: 'An invented line of text that runs well past thirty characters',
				ratio: 5.1273,
				need: 7,
				fg: '#ffffff',
				bg: '#2e7d32'
			}
		);
		expect(line).toBe(
			'/pace, dark, 402px: "An invented line of text that…" is #ffffff on #2e7d32, 5.13:1, below the 7:1 that AAA needs.'
		);
		expect(shortText('An invented line of text that runs on').length).toBe(30);
		expect(
			describeFailure(
				{ label: '/pace', scheme: 'light', width: 1280 },
				{ text: 'Fine', ratio: 7, need: 7, fg: '#595959', bg: '#ffffff' }
			)
		).toBeNull();
		expect(
			describeFailure(
				{ label: '/pace', scheme: 'light', width: 1280 },
				{ text: 'Odd', problem: 'it sits on a background image on <div>' }
			)
		).toBe(
			'/pace, light, 1280px: "Odd" cannot be judged: it sits on a background image on <div>. ' +
				'Text MUST sit on a solid fill (AGENTS.md, Look and feel).'
		);
		expect(SOLID_FILL_RULE).toBe('Text MUST sit on a solid fill (AGENTS.md, Look and feel)');
	});
});

describe('the pages it visits', () => {
	it('imports every page from scripts/page-paths.js, then adds a year with trips to book, the 404 page and the dialog', () => {
		expect(PATHS_CHECKED).toBe(PATHS);
		expect(TARGETS.map((t) => t.path)).toEqual([
			...PATHS,
			'/years/2098',
			'/flights/00000000-0000-4000-8000-000000000404',
			'/flights',
			`/tickets/${TICKET_ID}`
		]);
		expect(TARGETS.filter((t) => t.openDialog).map((t) => t.label)).toEqual([
			'/flights with its delete dialog open',
			'/tickets/<id> with its delete dialog open'
		]);
		// The ticket's dialog is opened from its page's own button, not a flight's Delete.
		expect(TARGETS[TARGETS.length - 1].opener).toBe('Delete ticket');
	});

	it('opens /years at the seed year, and every other page as it is (card #128)', () => {
		const year = () => 2026;
		expect(PATHS.map((path) => seededAddress(path, year))).toEqual(
			PATHS.map((path) => (path === '/years' ? '/years/2026' : path))
		);
		// The year is read for /years alone, so the other pages need no seed year file.
		const never = () => {
			throw new Error('read');
		};
		for (const path of PATHS.filter((each) => each !== '/years')) {
			expect(seededAddress(path, never)).toBe(path);
		}
		expect(() => seededAddress('/years', never)).toThrow('read');
		expect(readFileSync(new URL('./check-contrast.js', import.meta.url), 'utf8')).toContain(
			'page.goto(`${origin}${seededAddress(target.path)}`)'
		);
		expect(readFileSync(new URL('./check-shell.js', import.meta.url), 'utf8')).toContain(
			'PATHS.map((each) => seededAddress(each))'
		);
	});

	it('reads the seed year from the file that the seed script writes', () => {
		const seeder = readFileSync(new URL('./db-seed-e2e.js', import.meta.url), 'utf8');
		const written = /new URL\('([^']+)', import\.meta\.url\);\s*mkdirSync/.exec(seeder)?.[1];
		expect(written).toBeDefined();
		expect(SEED_YEAR_FILE.href).toBe(new URL(written ?? '', import.meta.url).href);
	});

	it('knows the heading of every page it visits', () => {
		for (const path of PATHS) expect(HEADINGS[path], path).toMatch(/^[A-Z]/);
		for (const target of TARGETS) expect(target.heading, target.label).toBeTypeOf('string');
	});
});

describe('the fictional year that shows what the seed cannot', () => {
	const target = TARGETS.find(({ computerTexts }) => computerTexts !== undefined);
	if (target === undefined) throw new Error('No target names the texts it MUST judge.');
	const texts = target.computerTexts ?? [];
	/** @type {(text: string) => { text: string, ratio: number, need: number, fg: string, bg: string }} */
	const judged = (text) => ({ text, ratio: 21, need: 7, fg: '#000000', bg: '#ffffff' });

	it('is an answer that the app reads, whose tiers have what to book under each badge that lists it, and a projection', () => {
		const [year] = parseYearReports(target.years?.());
		expect(
			year.pace?.tiers.map(({ tier, toBook, bar }) => [
				reportTierStatus(year, tier)?.badge,
				toBook?.cabins.length,
				bar?.projectedPercent
			])
		).toEqual([
			['onPace', 3, 201],
			['flyMore', 3, 100]
		]);
		expect(`/years/${year.year}`).toBe(target.path);
	});

	it('fails a run at a computer’s width that did not judge one of its texts', () => {
		expect(texts).toContain('Book 2,538 PQP more to stay Safe, any one of:');
		expect(texts).toContain('Book 9,738 PQP more to reach Safe, any one of:');
		expect(texts).toContain('Projected PQP');
		expect(texts).toContain('Projected: 201%');
		expect(
			unjudgedTexts(
				target,
				1280,
				texts.map((text) => judged(`\n\t${text} `))
			)
		).toEqual([]);
		for (const missing of texts) {
			const others = texts.filter((text) => text !== missing).map(judged);
			expect(unjudgedTexts(target, 1280, others)).toEqual([
				`it did not judge "${missing}", which the page MUST show at this width`
			]);
		}
	});

	it('asks nothing of a phone’s width, which hides them, or of any other page', () => {
		expect(unjudgedTexts(target, 402, [])).toEqual([]);
		expect(unjudgedTexts(TARGETS[0], 1280, [])).toEqual([]);
	});
});

describe('the texts of a page for a computer, which a phone sees (card #190)', () => {
	const computerPages = TARGETS.filter(
		(t) => !t.errorPage && !t.openDialog && t.path !== '/pace' && !t.path.startsWith('/years')
	);
	/** @type {(text: string) => { text: string, ratio: number, need: number, fg: string, bg: string }} */
	const judged = (text) => ({ text, ratio: 21, need: 7, fg: '#000000', bg: '#ffffff' });

	it('are recorded for every page of PATHS but /pace and /years, and for no other page', () => {
		const withTexts = TARGETS.filter((t) => t.phoneTexts !== undefined).map((t) => t.path);
		expect(withTexts).toEqual(PATHS.filter((path) => path !== '/pace' && path !== '/years'));
		expect(withTexts.length).toBeGreaterThanOrEqual(11);
		expect(computerPages.length).toBe(withTexts.length);
	});

	it('are the page’s heading, the line and the link', () => {
		const flights = TARGETS.find((t) => t.path === '/flights');
		expect(flights?.phoneTexts).toEqual(['Flights', 'This page is for a computer.', 'Go to Pace']);
	});

	it('fail a phone’s run that judged none of them, and each one that it left out', () => {
		for (const { phoneTexts, path } of computerPages) {
			expect(phoneTexts, path).toBeDefined();
			const all = (phoneTexts ?? []).map(judged);
			expect(unjudgedTexts({ path, label: path, phoneTexts }, 402, all)).toEqual([]);
			for (const missing of phoneTexts ?? []) {
				const others = (phoneTexts ?? []).filter((text) => text !== missing).map(judged);
				expect(unjudgedTexts({ path, label: path, phoneTexts }, 402, others)).toEqual([
					`it did not judge "${missing}", which the page MUST show at this width`
				]);
			}
		}
	});

	it('ask nothing of a computer’s width, which shows the page and not the line', () => {
		expect(unjudgedTexts(computerPages[0], 1280, [])).toEqual([]);
	});

	it('open a delete dialog only at a computer’s width', () => {
		const dialog = TARGETS.filter((t) => t.openDialog);
		expect(dialog.length).toBeGreaterThanOrEqual(2);
		for (const t of dialog) {
			expect(runsAt(t, 402)).toBe(false);
			expect(runsAt(t, 1280)).toBe(true);
		}
		expect(runsAt(computerPages[0], 402)).toBe(true);
	});
});

describe('the judgement that a run saw the page it asked for', () => {
	const footer = {
		text: 'Latest backup: 2099-01-02 2:05am UTC',
		ratio: 21,
		need: 7,
		fg: '#000000',
		bg: '#ffffff'
	};
	const pace = TARGETS[0];
	const missing = TARGETS.find((t) => t.errorPage) ?? pace;
	const dialog = TARGETS.find((t) => t.openDialog) ?? pace;

	it('passes a page that drew its own heading and the footer', () => {
		expect(judgeRun(pace, { results: [footer], modal: false, headings: ['Pace'] })).toEqual([]);
	});

	it('fails a page whose load failed, so that the error page drew in its place', () => {
		const reasons = judgeRun(pace, { results: [footer], modal: false, headings: ['Error 500'] });
		expect(reasons).toContain('it drew the error page, "Error 500", in place of the page');
		expect(reasons).toContain(
			'it drew no "Pace" heading, so it is not the page asked for, or, if the heading changed ' +
				'on purpose, update HEADINGS in scripts/check-contrast.js'
		);
	});

	it('requires the 404 target to draw the error page, and passes it when it does', () => {
		expect(missing.errorPage).toBe(true);
		expect(judgeRun(missing, { results: [footer], modal: false, headings: ['Error 404'] })).toEqual(
			[]
		);
		expect(
			judgeRun(missing, { results: [footer], modal: false, headings: ['Edit flight'] })
		).toEqual([
			'it drew no "Error 404" heading, so it is not the page asked for, or, if the heading ' +
				'changed on purpose, update HEADINGS in scripts/check-contrast.js'
		]);
		expect(
			judgeRun(missing, { results: [footer], modal: false, headings: ['Error 500'] })
		).toHaveLength(1);
	});

	it('fails a page with no recorded heading, and a run that saw no footer or dialog', () => {
		expect(
			judgeRun({ path: '/new', label: '/new' }, { results: [footer], modal: false, headings: [] })
		).toEqual(['no heading is recorded for this page in HEADINGS of scripts/check-contrast.js']);
		expect(judgeRun(pace, { results: [], modal: false, headings: ['Pace'] })).toEqual([
			'the check found no footer line, so it did not see the page'
		]);
		expect(judgeRun(dialog, { results: [footer], modal: false, headings: ['Flights'] })).toEqual([
			'the check found no text in the dialog, so it did not see the page'
		]);
	});
});

// Each test MAY take seconds on a loaded runner, far past Vitest's default of 5.
describe('the measurement in WebKit', { timeout: 30_000 }, () => {
	/** @type {import('@playwright/test').Browser | undefined} */
	let browser;

	beforeAll(async () => {
		browser = await webkit.launch();
	}, 30_000);

	afterAll(async () => {
		await browser?.close();
	});

	/**
	 * Measures a fixture page, after `act` runs in it.
	 * @param {string} body
	 * @param {{ width?: number, height?: number, act?: () => unknown, html?: string }} [options]
	 */
	async function run(body, { width = 402, height = 874, act, html } = {}) {
		if (browser === undefined) throw new Error('WebKit did not start.');
		const context = await browser.newContext({ viewport: { width, height } });
		try {
			const page = await context.newPage();
			await page.setContent(
				html ??
					`<!doctype html><html><head><style>body { margin: 0; font: 16px/1.4 sans-serif; background: #ffffff; color: #000000 }</style></head><body>${body}</body></html>`
			);
			if (act) await page.evaluate(act);
			const measured = await measure(page);
			const after = await page.evaluate(() => document.body.innerHTML);
			/** @param {string} text */
			const find = (text) => {
				const found = measured.results.filter((r) => r.text.trim() === text);
				expect(found, `No result for "${text}"`).toHaveLength(1);
				return found[0];
			};
			return {
				...measured,
				after,
				find,
				/** @param {string} text */
				judged: (text) => {
					const result = find(text);
					if ('problem' in result) throw new Error(`"${text}" was not judged: ${result.problem}`);
					return result;
				},
				/** @param {string} text */
				problem: (text) => {
					const result = find(text);
					return 'problem' in result ? result.problem : undefined;
				},
				/** @param {string} text */
				reasonFor: (text) => measured.leftOut.find((l) => l.text.trim() === text)?.reason,
				/** @param {string} text */
				failed: (text) => fails(find(text))
			};
		} finally {
			await context.close();
		}
	}

	it('fails the canary that the check runs first: one failure, 5.13:1', async () => {
		const { results } = await run('', { html: CANARY_HTML });
		expect(results).toHaveLength(2);
		const failed = failures(results);
		expect(failed).toHaveLength(1);
		const [found] = failed;
		expect(found).toMatchObject({ text: 'White on green', fg: '#ffffff', bg: '#2e7d32' });
		expect('ratio' in found && formatRatio(found.ratio)).toBe('5.13');
	});

	it('fails a page fixture with one #2e7d32 text behind white, and passes the rest', async () => {
		const m = await run(
			'<h1>Heading</h1><p>Body text</p><div style="background:#2e7d32;color:#fff"><span>Badge</span></div>'
		);
		expect(failures(m.results).map((r) => r.text)).toEqual(['Badge']);
		expect(m.find('Badge')).toMatchObject({ fg: '#ffffff', bg: '#2e7d32', need: 7 });
	});

	it('composites a translucent background over a dark page', async () => {
		const m = await run(
			'<div style="background:rgba(255,255,255,0.5)"><p style="color:#fff">Light</p><p style="color:#000">Dark</p></div>' +
				'<div style="background:rgba(0,0,0,0.5)"><p style="color:#fff">Fine</p></div>',
			{
				act: () => {
					document.body.style.background = '#000000';
				}
			}
		);
		// Skipping the translucent layer would see #000000 and pass "Light"; reading it as opaque
		// would see #ffffff and pass "Dark". Both sit on #808080.
		expect(m.failed('Light')).toBe(true);
		expect(m.failed('Dark')).toBe(true);
		expect(m.judged('Light').bg).toBe('#808080');
		expect(m.judged('Dark').bg).toBe('#808080');
		expect(m.failed('Fine')).toBe(false);
	});

	it('applies opacity on an ancestor to the text and to what it sits on', async () => {
		const m = await run(
			'<div style="opacity:0.5"><p>Faded</p></div>' +
				'<div style="opacity:0.5"><p style="background:#000;color:#fff">Group</p></div>' +
				'<div style="opacity:0.99"><p>Nearly opaque</p></div>'
		);
		expect(m.find('Faded')).toMatchObject({ fg: '#808080', bg: '#ffffff' });
		expect(m.failed('Faded')).toBe(true);
		expect(m.find('Group')).toMatchObject({ fg: '#ffffff', bg: '#808080' });
		expect(m.failed('Group')).toBe(true);
		expect(m.failed('Nearly opaque')).toBe(false);
	});

	it('leaves out text under opacity: 0, visibility: hidden and display: none', async () => {
		const m = await run(
			'<p style="opacity:0;color:#eee">Zero</p><p style="visibility:hidden;color:#eee">Hidden</p>' +
				'<p style="display:none;color:#eee">None</p><p>Shown</p>'
		);
		expect(m.results.map((r) => r.text)).toEqual(['Shown']);
		expect(m.reasonFor('Zero')).toBe('hidden');
		expect(m.reasonFor('Hidden')).toBe('hidden');
		expect(m.reasonFor('None')).toBe('hidden');
	});

	it('fails transparent text, and judges a text-shadow that draws it', async () => {
		const m = await run(
			'<p style="color:transparent">Clear</p>' +
				'<p style="color:transparent;text-shadow:0 0 0 #777">Grey shadow</p>' +
				'<p style="color:transparent;text-shadow:0 0 0 #000">Black shadow</p>'
		);
		expect(m.judged('Clear').ratio).toBe(1);
		expect(m.failed('Clear')).toBe(true);
		expect(m.failed('Grey shadow')).toBe(true);
		expect(m.failed('Black shadow')).toBe(false);
	});

	it('judges the colour WebKit paints with, -webkit-text-fill-color, and a stroke', async () => {
		const m = await run(
			'<p style="color:#000;-webkit-text-fill-color:#777">Filled</p>' +
				'<p style="color:#000;-webkit-text-stroke:1px #999">Stroked</p>'
		);
		expect(m.judged('Filled').fg).toBe('#777777');
		expect(m.failed('Filled')).toBe(true);
		expect(m.failed('Stroked')).toBe(true);
	});

	it('reads colours in any form, oklch included', async () => {
		const m = await run(
			'<p style="color:oklch(0.6 0 0)">Oklch</p><p style="color:oklch(0 0 0)">Ok</p>'
		);
		expect(m.failed('Oklch')).toBe(true);
		expect(m.failed('Ok')).toBe(false);
	});

	it('fails a gradient or an image under text, because text MUST sit on a solid fill', async () => {
		const image =
			"url(&quot;data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='4' height='4'/%3E&quot;)";
		const m = await run(
			'<div style="background:linear-gradient(#fff, #777)"><p>Gradient</p></div>' +
				`<div style="background-image:${image}"><p>Image</p></div>` +
				'<div style="position:relative"><img alt="" src="data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==" style="position:absolute;inset:0;width:100%;height:100%"><p style="position:relative">Over img</p></div>'
		);
		expect(m.problem('Gradient')).toMatch(/a gradient on <div>/);
		expect(m.problem('Image')).toMatch(/a background image on <div>/);
		expect(m.problem('Over img')).toMatch(/an image, <img>/);
	});

	it('sees an element positioned under the text, a striped row, and one over it', async () => {
		const m = await run(
			'<div style="position:relative;background:#fff"><div style="position:absolute;inset:0;background:#333"></div><p style="position:relative">Sibling</p></div>' +
				'<table><tr style="background:#555"><td>Row</td></tr></table>' +
				'<div style="position:relative"><p style="background:#000;color:#fff">Tinted</p><div style="position:absolute;inset:0;background:rgba(255,255,255,0.6)"></div></div>' +
				'<div style="position:relative"><p>Covered</p><div style="position:absolute;inset:0;background:#fff"></div></div>'
		);
		expect(m.judged('Sibling').bg).toBe('#333333');
		expect(m.failed('Sibling')).toBe(true);
		expect(m.judged('Row').bg).toBe('#555555');
		expect(m.failed('Row')).toBe(true);
		expect(m.failed('Tinted')).toBe(true);
		expect(m.reasonFor('Covered')).toBe('covered');
	});

	it('leaves out visually hidden text, and still fails the same colour when it shows', async () => {
		const hidden =
			'position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0';
		const m = await run(
			`<span style="${hidden};color:#999">Only for readers</span><p style="color:#999">Seen</p>`
		);
		expect(m.reasonFor('Only for readers')).toBe('clipped');
		expect(m.failed('Seen')).toBe(true);
	});

	it('leaves out text off the top or left edge of the page', async () => {
		const m = await run('<p style="text-indent:-9999px;color:#999">Off</p><p>On</p>');
		expect(m.reasonFor('Off')).toBe('offPage');
		expect(m.results.map((r) => r.text)).toEqual(['On']);
	});

	it('judges text below the fold and text scrolled out of a container', async () => {
		const m = await run(
			'<p style="margin-top:3000px;color:#777">Far down</p>' +
				'<div style="overflow-x:auto;width:200px"><div style="width:2000px;white-space:nowrap"><span style="margin-left:1800px;color:#777">Far right</span></div></div>'
		);
		expect(m.failed('Far down')).toBe(true);
		expect(m.failed('Far right')).toBe(true);
	});

	it('judges inert text, and puts the inert attribute back', async () => {
		const m = await run('<div inert><p style="color:#777">Inert</p></div>');
		expect(m.failed('Inert')).toBe(true);
		expect(m.after).toContain('<div inert="">');
	});

	it('judges a modal dialog in the top layer, and leaves out the page behind it', async () => {
		const m = await run(
			'<p style="color:#999">Behind</p>' +
				'<dialog id="a"><p style="color:#999">Faint</p><p>Clear</p></dialog>',
			{ act: () => /** @type {HTMLDialogElement} */ (document.getElementById('a')).showModal() }
		);
		expect(m.modal).toBe(true);
		expect(m.reasonFor('Behind')).toBe('behindModal');
		expect(m.failed('Faint')).toBe(true);
		expect(m.failed('Clear')).toBe(false);
	});

	it('sees through a transparent dialog to its backdrop over the page', async () => {
		const m = await run(
			'<style>#b { background: transparent; border: 0 } #b::backdrop { background: rgba(0, 0, 0, 0.4) }</style>' +
				'<dialog id="b"><p style="color:#fff">On backdrop</p></dialog>',
			{ act: () => /** @type {HTMLDialogElement} */ (document.getElementById('b')).showModal() }
		);
		expect(m.judged('On backdrop').bg).toBe('#999999');
		expect(m.failed('On backdrop')).toBe(true);
	});

	it("judges placeholders, controls' values and a select's chosen option", async () => {
		const m = await run(
			'<style>.pale::placeholder { color: #a9a9a9 } .dark::placeholder { color: #000 }</style>' +
				'<input class="pale" placeholder="Pale hint"><input class="dark" placeholder="Dark hint">' +
				'<input value="Grey value" style="color:#777"><input value="Black value">' +
				'<textarea style="color:#777">Grey area</textarea>' +
				'<select style="color:#777"><option>Grey option</option></select>' +
				'<input type="submit" value="Grey submit" style="color:#777;background:#fff">'
		);
		expect(m.failed('Pale hint')).toBe(true);
		expect(m.failed('Dark hint')).toBe(false);
		expect(m.failed('Grey value')).toBe(true);
		expect(m.failed('Black value')).toBe(false);
		expect(m.failed('Grey area')).toBe(true);
		expect(m.failed('Grey option')).toBe(true);
		expect(m.failed('Grey submit')).toBe(true);
	});

	it('judges generated content and list numbers', async () => {
		const m = await run(
			'<style>.note::before { content: "Note: "; color: #999 } li::marker { color: #999 }</style>' +
				'<p class="note">Text</p><ol><li>Item</li></ol>'
		);
		expect(m.failed('::before Note:')).toBe(true);
		expect(m.failed('(list number)')).toBe(true);
		expect(m.failed('Text')).toBe(false);
	});

	it('fails text under a filter, a blend mode or background-clip: text', async () => {
		const m = await run(
			'<div style="filter:invert(1)"><p>Inverted</p></div>' +
				'<div style="mix-blend-mode:difference"><p>Blended</p></div>' +
				'<p style="background:linear-gradient(#000,#000);-webkit-background-clip:text;background-clip:text;color:transparent">Clipped text</p>'
		);
		expect(m.problem('Inverted')).toMatch(/filter/);
		expect(m.problem('Blended')).toMatch(/mix-blend-mode/);
		expect(m.problem('Clipped text')).toMatch(/background-clip: text/);
	});

	it('gives scaled text no large-text allowance', async () => {
		const m = await run(
			'<div style="background:#2e7d32;color:#fff;font-size:24px"><p>Large</p><p style="transform:scale(0.5)">Shrunk</p></div>'
		);
		expect(m.failed('Large')).toBe(false);
		expect(m.judged('Shrunk').need).toBe(7);
		expect(m.failed('Shrunk')).toBe(true);
	});

	it('leaves out text inside an SVG', async () => {
		const m = await run(
			'<svg width="100" height="20"><text x="0" y="15" fill="#eee">Mark</text></svg><p>Plain</p>'
		);
		expect(m.reasonFor('Mark')).toBe('svg');
		expect(m.results.map((r) => r.text)).toEqual(['Plain']);
	});

	it('fails a pseudo-element that paints under or over text, and an inset shadow', async () => {
		const m = await run(
			'<style>.under { position: relative; z-index: 0 } .under::before { content: ""; position: absolute; inset: 0; z-index: -1; background: #333 }' +
				' .veil { position: relative } .veil::after { content: ""; position: absolute; inset: 0; background: rgba(255, 255, 255, 0.8) }</style>' +
				'<p class="under">Under</p><p class="veil">Veiled</p>' +
				'<p style="box-shadow: inset 0 0 0 200px #333">Shadowed</p>' +
				'<p style="box-shadow: 0 2px 4px #333">Outer shadow</p>'
		);
		expect(m.problem('Under')).toMatch(/<p\.under>::before paints a background/);
		expect(m.problem('Veiled')).toMatch(/<p\.veil>::after paints a background/);
		expect(m.problem('Shadowed')).toMatch(/inset box-shadow/);
		expect(m.failed('Outer shadow')).toBe(false);
	});

	it('fails a pseudo-element whose border paints under text, and no other', async () => {
		const m = await run(
			'<style>.edge { position: relative; z-index: 0 } .edge::before { content: ""; position: absolute; top: 0; left: 0; right: 0; z-index: -1; background: transparent; border-top: 200px solid #222 }</style>' +
				'<p class="edge">Bordered</p>'
		);
		expect(m.problem('Bordered')).toMatch(/<p\.edge>::before paints a background, border/);
		// A border of no width, or with no style, paints nothing. These are measured apart, because
		// the first fixture's border reaches 200px down, over anything below it.
		const quiet = await run(
			'<style>.clear::before { content: ""; position: absolute; border: 0 solid #222 } .none::before { content: ""; position: absolute; border-top: 200px none #222 }</style>' +
				'<p class="clear">Zero width</p><p class="none">No style</p>'
		);
		expect(quiet.failed('Zero width')).toBe(false);
		expect(quiet.failed('No style')).toBe(false);
	});

	it('sees elements whose own !important rule turns pointer-events off', async () => {
		const m = await run(
			'<style>.ghost { pointer-events: none !important }</style>' +
				'<div style="position:relative"><p>Veiled</p><div class="ghost" style="position:absolute;inset:0;background:rgba(255,255,255,0.8)"></div></div>' +
				'<div style="position:relative"><div class="ghost" style="position:absolute;inset:0;background:#333"></div><p style="position:relative">Sibling</p></div>',
			{ act: () => undefined }
		);
		expect(m.failed('Veiled')).toBe(true);
		expect(m.judged('Sibling').bg).toBe('#333333');
		expect(m.after).toContain('class="ghost" style="position:absolute;inset:0;background:#333"');
		expect(m.after).not.toContain('auto !important');
		expect(m.after).not.toContain('style=""');
	});

	it('fails generated text that is positioned away from its element', async () => {
		const m = await run(
			'<style>.tip { position: relative } .tip::after { content: "Tip"; position: absolute; top: 40px; color: #000 }</style>' +
				'<p class="tip">Anchor</p>'
		);
		expect(m.problem('::after Tip')).toMatch(/positioned away from its element/);
		expect(m.failed('Anchor')).toBe(false);
	});

	it('passes a page whose every text meets AAA, at both widths', async () => {
		for (const width of [402, 1280]) {
			const m = await run(
				'<header style="background:#0e1f38;color:#fff;border-bottom:4px solid #f5b700"><h1>Title</h1></header>' +
					'<p style="color:#44516a">Muted</p><span style="background:#f5b700;color:#0e1f38">Behind</span>' +
					'<span style="background:#1b5e20;color:#fff">On pace</span>',
				{ width }
			);
			expect(m.results).toHaveLength(4);
			expect(failures(m.results)).toEqual([]);
		}
	});
});
