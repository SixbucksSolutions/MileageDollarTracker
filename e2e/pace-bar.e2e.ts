// Measures how the pace bar is laid out, in WebKit with the app's own styles and Inter (v1.04, board
// card 150): that its two labels never overlap, and that its fills and marks are where they should be.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - /years draws the bar, and `e2e/years-bar.e2e.ts` checks it there. This mounts the component by
//   itself, many times on one page, so that it can be given names, shares and thresholds that a year
//   does not have: in /pace's `main`, in place of the page's own content, by importing its module from
//   `npm run dev`. Every figure is fictional.
// - It is measured at 320, 402 and 1280 CSS pixels, with the text at 100% and at 200%, at shares that
//   give the bar each scale from 130%, where Safe's mark is closest to the bar's end, to 150%, where the
//   two marks are closest to each other, and with a long tier name, a name that is one long word, and
//   six-figure PQP.
// - In every case the labels MUST NOT touch each other, a mark that is not their own or the bar, MUST
//   stay within the bar's two ends, and MUST stand over their own mark, and the page MUST NOT scroll
//   sideways.
// - Safe's mark starts at the top of the figure, behind its own label, so the label MUST be what is
//   painted where a mark crosses it. `elementFromPoint` tells it, and passes over an element that takes
//   no pointer events, so each mark MUST also be what it finds on the bar, or the test shows nothing.
// - The bar and each swatch of the key MUST have a size, and each fill MUST be as tall as the bar,
//   because every other check here would pass without them.
// - Both ways of placing the labels, in one row and in two, MUST be among the cases, or the test shows
//   nothing about the other.
import { expect, test, type Page } from '@playwright/test';

const FOOTER_LINE = /^Latest backup:/;

/** How long a page's first visit may take while `npm run dev` builds it, in milliseconds. */
const FIRST_VISIT_MS = 60_000;

/** WebKit snaps the rectangle of a range to whole pixels, so an edge may be a pixel out. */
const SNAP_PX = 1;

/** What the component is given. */
interface Given {
	name: string;
	thresholdTenths: number;
	safeTenths: number;
	flownOrBookedPercent: number;
	projectedPercent: number | null;
}

const TIERS = [
	{ name: 'Silver', thresholdTenths: 60000, safeTenths: 72000 },
	{ name: 'Gold', thresholdTenths: 120000, safeTenths: 144000 },
	{ name: 'Fictional Platinum', thresholdTenths: 1200000, safeTenths: 1440000 },
	{ name: 'Extraordinarilyfictionaltier', thresholdTenths: 8888885, safeTenths: 8888885 }
];

/** The shares flown or booked and projected, and the share that the whole bar then stands for. */
const SHARES: [number, number | null, number][] = [
	[75, 110, 130],
	[-5, null, 130],
	[108, 135, 135],
	[120, 142, 142],
	[95, 230, 150],
	[160, 210, 150]
];

const CASES = TIERS.flatMap((tier) =>
	SHARES.map(([flownOrBookedPercent, projectedPercent, scale]) => ({
		given: { ...tier, flownOrBookedPercent, projectedPercent } satisfies Given,
		scale
	}))
);

interface Box {
	left: number;
	right: number;
	top: number;
	bottom: number;
}

/** Where the parts of one bar are drawn. A text's box is its glyphs' lines, not its element's. */
interface Parts {
	track: Box;
	flown: Box | null;
	projected: Box | null;
	/** The gap that the projection holds at its start, in CSS pixels. */
	gap: number;
	marks: { tier: Box; safe: Box };
	labels: { tier: Box; safe: Box };
	/** The key's swatches, one for each share that the key gives. */
	swatches: Box[];
	/** Whether each mark is what is painted where it crosses the bar. */
	marksOnTop: { tier: boolean; safe: boolean };
	/** For each line of a label that its own mark crosses, whether the label is what is painted there. */
	crossings: boolean[];
}

/** Opens /pace and puts a bar for each of `given` in the place of its content. */
async function mount(page: Page, given: Given[]): Promise<void> {
	await page.goto('/pace');
	await expect(page.getByText(FOOTER_LINE)).toBeVisible({ timeout: FIRST_VISIT_MS });
	await page.evaluate(
		async ({ given, modules }) => {
			const { mount } = (await import(modules.svelte)) as typeof import('svelte');
			const { default: PaceBar } = (await import(modules.bar)) as {
				default: import('svelte').Component<Given>;
			};
			const target = document.querySelector('main');
			if (target === null) throw new Error('No main element');
			target.replaceChildren();
			for (const props of given) mount(PaceBar, { target, props });
		},
		{ given, modules: { svelte: '/@id/svelte', bar: '/src/lib/components/PaceBar.svelte' } }
	);
	await expect(page.locator('.pace-bar')).toHaveCount(given.length);
	const inter = await page.evaluate(async () => {
		await document.fonts.ready;
		return [...document.fonts].some(
			(face) => face.family.replace(/["']/g, '') === 'Inter' && face.status === 'loaded'
		);
	});
	expect(inter, 'Inter did not load').toBe(true);
}

/** Measures every bar on the page. */
async function measure(page: Page): Promise<Parts[]> {
	return page.locator('.pace-bar').evaluateAll((bars) =>
		bars.map((bar) => {
			const union = (rects: DOMRect[]) => ({
				left: Math.min(...rects.map((rect) => rect.left)),
				right: Math.max(...rects.map((rect) => rect.right)),
				top: Math.min(...rects.map((rect) => rect.top)),
				bottom: Math.max(...rects.map((rect) => rect.bottom))
			});
			const find = (selector: string) => bar.querySelector(selector);
			const box = (selector: string) => {
				const element = find(selector);
				return element === null ? null : union([element.getBoundingClientRect()]);
			};
			const need = <T>(value: T | null, what: string): T => {
				if (value === null) throw new Error(`No ${what}`);
				return value;
			};
			const text = (selector: string) => {
				const range = document.createRange();
				const lines = [...bar.querySelectorAll(`${selector} .line`)];
				return union(
					lines.flatMap((line) => {
						range.selectNodeContents(line);
						return [...range.getClientRects()];
					})
				);
			};
			const projected = find('.fill.projected');
			// A point is hit-tested only inside the window.
			bar.scrollIntoView({ block: 'center' });
			const hit = (x: number, y: number) => {
				const element = document.elementFromPoint(x, y);
				if (element === null) throw new Error('A point of the bar is outside the window');
				return element;
			};
			const middle = (box: { top: number; bottom: number }) => (box.top + box.bottom) / 2;
			const markOnTop = (name: string) => {
				const mark = need(box(`.mark.${name}`), `${name} mark`);
				const x = (mark.left + mark.right) / 2;
				return hit(x, middle(need(box('.track'), 'track'))) === find(`.mark.${name}`);
			};
			const crossings = ['tier', 'safe'].flatMap((name) => {
				const mark = need(box(`.mark.${name}`), `${name} mark`);
				const x = (mark.left + mark.right) / 2;
				return [...bar.querySelectorAll(`.place.${name} .line`)]
					.map((line) => ({ line, y: middle(line.getBoundingClientRect()) }))
					.filter(({ y }) => y > mark.top && y < mark.bottom)
					.map(({ line, y }) => line.contains(hit(x, y)));
			});
			return {
				track: need(box('.track'), 'track'),
				flown: box('.fill.flown'),
				projected: box('.fill.projected'),
				gap:
					projected === null ? 0 : parseFloat(getComputedStyle(projected).borderInlineStartWidth),
				marks: {
					tier: need(box('.mark.tier'), 'tier mark'),
					safe: need(box('.mark.safe'), 'Safe mark')
				},
				labels: { tier: text('.place.tier'), safe: text('.place.safe') },
				swatches: [...bar.querySelectorAll('.swatch')].map((swatch) =>
					union([swatch.getBoundingClientRect()])
				),
				marksOnTop: { tier: markOnTop('tier'), safe: markOnTop('safe') },
				crossings
			};
		})
	);
}

const centre = (box: Box) => (box.left + box.right) / 2;

/** Whether two boxes overlap by more than the snapping of a range. */
const overlap = (a: Box, b: Box) =>
	Math.min(a.right, b.right) - Math.max(a.left, b.left) > SNAP_PX &&
	Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > SNAP_PX;

/** Requires a bar's parts to be where its shares and the rules above put them. */
function check(parts: Parts, { given, scale }: (typeof CASES)[number], what: string): void {
	const { track, flown, projected, marks, labels } = parts;
	const at = (share: number) =>
		track.left + ((track.right - track.left) * Math.min(Math.max(share, 0), scale)) / scale;
	const near = (actual: number | undefined, expected: number, part: string) =>
		expect(Math.abs((actual ?? NaN) - expected), `${what}: ${part}`).toBeLessThan(0.6);

	expect(track.bottom - track.top, `${what}: the bar has no height`).toBeGreaterThan(0);
	expect(parts.swatches, what).toHaveLength(given.projectedPercent === null ? 1 : 2);
	for (const swatch of parts.swatches) {
		expect(swatch.bottom - swatch.top, `${what}: a swatch has no height`).toBeGreaterThan(0);
		expect(swatch.right - swatch.left, `${what}: a swatch has no width`).toBeGreaterThan(0);
	}
	expect(parts.marksOnTop, `${what}: a mark is not found on the bar`).toEqual({
		tier: true,
		safe: true
	});
	// Safe's mark runs behind both lines of its label, and the tier's starts under its own.
	expect(parts.crossings, `${what}: a mark is drawn through its own label`).toEqual([true, true]);

	near(centre(marks.tier), at(100), 'the tier’s mark');
	near(centre(marks.safe), at(120), 'Safe’s mark');
	for (const mark of [marks.tier, marks.safe]) {
		expect(mark.top, `${what}: a mark does not cross the bar`).toBeLessThan(track.top);
		expect(mark.bottom, `${what}: a mark does not cross the bar`).toBeGreaterThan(track.bottom);
	}
	for (const fill of [flown, projected]) {
		if (fill === null) continue;
		near(fill.top, track.top, 'the top of a fill');
		near(fill.bottom, track.bottom, 'the foot of a fill');
	}
	const start = given.flownOrBookedPercent;
	const end = given.projectedPercent ?? 0;
	if (at(start) > track.left) near(flown?.right, at(start), 'the end of the flown or booked');
	else expect(flown, what).toBeNull();
	if (at(end) > at(start)) {
		near(projected?.left, at(start), 'the start of the projection');
		near(projected?.right, at(end), 'the end of the projection');
		expect(parts.gap, `${what}: the gap`).toBe(2);
	} else expect(projected, what).toBeNull();

	expect(overlap(labels.tier, labels.safe), `${what}: the labels overlap`).toBe(false);
	expect(overlap(labels.tier, marks.safe), `${what}: Safe’s mark crosses the tier’s label`).toBe(
		false
	);
	expect(overlap(labels.safe, marks.tier), `${what}: the tier’s mark crosses Safe’s label`).toBe(
		false
	);
	expect(labels.tier.bottom, `${what}: the tier’s label meets its mark`).toBeLessThanOrEqual(
		marks.tier.top + SNAP_PX
	);
	for (const [name, mark] of [
		['tier', marks.tier],
		['safe', marks.safe]
	] as const) {
		const label = labels[name];
		expect(label.bottom, `${what}: a label is on the bar`).toBeLessThan(track.top);
		expect(label.left, `${what}: a label starts before the bar`).toBeGreaterThanOrEqual(
			track.left - SNAP_PX
		);
		expect(label.right, `${what}: a label ends after the bar`).toBeLessThanOrEqual(
			track.right + SNAP_PX
		);
		expect(label.left, `${what}: a label is not over its mark`).toBeLessThan(centre(mark));
		expect(label.right, `${what}: a label is not over its mark`).toBeGreaterThan(centre(mark));
	}
}

/** Whether the two labels are in one row, with Safe's beside the tier's and not above it. */
const inOneRow = ({ labels }: Parts) => labels.safe.bottom > labels.tier.top + SNAP_PX;

test.use({ isMobile: false, hasTouch: false });
test.describe.configure({ timeout: 3 * FIRST_VISIT_MS });

test('keeps the labels apart and every part in its place, at each width, scale and text size', async ({
	page
}) => {
	await mount(
		page,
		CASES.map(({ given }) => given)
	);
	const rows = new Set<boolean>();
	for (const width of [320, 402, 1280]) {
		await page.setViewportSize({ width, height: 900 });
		for (const size of [100, 200]) {
			await page.evaluate((size) => {
				document.documentElement.style.fontSize = `${size}%`;
			}, size);
			const all = await measure(page);
			for (const [index, parts] of all.entries()) {
				const { given, scale } = CASES[index];
				check(parts, CASES[index], `${given.name} at ${scale}%, ${width} pixels and ${size}% text`);
				rows.add(inOneRow(parts));
			}
			const overflow = await page.evaluate(
				() => document.documentElement.scrollWidth - document.documentElement.clientWidth
			);
			expect(overflow, `It scrolls sideways at ${width} pixels, ${size}% text`).toBe(0);
		}
	}
	expect(rows, 'The cases do not have labels both in one row and in two').toEqual(
		new Set([true, false])
	);
});

test('centres each label on its mark, in one row, where there is room', async ({ page }) => {
	const cases = CASES.filter(({ given }) => ['Silver', 'Gold'].includes(given.name));
	await mount(
		page,
		cases.map(({ given }) => given)
	);
	await page.setViewportSize({ width: 1280, height: 900 });
	for (const parts of await measure(page)) {
		expect(inOneRow(parts)).toBe(true);
		for (const name of ['tier', 'safe'] as const) {
			expect(Math.abs(centre(parts.labels[name]) - centre(parts.marks[name]))).toBeLessThan(1.1);
		}
	}
	// Silver's four-figure labels fit in one row on the phone too, at every scale.
	await page.setViewportSize({ width: 402, height: 874 });
	for (const parts of (await measure(page)).slice(0, SHARES.length)) {
		expect(inOneRow(parts)).toBe(true);
	}
});
