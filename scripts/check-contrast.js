// Fails when any text on any page is below WCAG 2.x AAA contrast, in either scheme (card #114).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// Usage: node scripts/check-contrast.js (or npm run contrast)
//
// It starts Vite's dev server on a free port, which needs no Access token, and opens in WebKit every
// page in `PATHS` of scripts/page-paths.js, `/years` on a fictional year with trips to book, a missing
// flight's 404 page and `/flights` with its delete dialog open, with `/years` in `PATHS` at the seed's
// year. Each is checked in both schemes, set by `data-theme` on the html element (and
// by the stored choice `mdt-theme`), at the phone's 402 by 874 and at 1280 by 800, once the page is
// stable: the footer's `Latest backup:` line is visible, no `mdt-loading` class remains, the body's
// fade has ended and it is opaque (`pageIsSettled` in src/lib/scheme.ts, card #123), the network
// is idle and the fonts have loaded. It waits for the fade again after it sets the scheme, so no
// text is ever judged half-faded. It MUST run with the local database migrated and seeded
// (`npm run db:migrate:local`, then `npm run e2e:seed`), because the pages' text comes from the seed.
//
// The seed has nothing to project and no Fly more tier, so that its figures are the same on every day.
// So the fictional year, `toBookYear` below, is served to one page in place of the years API's answer
// (card #164), and shows what the seed cannot: what is to book for an On pace tier to stay Safe and for a
// Fly more tier to reach it (card #166), the projected PQP and the projected share in a bar's key. At the
// desktop's width the check MUST have judged each text of that target's `computerTexts`, or it fails, so
// that it cannot pass for want of seeing them.
//
// A page of `PATHS` other than `/pace` and `/years` is for a computer, and shows a phone only its heading,
// `This page is for a computer.` and a link `Go to Pace` (card #190). At the phone's width the check MUST
// have judged those three texts of each such page, in both schemes, which is each target's `phoneTexts`,
// or it fails. A delete dialog is opened only at a computer's width, because the button that opens it is
// not on a phone.
//
// What it measures, in `collectTexts` below:
//
// - Every visible text: each text node, each form control's value or placeholder, a file input's
//   button, a select's chosen option, generated content in `::before` and `::after`, and a list's
//   numbers. Text inside an SVG is left out; `FlightChecks` keeps its own spec. Text behind an open
//   modal dialog is left out, because it is inert and covered by the dialog's backdrop. Text that no
//   one can see is left out: `display: none`, `visibility: hidden`, `opacity: 0`, no box at all,
//   clipped away by an ancestor (the visually hidden pattern), covered by an opaque element, or off
//   the page's top or left edge. Each is counted in the summary.
// - Its colour: `-webkit-text-fill-color`, which WebKit paints with and which follows `color` unless
//   it is set; a `-webkit-text-stroke` colour too; and its `text-shadow` colours when its fill is
//   transparent. Text whose colour is transparent and that has no stroke or shadow is judged at
//   1:1, so it fails: text a reader cannot see is a defect or a trick.
// - What it sits on, at three points along each line of the text, brought into view first: every
//   ancestor's background that covers the point, every other element that the browser's hit test
//   finds painted between the text and its ancestors, and every element painted over it, each
//   composited with its opacity, as the browser does with `opacity` groups, down to the html
//   element's or body's background and the browser's canvas. A modal dialog sits on its
//   `::backdrop` over the page. The worst point counts.
// - Text MUST sit on a solid fill (AGENTS.md, Look and feel). So a gradient or background image, an
//   `<img>`, `<video>`, `<canvas>`, `<svg>` or embedded frame painted under or over the text, a
//   `filter`, `backdrop-filter`, `mix-blend-mode` or mask on an ancestor, `background-clip: text`,
//   an inset `box-shadow`, a `::before` or `::after` that paints a background, border image or
//   shadow on the text's ancestors or on an element at its point, and generated text that is
//   positioned away from its element each fail the check as "cannot be judged", naming that rule.
//   An SVG graphic that holds no text is outside the rule.
// - The threshold: 7:1, or 4.5:1 for large text, which is 24px, or 18.66px and bold (700 or more),
//   from the computed size and weight. Text under a `transform`, `scale` or `zoom` gets no large-text
//   allowance, because its drawn size is not its computed size.
//
// A failure names the page, scheme, width, the text (cut to 30 characters), both colours as drawn
// after compositing, and the ratio. Before the pages, it runs the same measurement on a fixture with
// one known failing pair, `#ffffff` on `#2e7d32` at 5.13:1, and MUST fail if that is not found, so
// that a check gone blind cannot pass. scripts/check-contrast.spec.js tests the measurement on
// fixtures built to fool it.
import { createServer } from 'vite';
import { webkit } from '@playwright/test';
import { API_VERSION } from '../src/lib/api.ts';
import { SETTLED_NAMES, pageIsSettled } from '../src/lib/scheme.ts';
import { yearReportJson } from '../src/lib/server/years.ts';
import { simulatedPace } from '../src/lib/simulate.ts';
import { cabinHistoryTotals, costedReport } from '../src/lib/year-costs.ts';
import { yearReport } from '../src/lib/year-standing.ts';
import {
	ACTIVITY_ID,
	FLIGHT_ID,
	PATHS,
	TICKET_ID,
	TICKETED_FLIGHT_ID,
	seededAddress
} from './page-paths.js';

/** @typedef {{ r: number, g: number, b: number, a: number }} Rgba */
/** @typedef {{ text: string, ratio: number, need: number, fg: string, bg: string }} Judged */
/** @typedef {{ text: string, problem: string }} Unjudged */
/** @typedef {Judged | Unjudged} Result */
/** @typedef {'hidden' | 'svg' | 'clipped' | 'covered' | 'behindModal' | 'offPage'} Reason */
/**
 * @typedef {{
 *   results: Result[],
 *   skipped: Record<Reason, number>,
 *   leftOut: { text: string, reason: Reason }[],
 *   modal: boolean
 * }} Measured
 */
/** @typedef {{ label: string, scheme: string, width: number }} Run */

/**
 * The pure parts of the check: colour parsing, compositing, WCAG's ratio and threshold. It is one
 * self-contained function, so that its source can run in the page as well as here, and MUST NOT
 * refer to anything outside its own body.
 */
export function contrastKit() {
	const AAA_NORMAL = 7;
	const AAA_LARGE = 4.5;
	const LARGE_PX = 24;
	const LARGE_BOLD_PX = 18.66;
	const BOLD = 700;
	/** @type {Readonly<Rgba>} */
	const TRANSPARENT = Object.freeze({ r: 0, g: 0, b: 0, a: 0 });

	/** @type {(value: number, low: number, high: number) => number} */
	const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

	/**
	 * A number or percentage, scaled so that 100% is `full`; `none` is 0.
	 * @param {string} text
	 * @param {number} full
	 */
	function component(text, full) {
		if (text === 'none') return 0;
		if (text.endsWith('%')) return (Number.parseFloat(text) / 100) * full;
		const value = Number(text);
		if (!Number.isFinite(value)) throw new Error(`Not a colour component: ${text}`);
		return value;
	}

	/**
	 * Reads `#rgb`, `#rrggbb` (with or without alpha), `rgb()`, `rgba()`, `color(srgb ...)` and
	 * `transparent` into `{ r, g, b, a }`, with r, g and b from 0 to 255 and a from 0 to 1. Any other
	 * form gives null, and the page then converts it through a canvas.
	 * @param {string} input
	 * @returns {Rgba | null}
	 */
	function parseColor(input) {
		const text = String(input).trim().toLowerCase();
		if (text === 'transparent') return { ...TRANSPARENT };
		const hex = /^#([0-9a-f]{3,8})$/.exec(text);
		if (hex) {
			let digits = hex[1];
			if (digits.length === 3 || digits.length === 4) {
				digits = [...digits].map((d) => d + d).join('');
			}
			if (digits.length !== 6 && digits.length !== 8) return null;
			/** @param {number} i */
			const byte = (i) => Number.parseInt(digits.slice(i, i + 2), 16);
			return { r: byte(0), g: byte(2), b: byte(4), a: digits.length === 8 ? byte(6) / 255 : 1 };
		}
		const functional = /^(?:rgba?\((.*)\)|color\(srgb\s+(.*)\))$/.exec(text);
		if (functional) {
			const srgb = functional[2] !== undefined;
			const parts = (srgb ? functional[2] : functional[1]).split(/[\s,/]+/).filter(Boolean);
			if (parts.length !== 3 && parts.length !== 4) return null;
			const [r, g, b] = parts
				.slice(0, 3)
				.map((p) => (srgb ? clamp(component(p, 1), 0, 1) * 255 : clamp(component(p, 255), 0, 255)));
			const a = parts.length === 4 ? clamp(component(parts[3], 1), 0, 1) : 1;
			return { r, g, b, a };
		}
		return null;
	}

	/**
	 * `top` painted over `bottom`, both with straight (not premultiplied) alpha.
	 * @param {Rgba} top
	 * @param {Rgba} bottom
	 * @returns {Rgba}
	 */
	function over(top, bottom) {
		const a = top.a + bottom.a * (1 - top.a);
		if (a === 0) return { ...TRANSPARENT };
		/** @type {(t: number, b: number) => number} */
		const mix = (t, b) => (t * top.a + b * bottom.a * (1 - top.a)) / a;
		return { r: mix(top.r, bottom.r), g: mix(top.g, bottom.g), b: mix(top.b, bottom.b), a };
	}

	/**
	 * The colour with its alpha multiplied by `factor`, as `opacity` does.
	 * @param {Rgba} colour
	 * @param {number} factor
	 * @returns {Rgba}
	 */
	function fade(colour, factor) {
		return { ...colour, a: colour.a * factor };
	}

	/**
	 * WCAG 2.x relative luminance of an opaque colour.
	 * @param {Rgba} colour
	 */
	function luminance(colour) {
		/** @param {number} value */
		const linear = (value) => {
			const c = value / 255;
			return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
		};
		return 0.2126 * linear(colour.r) + 0.7152 * linear(colour.g) + 0.0722 * linear(colour.b);
	}

	/**
	 * WCAG 2.x contrast ratio of two opaque colours, from 1 to 21.
	 * @param {Rgba} first
	 * @param {Rgba} second
	 */
	function contrastRatio(first, second) {
		const [high, low] = [luminance(first), luminance(second)].sort((x, y) => y - x);
		return (high + 0.05) / (low + 0.05);
	}

	/**
	 * Whether text of this computed size in px and weight is large text by WCAG 2.x.
	 * @param {number} fontSizePx
	 * @param {number} fontWeight
	 */
	function isLargeText(fontSizePx, fontWeight) {
		return fontSizePx >= LARGE_PX || (fontSizePx >= LARGE_BOLD_PX && fontWeight >= BOLD);
	}

	/**
	 * The AAA ratio the text needs. Scaled text gets no large-text allowance.
	 * @param {number} fontSizePx
	 * @param {number} fontWeight
	 * @param {boolean} scaled
	 */
	function requiredRatio(fontSizePx, fontWeight, scaled) {
		return !scaled && isLargeText(fontSizePx, fontWeight) ? AAA_LARGE : AAA_NORMAL;
	}

	/**
	 * An opaque colour as `#rrggbb`.
	 * @param {Rgba} colour
	 */
	function hex(colour) {
		/** @param {number} v */
		const byte = (v) =>
			Math.round(clamp(v, 0, 255))
				.toString(16)
				.padStart(2, '0');
		return `#${byte(colour.r)}${byte(colour.g)}${byte(colour.b)}`;
	}

	/**
	 * A ratio to two places. A ratio below `need` that would round up to it is cut instead, so that
	 * 6.999 against 7 prints as 6.99, never as a failing 7.00.
	 * @param {number} ratio
	 * @param {number} [need]
	 */
	function formatRatio(ratio, need = Infinity) {
		const rounded = ratio.toFixed(2);
		if (ratio < need && Number(rounded) >= need) return (Math.floor(ratio * 100) / 100).toFixed(2);
		return rounded;
	}

	/**
	 * Splits a computed list such as `background-image` at its top-level commas.
	 * @param {string} text
	 */
	function splitTopLevel(text) {
		/** @type {string[]} */
		const parts = [];
		let depth = 0;
		let start = 0;
		for (let i = 0; i < text.length; i++) {
			if (text[i] === '(') depth++;
			else if (text[i] === ')') depth--;
			else if (text[i] === ',' && depth === 0) {
				parts.push(text.slice(start, i).trim());
				start = i + 1;
			}
		}
		parts.push(text.slice(start).trim());
		return parts.filter(Boolean);
	}

	/**
	 * The colours in a computed `text-shadow`, a gradient's arguments and the like, in order.
	 * @param {string} text
	 * @returns {string[]}
	 */
	function colourTokens(text) {
		const token =
			/(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^()]*\)|#[0-9a-f]{3,8}\b|\btransparent\b/gi;
		return String(text).match(token) ?? [];
	}

	/**
	 * What a computed `background-image` paints, when it paints anything: "a gradient" or "a
	 * background image". Text MUST sit on a solid fill, so either one under text fails the check.
	 * @param {string} backgroundImage
	 * @returns {string | null}
	 */
	function backgroundImageKind(backgroundImage) {
		const layers = splitTopLevel(backgroundImage).filter((layer) => layer !== 'none');
		if (layers.length === 0) return null;
		return layers.every((layer) => /^(?:-webkit-)?(?:repeating-)?[a-z]+-gradient\(/i.test(layer))
			? 'a gradient'
			: 'a background image';
	}

	/**
	 * Whether a computed `box-shadow` has an inset layer that paints, which lies inside the box,
	 * under its text.
	 * @param {string} boxShadow
	 * @param {(text: string) => Rgba} readColour
	 */
	function hasInsetShadow(boxShadow, readColour) {
		return splitTopLevel(boxShadow).some((layer) => {
			if (!/\binset\b/.test(layer)) return false;
			const colours = colourTokens(layer);
			return colours.length === 0 || colours.some((c) => readColour(c).a > 0);
		});
	}

	return {
		AAA_NORMAL,
		AAA_LARGE,
		TRANSPARENT,
		parseColor,
		over,
		fade,
		luminance,
		contrastRatio,
		isLargeText,
		requiredRatio,
		hex,
		formatRatio,
		colourTokens,
		splitTopLevel,
		backgroundImageKind,
		hasInsetShadow
	};
}

export const {
	AAA_NORMAL,
	AAA_LARGE,
	parseColor,
	over,
	luminance,
	contrastRatio,
	isLargeText,
	requiredRatio,
	hex,
	formatRatio,
	backgroundImageKind,
	hasInsetShadow
} = contrastKit();

/** The rule that text the check cannot judge breaks, which each such failure names. */
export const SOLID_FILL_RULE = 'Text MUST sit on a solid fill (AGENTS.md, Look and feel)';

/**
 * The verdict on one pair: a text colour on what it sits on, both colour texts, at a computed size
 * and weight. A translucent text is composited over the background, which MUST be opaque.
 * @param {{ fg: string, bg: string, fontSizePx?: number, fontWeight?: number, scaled?: boolean }} pair
 */
export function judgePair({ fg, bg, fontSizePx = 16, fontWeight = 400, scaled = false }) {
	const background = parseColor(bg);
	const text = parseColor(fg);
	if (background === null || text === null) throw new Error(`Cannot read ${fg} or ${bg}.`);
	if (background.a !== 1) throw new Error(`The background ${bg} is not opaque.`);
	const drawn = over(text, background);
	const ratio = contrastRatio(drawn, background);
	const need = requiredRatio(fontSizePx, fontWeight, scaled);
	return { ok: ratio >= need, ratio, need, fg: hex(drawn), bg: hex(background) };
}

/**
 * Text as it is printed: one line, spaces collapsed, cut to 30 characters.
 * @param {string} text
 */
export function shortText(text) {
	const line = String(text).replace(/\s+/g, ' ').trim();
	return line.length > 30 ? `${line.slice(0, 29)}…` : line;
}

/**
 * Whether a result fails: below AAA, or not judged at all.
 * @param {Result} result
 */
export function fails(result) {
	return 'problem' in result || result.ratio < result.need;
}

/**
 * The results below AAA, and those that cannot be judged.
 * @param {Result[]} results
 */
export function failures(results) {
	return results.filter(fails);
}

/**
 * The line printed for one result that fails, or null when it passes.
 * @param {Run} run
 * @param {Result} result
 */
export function describeFailure({ label, scheme, width }, result) {
	const where = `${label}, ${scheme}, ${width}px`;
	if ('problem' in result) {
		return `${where}: "${shortText(result.text)}" cannot be judged: ${result.problem}. ${SOLID_FILL_RULE}.`;
	}
	if (result.ratio >= result.need) return null;
	return (
		`${where}: "${shortText(result.text)}" is ${result.fg} on ${result.bg}, ` +
		`${formatRatio(result.ratio, result.need)}:1, below the ${result.need}:1 that AAA needs.`
	);
}

/**
 * Runs in the page, through `page.evaluate`, and returns every visible text's verdict. It MUST be
 * self-contained: Playwright sends its source, and `kitSource` is `contrastKit`'s.
 * @param {{ kitSource: string }} options
 * @returns {Measured}
 */
export function collectTexts({ kitSource }) {
	/** @typedef {{ candidates: Rgba[], pick: Rgba }} Slot */
	/** @typedef {Slot & { alpha: number }} Paint */
	/**
	 * @typedef {{
	 *   element: Element,
	 *   box: Element,
	 *   scaled: boolean,
	 *   text: string,
	 *   font: CSSStyleDeclaration,
	 *   colourStyle: CSSStyleDeclaration,
	 *   firstLine?: boolean,
	 *   problem?: string,
	 *   innerLayer?: Rgba[],
	 *   rects: () => DOMRect[]
	 * }} Item
	 */

	// The kit's own source, which `measure` sends, so that the page and Node judge alike.
	/** @type {ReturnType<typeof contrastKit>} */
	// oxlint-disable-next-line typescript/no-unsafe-assignment, typescript/no-unsafe-call -- eval is any; the source is contrastKit's
	const kit = (0, eval)(`(${kitSource})`)();
	const { TRANSPARENT, over, fade } = kit;

	/** A text the check cannot judge from styles, which fails it. */
	class Unjudgeable extends Error {}
	/**
	 * @param {string} reason
	 * @returns {never}
	 */
	function unjudgeable(reason) {
		throw new Unjudgeable(reason);
	}

	/** @type {Record<Reason, number>} */
	const skipped = { hidden: 0, svg: 0, clipped: 0, covered: 0, behindModal: 0, offPage: 0 };
	/** @type {{ text: string, reason: Reason }[]} */
	const leftOut = [];
	/** @type {(text: string, reason: Reason) => void} */
	const leaveOut = (text, reason) => {
		skipped[reason]++;
		leftOut.push({ text, reason });
	};

	/** @type {Map<Element, Map<string, CSSStyleDeclaration>>} */
	const styles = new Map();
	/** @type {(element: Element, pseudo?: string) => CSSStyleDeclaration} */
	const style = (element, pseudo) => {
		const key = pseudo ?? '';
		let byPseudo = styles.get(element);
		if (!byPseudo) {
			byPseudo = /** @type {Map<string, CSSStyleDeclaration>} */ (new Map());
			styles.set(element, byPseudo);
		}
		let found = byPseudo.get(key);
		if (!found) byPseudo.set(key, (found = getComputedStyle(element, pseudo ?? null)));
		return found;
	};
	/** @type {(s: CSSStyleDeclaration, name: string) => string} */
	const property = (s, name) => s.getPropertyValue(name);

	/** @param {Element} element */
	const describe = (element) => {
		const id = element.id ? `#${element.id}` : '';
		const classes = [...element.classList]
			.filter((name) => !name.startsWith('svelte-'))
			.slice(0, 2)
			.map((name) => `.${name}`)
			.join('');
		return `<${element.localName}${id}${classes}>`;
	};

	/** @type {(element: Element, selector: string) => boolean} */
	const matches = (element, selector) => {
		try {
			return element.matches(selector);
		} catch {
			return false;
		}
	};

	/** @param {Element} element */
	const isTopLayer = (element) =>
		matches(element, ':modal') ||
		matches(element, ':popover-open') ||
		matches(element, ':fullscreen');

	// Colours in forms the kit cannot read, such as oklch(), are converted through a canvas.
	const canvas = document.createElement('canvas');
	canvas.width = 1;
	canvas.height = 1;
	const context = canvas.getContext('2d', { willReadFrequently: true });
	/**
	 * @param {string} text
	 * @returns {Rgba}
	 */
	const colour = (text) => {
		const parsed = kit.parseColor(text);
		if (parsed !== null) return parsed;
		if (context === null) return unjudgeable(`the colour ${text} cannot be read`);
		for (const sentinel of ['#010203', '#040506']) {
			context.fillStyle = sentinel;
			context.fillStyle = text;
			if (context.fillStyle !== sentinel) {
				context.clearRect(0, 0, 1, 1);
				context.fillRect(0, 0, 1, 1);
				const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
				return { r, g, b, a: a / 255 };
			}
		}
		return unjudgeable(`the colour ${text} cannot be read`);
	};

	/** The browser's canvas colour, in the root's colour scheme. */
	const canvasColour = () => {
		const probe = document.createElement('div');
		probe.style.background = 'Canvas';
		document.documentElement.appendChild(probe);
		const value = colour(getComputedStyle(probe).backgroundColor);
		probe.remove();
		return { ...value, a: 1 };
	};

	const MEDIA = new Set(['img', 'video', 'canvas', 'iframe', 'embed', 'object', 'svg', 'picture']);

	/**
	 * An element's background colour, as the one candidate of its layer. A gradient or an image
	 * fails the check, because text MUST sit on a solid fill.
	 * @param {CSSStyleDeclaration} s
	 * @param {string} what
	 * @returns {Rgba[]}
	 */
	const backgroundCandidates = (s, what) => {
		if (s.backgroundClip === 'text' || property(s, '-webkit-background-clip') === 'text') {
			unjudgeable(`${what} paints its text with background-clip: text`);
		}
		const kind = kit.backgroundImageKind(s.backgroundImage);
		if (kind !== null) unjudgeable(`it sits on ${kind} on ${what}`);
		return [colour(s.backgroundColor)];
	};

	/**
	 * Fails when the element paints under or over its content in ways that styles do not show at a
	 * point: an inset box-shadow, or a `::before` or `::after` with a background, border, border
	 * image or shadow.
	 * @param {Element} element
	 */
	const checkDecorations = (element) => {
		const what = describe(element);
		if (kit.hasInsetShadow(style(element).boxShadow, colour)) {
			unjudgeable(`${what} has an inset box-shadow`);
		}
		for (const pseudo of ['::before', '::after']) {
			const p = style(element, pseudo);
			if (!p.content || p.content === 'none' || p.content === 'normal' || p.display === 'none') {
				continue;
			}
			const border = ['top', 'right', 'bottom', 'left'].some(
				(side) =>
					Number.parseFloat(property(p, `border-${side}-width`) || '0') > 0 &&
					property(p, `border-${side}-style`) !== 'none' &&
					property(p, `border-${side}-style`) !== 'hidden' &&
					colour(property(p, `border-${side}-color`)).a > 0
			);
			const paints =
				border ||
				colour(p.backgroundColor).a > 0 ||
				(p.backgroundImage !== '' && p.backgroundImage !== 'none') ||
				(p.borderImageSource !== '' && p.borderImageSource !== 'none') ||
				(p.boxShadow !== '' && p.boxShadow !== 'none');
			if (paints) {
				unjudgeable(`${what}${pseudo} paints a background, border, border image or shadow`);
			}
		}
	};

	/**
	 * Fails when an effect that styles cannot model applies to the element's painting.
	 * @param {Element} element
	 */
	const checkEffects = (element) => {
		const s = style(element);
		const what = describe(element);
		const set = (/** @type {string} */ value) => value !== '' && value !== 'none';
		if (set(s.filter)) unjudgeable(`${what} has a filter`);
		if (set(property(s, 'backdrop-filter')) || set(property(s, '-webkit-backdrop-filter'))) {
			unjudgeable(`${what} has a backdrop-filter`);
		}
		if (s.mixBlendMode !== '' && s.mixBlendMode !== 'normal') {
			unjudgeable(`${what} has a mix-blend-mode`);
		}
		if (set(property(s, 'mask-image')) || set(property(s, '-webkit-mask-image'))) {
			unjudgeable(`${what} has a mask`);
		}
	};

	/** @param {Element} element */
	const isScaled = (element) => {
		const s = style(element);
		const zoom = property(s, 'zoom');
		return (
			(s.transform !== '' && s.transform !== 'none') ||
			(s.scale !== '' && s.scale !== 'none') ||
			(zoom !== '' && zoom !== '1' && zoom !== 'normal')
		);
	};

	/**
	 * The colours the text is drawn in, from its own style or its pseudo-element's.
	 * @param {CSSStyleDeclaration} s
	 * @returns {Rgba[]}
	 */
	const textColours = (s) => {
		const colours = [];
		const fill = colour(property(s, '-webkit-text-fill-color') || s.color);
		if (fill.a > 0) colours.push(fill);
		if (Number.parseFloat(property(s, '-webkit-text-stroke-width') || '0') > 0) {
			const stroke = colour(property(s, '-webkit-text-stroke-color'));
			if (stroke.a > 0) colours.push(stroke);
		}
		if (colours.length === 0 && s.textShadow !== '' && s.textShadow !== 'none') {
			for (const token of kit.colourTokens(s.textShadow)) {
				const shadow = colour(token);
				if (shadow.a > 0) colours.push(shadow);
			}
		}
		return colours.length > 0 ? colours : [fill];
	};

	/**
	 * `::first-line` and `::first-letter` colours of the text's block, where they differ.
	 * @param {Element} element
	 */
	const firstLineColours = (element) => {
		let block = element;
		while (block.parentElement && style(block).display.startsWith('inline')) {
			block = block.parentElement;
		}
		const colours = [];
		const own = style(block).color;
		for (const pseudo of ['::first-line', '::first-letter']) {
			const s = style(block, pseudo);
			if (s.color !== own) colours.push(...textColours(s));
		}
		return colours;
	};

	/** @type {(rect: DOMRect, x: number, y: number) => boolean} */
	const contains = (rect, x, y) =>
		x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom;

	/**
	 * Whether an ancestor that clips its content cuts the point away.
	 * @type {(element: Element, x: number, y: number) => boolean}
	 */
	const clippedAt = (element, x, y) => {
		for (
			let e = /** @type {Element | null} */ (element);
			e && e !== document.documentElement;
			e = e.parentElement
		) {
			const s = style(e);
			const overflowClips = s.overflowX !== 'visible' || s.overflowY !== 'visible';
			const clipped =
				(s.clip !== '' &&
					s.clip !== 'auto' &&
					(s.position === 'absolute' || s.position === 'fixed')) ||
				(s.clipPath !== '' && s.clipPath !== 'none');
			if (clipped) return true;
			if (overflowClips && !contains(e.getBoundingClientRect(), x, y)) return true;
		}
		return false;
	};

	/**
	 * The paint at a point of an element that is not one of the text's ancestors.
	 * @param {Element} element
	 * @param {Element | null} stopAt
	 * @returns {Paint | null}
	 */
	const paintOf = (element, stopAt) => {
		if (style(element).display === 'contents') return null;
		if (MEDIA.has(element.localName)) {
			unjudgeable(`an image, ${describe(element)}, is painted where the text is`);
		}
		const candidates = backgroundCandidates(style(element), describe(element));
		if (candidates.every((c) => c.a === 0)) return null;
		let alpha = 1;
		for (let e = /** @type {Element | null} */ (element); e && e !== stopAt; e = e.parentElement) {
			if (style(e).display === 'contents') continue;
			alpha *= Number(style(e).opacity);
			checkEffects(e);
		}
		return { candidates, alpha, pick: candidates[0] };
	};

	// The page's base: the html element's background over the canvas, or the body's, which the
	// browser draws on the canvas when the html element has none.
	const pageBase = (() => {
		const canvasBase = canvasColour();
		const html = style(document.documentElement);
		const htmlColours = backgroundCandidates(html, '<html>');
		if (html.backgroundImage !== 'none' || htmlColours.some((c) => c.a > 0)) {
			return { candidates: htmlColours.map((c) => over(c, canvasBase)), bodyPropagated: false };
		}
		const body = style(document.body);
		return {
			candidates: backgroundCandidates(body, '<body>').map((c) => over(c, canvasBase)),
			bodyPropagated: true
		};
	})();

	/**
	 * The verdict at one point of the viewport: the worst ratio over the colours the text is drawn
	 * in, or `{ hidden }` when the text is not drawn there.
	 * @param {Item & { colours: Rgba[] }} item
	 * @param {number} x
	 * @param {number} y
	 * @returns {{ hidden: 'clipped' | 'covered' } | { ratio: number, fg: string, bg: string }}
	 */
	const judgeAt = (item, x, y) => {
		const hits = document.elementsFromPoint(x, y);
		const index = hits.indexOf(item.box);
		if (index < 0) return { hidden: 'clipped' };

		// The text's ancestors, up to the html element or to a top-layer element such as a modal
		// dialog, whose own ancestors do not apply to it.
		/** @type {Element[]} */
		const chain = [];
		for (let e = /** @type {Element | null} */ (item.element); e; e = e.parentElement) {
			if (style(e).display !== 'contents') chain.push(e);
			if (isTopLayer(e)) break;
		}
		const top = chain[chain.length - 1];
		const topLayer = isTopLayer(top);
		const inChain = new Set(chain);
		for (const element of new Set([...chain, ...hits])) checkDecorations(element);
		/** @type {Slot[]} */
		const slots = [];

		const levels = chain.map((element) => {
			checkEffects(element);
			const s = style(element);
			const isRoot = element === document.documentElement;
			const propagated = element === document.body && pageBase.bodyPropagated;
			/** @type {Slot | null} */
			let background = null;
			if (!isRoot && !propagated && s.visibility === 'visible') {
				if ([...element.getClientRects()].some((rect) => contains(rect, x, y))) {
					const candidates = backgroundCandidates(s, describe(element));
					if (candidates.some((c) => c.a > 0)) {
						background = { candidates, pick: candidates[0] };
						slots.push(background);
					}
				}
			}
			/** @type {Paint[]} */
			const intruders = [];
			return { element, background, intruders, opacity: isRoot ? 1 : Number(s.opacity) };
		});

		// Elements the hit test finds under the text that are not its ancestors, such as a positioned
		// sibling, are painted between the text and the ancestor that holds them both.
		for (const element of hits.slice(index + 1)) {
			if (inChain.has(element)) continue;
			if (topLayer && !top.contains(element)) continue;
			const level = levels.find((l) => l.element.contains(element));
			if (!level) continue;
			const paint = paintOf(element, level.element);
			if (paint) {
				level.intruders.unshift(paint);
				slots.push(paint);
			}
		}

		// Elements painted over the text tint it and what it sits on alike, or hide it.
		/** @type {Paint[]} */
		const overlays = [];
		for (const element of hits.slice(0, index)) {
			if (element.contains(item.box)) continue;
			const level = levels.find((l) => l.element.contains(element));
			const paint = paintOf(element, level ? level.element : null);
			if (!paint) continue;
			if (paint.alpha >= 1 && paint.candidates.every((c) => c.a >= 1)) return { hidden: 'covered' };
			overlays.unshift(paint);
			slots.push(paint);
		}

		/** @type {Slot} */
		const base = { candidates: pageBase.candidates, pick: pageBase.candidates[0] };
		slots.push(base);
		/** @type {Slot | null} */
		let backdrop = null;
		if (topLayer) {
			const candidates = backgroundCandidates(
				style(top, '::backdrop'),
				`${describe(top)}::backdrop`
			);
			backdrop = { candidates, pick: candidates[0] };
			slots.push(backdrop);
		}
		/** @type {Slot | null} */
		const inner = item.innerLayer
			? { candidates: item.innerLayer, pick: item.innerLayer[0] }
			: null;
		if (inner) slots.push(inner);
		/** @type {Slot} */
		const text = { candidates: item.colours, pick: item.colours[0] };
		slots.push(text);

		/** @param {boolean} withText */
		const compose = (withText) => {
			let content = withText ? text.pick : TRANSPARENT;
			if (inner) content = over(content, inner.pick);
			for (const level of levels) {
				let group = level.background ? level.background.pick : TRANSPARENT;
				for (const intruder of level.intruders) {
					group = over(fade(intruder.pick, intruder.alpha), group);
				}
				content = fade(over(content, group), level.opacity);
			}
			const beneath = backdrop ? over(backdrop.pick, base.pick) : base.pick;
			let result = over(content, beneath);
			for (const overlay of overlays) result = over(fade(overlay.pick, overlay.alpha), result);
			return result;
		};

		const combinations = slots.reduce((n, slot) => n * slot.candidates.length, 1);
		if (combinations > 4096) unjudgeable('it is drawn in too many layers to judge');
		/** @type {{ ratio: number, fg: string, bg: string } | null} */
		let worst = null;
		for (let n = 0; n < combinations; n++) {
			let rest = n;
			for (const slot of slots) {
				slot.pick = slot.candidates[rest % slot.candidates.length];
				rest = Math.floor(rest / slot.candidates.length);
			}
			const fg = compose(true);
			const bg = compose(false);
			const ratio = kit.contrastRatio(fg, bg);
			if (worst === null || ratio < worst.ratio) {
				worst = { ratio, fg: kit.hex(fg), bg: kit.hex(bg) };
			}
		}
		return worst ?? unjudgeable('nothing was composited');
	};

	const viewport = () => ({
		width: document.documentElement.clientWidth,
		height: document.documentElement.clientHeight
	});
	/** @param {DOMRect} rect */
	const centreInView = (rect) => {
		const { width, height } = viewport();
		const x = rect.left + rect.width / 2;
		const y = rect.top + rect.height / 2;
		return x >= 0 && x < width && y >= 0 && y < height;
	};

	/**
	 * The item's k-th box, scrolled so that its centre is in the viewport, or null.
	 * @param {Item} item
	 * @param {number} k
	 * @returns {DOMRect | null}
	 */
	const bringIntoView = (item, k) => {
		let rect = item.rects().at(k);
		if (!rect || centreInView(rect)) return rect ?? null;
		item.box.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
		rect = item.rects().at(k);
		if (!rect || centreInView(rect)) return rect ?? null;
		const { width, height } = viewport();
		window.scrollBy({
			left: rect.left + rect.width / 2 - width / 2,
			top: rect.top + rect.height / 2 - height / 2,
			behavior: 'instant'
		});
		rect = item.rects().at(k);
		return rect && centreInView(rect) ? rect : null;
	};

	/**
	 * @param {Item & { colours: Rgba[] }} item
	 * @returns {{ skip: Reason } | { ratio: number, fg: string, bg: string }}
	 */
	const judgeItem = (item) => {
		const rects = item.rects();
		if (rects.length === 0) return { skip: 'hidden' };
		/** @type {{ ratio: number, fg: string, bg: string } | null} */
		let worst = null;
		let covered = 0;
		let offPage = 0;
		for (let k = 0; k < Math.min(rects.length, 8); k++) {
			const rect = bringIntoView(item, k);
			if (rect === null) {
				// Scrolling could not reach it: it is cut away by an ancestor, or it lies beyond the
				// page's top or left edge, where no scrolling reaches.
				const r = item.rects().at(k);
				if (r && clippedAt(item.element, r.left + r.width / 2, r.top + r.height / 2)) continue;
				if (r && (r.right + window.scrollX <= 0 || r.bottom + window.scrollY <= 0)) {
					offPage++;
					continue;
				}
				unjudgeable('the check could not bring it into view');
			}
			const { width } = viewport();
			const y = rect.top + rect.height / 2;
			const left = Math.max(rect.left, 0.5);
			const right = Math.min(rect.right, width - 0.5);
			for (const f of [1 / 6, 1 / 2, 5 / 6]) {
				const x = left + (right - left) * f;
				const verdict = judgeAt(item, x, y);
				if ('hidden' in verdict) {
					if (verdict.hidden === 'covered') covered++;
					else if (!clippedAt(item.element, x, y)) {
						unjudgeable('the browser does not find it where it is drawn');
					}
				} else if (worst === null || verdict.ratio < worst.ratio) worst = verdict;
			}
		}
		if (worst !== null) return worst;
		if (covered > 0) return { skip: 'covered' };
		return { skip: offPage > 0 ? 'offPage' : 'clipped' };
	};

	/**
	 * The element whose box the text is drawn in: the nearest that is not display: contents.
	 * @param {Element} element
	 */
	const boxOf = (element) => {
		let e = element;
		while (e.parentElement && style(e).display === 'contents') e = e.parentElement;
		return e;
	};

	// WebKit has taken each pair of names in turn; it ignores the names it does not know.
	const visibilityOptions = {
		opacityProperty: true,
		visibilityProperty: true,
		checkOpacity: true,
		checkVisibilityCSS: true
	};
	/** @param {Element} element */
	const visible = (element) => element.checkVisibility(visibilityOptions);

	// Inert content is drawn as usual, and the HTML standard lets the hit test skip it, so the check
	// lifts `inert` while it measures. Today's WebKit finds it with `pointer-events` forced, so the
	// spec shows the result, not this step. A modal dialog makes the rest of the page inert without
	// the attribute; that text is behind the dialog's backdrop and is left out.
	const inert = [...document.querySelectorAll('[inert]')];
	for (const element of inert) element.removeAttribute('inert');
	const forced = document.createElement('style');
	forced.textContent =
		'*, *::before, *::after { pointer-events: auto !important; scroll-behavior: auto !important; }';
	document.documentElement.appendChild(forced);
	// An `!important` rule of the page's own can still win over that one, so every element also gets
	// it inline, which wins over any rule in a stylesheet, and gets its own `style` back afterwards.
	/** @type {[HTMLElement | SVGElement, string | null][]} */
	const inlineStyles = [];
	for (const element of document.querySelectorAll('*')) {
		const inline = /** @type {unknown} */ (element);
		if (!(inline instanceof HTMLElement || inline instanceof SVGElement)) continue;
		inlineStyles.push([inline, inline.getAttribute('style')]);
		inline.style.setProperty('pointer-events', 'auto', 'important');
	}

	try {
		const modals = [...document.querySelectorAll('*')].filter((e) => matches(e, ':modal'));
		const root = modals.at(-1) ?? document.body;

		/** @type {Item[]} */
		const items = [];
		/**
		 * @param {Element} element
		 * @param {Omit<Item, 'element' | 'box' | 'scaled'>} extra
		 */
		const add = (element, extra) => {
			let scaled = false;
			for (let e = /** @type {Element | null} */ (element); e; e = e.parentElement) {
				if (isScaled(e)) scaled = true;
			}
			items.push({ element, box: boxOf(element), scaled, ...extra });
		};
		/** @param {Element} element */
		const boxRects = (element) => () =>
			[...element.getClientRects()].filter((r) => r.width >= 1 && r.height >= 1);

		// Text nodes.
		const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			const data = node.nodeValue ?? '';
			const element = node.parentElement;
			if (data.trim() === '' || !element) continue;
			if (element.closest('svg')) {
				leaveOut(data, 'svg');
				continue;
			}
			if (!root.contains(element)) {
				leaveOut(data, 'behindModal');
				continue;
			}
			if (!visible(element)) {
				leaveOut(data, 'hidden');
				continue;
			}
			const range = document.createRange();
			range.selectNodeContents(node);
			add(element, {
				text: data,
				font: style(element),
				colourStyle: style(element),
				firstLine: true,
				rects: () => [...range.getClientRects()].filter((r) => r.width >= 1 && r.height >= 1)
			});
		}

		// Form controls, whose text is not in the document's text nodes.
		const TEXT_TYPES = new Set(['text', 'search', 'email', 'url', 'tel', 'number', 'password']);
		const DATE_TYPES = new Set(['date', 'time', 'datetime-local', 'month', 'week']);
		const BUTTON_TYPES = new Set(['submit', 'button', 'reset']);
		for (const element of root.querySelectorAll('input, textarea, select')) {
			if (!visible(element)) {
				leaveOut(element.localName, 'hidden');
				continue;
			}
			// Narrowed through `unknown`, because the Workers types' own `Element` is not the DOM's.
			const control = /** @type {unknown} */ (element);
			const s = style(element);
			const own = { font: s, colourStyle: s, rects: boxRects(element) };
			if (control instanceof HTMLSelectElement) {
				if (!control.multiple && control.size <= 1) {
					const chosen = control.selectedOptions[0];
					if (chosen && chosen.text.trim() !== '') add(element, { ...own, text: chosen.text });
				} else {
					for (const option of control.options) {
						const o = style(option);
						add(element, {
							...own,
							text: option.text,
							font: o,
							colourStyle: o,
							innerLayer: backgroundCandidates(o, describe(option))
						});
					}
				}
				continue;
			}
			if (!(control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement))
				continue;
			const type = control instanceof HTMLInputElement ? control.type : 'textarea';
			if (TEXT_TYPES.has(type) || type === 'textarea') {
				if (control.value !== '') {
					add(element, { ...own, text: type === 'password' ? '(password)' : control.value });
				} else if (control.placeholder) {
					const p = style(element, '::placeholder');
					add(element, { ...own, text: control.placeholder, font: p, colourStyle: p });
				}
			} else if (DATE_TYPES.has(type)) {
				add(element, { ...own, text: control.value || `(empty ${type} field)` });
			} else if (BUTTON_TYPES.has(type)) {
				add(element, { ...own, text: control.value || type });
			} else if (type === 'file' && control instanceof HTMLInputElement) {
				const file = control.files?.[0];
				add(element, { ...own, text: file ? file.name : 'No file chosen' });
				const b = style(element, '::file-selector-button');
				add(element, {
					...own,
					text: 'Choose File',
					font: b,
					colourStyle: b,
					innerLayer: backgroundCandidates(b, `${describe(element)}::file-selector-button`)
				});
			}
		}

		// Generated content and list numbers.
		const BULLETS = new Set([
			'none',
			'disc',
			'circle',
			'square',
			'disclosure-open',
			'disclosure-closed'
		]);
		for (const element of [root, ...root.querySelectorAll('*')]) {
			if (element.closest('svg') || !visible(element)) continue;
			for (const pseudo of ['::before', '::after']) {
				const p = style(element, pseudo);
				if (p.display === 'none' || p.visibility !== 'visible') continue;
				const content = p.content;
				if (!content || content === 'none' || content === 'normal') continue;
				let text = '';
				for (const match of content.matchAll(/"((?:[^"\\]|\\.)*)"|attr\(([^)]*)\)|counters?\(/g)) {
					if (match[1] !== undefined) text += match[1].replace(/\\(.)/g, '$1');
					else if (match[2] !== undefined) text += element.getAttribute(match[2].trim()) ?? '';
					else text += '0';
				}
				if (text.trim() === '') continue;
				if (p.position === 'absolute' || p.position === 'fixed') {
					// Its box is not its element's, and the check cannot find where it is drawn.
					add(element, {
						text: `${pseudo} ${text}`,
						font: p,
						colourStyle: p,
						problem: `its ${pseudo} is positioned away from its element`,
						rects: boxRects(element)
					});
					continue;
				}
				add(element, {
					text: `${pseudo} ${text}`,
					font: p,
					colourStyle: p,
					innerLayer: backgroundCandidates(p, `${describe(element)}${pseudo}`),
					rects: boxRects(element)
				});
			}
			const s = style(element);
			if (
				s.display === 'list-item' &&
				!BULLETS.has(s.listStyleType) &&
				s.listStyleImage === 'none'
			) {
				const m = style(element, '::marker');
				add(element, { text: '(list number)', font: m, colourStyle: m, rects: boxRects(element) });
			}
		}

		/** @type {Result[]} */
		const results = [];
		for (const item of items) {
			if (item.problem !== undefined) {
				results.push({ text: item.text, problem: item.problem });
				continue;
			}
			try {
				const colours = textColours(item.colourStyle);
				if (item.firstLine) colours.push(...firstLineColours(item.element));
				const fontSize = Number.parseFloat(item.font.fontSize);
				const fontWeight = Number.parseInt(item.font.fontWeight, 10);
				const need = kit.requiredRatio(fontSize, fontWeight, item.scaled);
				const verdict = judgeItem({ ...item, colours });
				if ('skip' in verdict) leaveOut(item.text, verdict.skip);
				else
					results.push({
						text: item.text,
						ratio: verdict.ratio,
						need,
						fg: verdict.fg,
						bg: verdict.bg
					});
			} catch (error) {
				if (error instanceof Unjudgeable) results.push({ text: item.text, problem: error.message });
				else throw error;
			}
		}
		return { results, skipped, leftOut, modal: modals.length > 0 };
	} finally {
		forced.remove();
		for (const [inline, attribute] of inlineStyles) {
			// WebKit writes an inline change to the attribute lazily, and would write it back after a
			// removal, so the attribute is read, which writes it, before it is put back.
			inline.getAttribute('style');
			if (attribute === null) inline.removeAttribute('style');
			else inline.setAttribute('style', attribute);
		}
		for (const element of inert) element.setAttribute('inert', '');
	}
}

/**
 * Runs the measurement in a page that has already loaded.
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<Measured>}
 */
export async function measure(page) {
	return page.evaluate(collectTexts, { kitSource: contrastKit.toString() });
}

/** The fixture the check measures before the pages, which MUST give exactly one failure. */
export const CANARY_HTML = `<!doctype html><html><body style="margin:0;background:#ffffff">
<p style="color:#000000">Black on white</p>
<p style="color:#ffffff;background:#2e7d32">White on green</p>
</body></html>`;

/** The browser sizes: Terry's phone, as the phone guard uses it, and a desktop. */
export const WIDTHS = [
	{
		width: 402,
		options: {
			viewport: { width: 402, height: 874 },
			deviceScaleFactor: 3,
			isMobile: true,
			hasTouch: true
		}
	},
	{ width: 1280, options: { viewport: { width: 1280, height: 800 } } }
];

export const SCHEMES = ['dark', 'light'];

/** A flight id that `e2e/seed.sql` does not hold, for the 404 page. */
export const MISSING_FLIGHT_ID = '00000000-0000-4000-8000-000000000404';

/** The page list, imported from scripts/page-paths.js and never copied. */
export const PATHS_CHECKED = PATHS;

/**
 * Each page's own `h1`, the mark that the page drawn is the one asked for. The root error page,
 * which a failed load draws in its place, has the same footer, so the footer alone does not tell
 * them apart. A new page in `PATHS` MUST have its heading here, or the check fails on it.
 * @type {Record<string, string>}
 */
export const HEADINGS = {
	'/pace': 'Pace',
	'/years': 'Years',
	'/flights': 'Flights',
	'/flights/new': 'Add a flight',
	[`/flights/${FLIGHT_ID}`]: 'Edit flight',
	[`/flights/${TICKETED_FLIGHT_ID}`]: 'Edit flight',
	'/flights/import': 'Import flights',
	'/activity': 'PQP activity',
	'/activity/new': 'Add PQP activity',
	[`/activity/${ACTIVITY_ID}`]: 'Edit PQP activity',
	'/tickets/new': 'New ticket',
	[`/tickets/${TICKET_ID}`]: 'Edit ticket',
	'/export': 'Export'
};

/** The fictional year that `toBookYear` gives, far in the future. */
const TO_BOOK_YEAR = 2098;

/**
 * The years API's answer for a fictional year whose Silver is On pace and whose Gold is Fly more, each with
 * three cabins to choose from, and with both projected lines, and a made-up simulation (card #173): a
 * chance beside each badge, a likely range and a what-if for each cabin. Every flight, activity row,
 * threshold, typical PQP and chance is made up.
 */
export function toBookYear() {
	const activity = { description: 'Fictional activity', pqf: 0, annualRecurring: false };
	const report = yearReport(
		TO_BOOK_YEAR,
		[
			{ departureDate: `${TO_BOOK_YEAR - 1}-12-03`, pqp: 13725, pqf: true },
			{ departureDate: `${TO_BOOK_YEAR}-02-03`, pqp: 2700, pqf: true },
			{ departureDate: `${TO_BOOK_YEAR}-09-14`, pqp: 1500, pqf: true }
		],
		[{ ...activity, date: `${TO_BOOK_YEAR}-03-01`, pqpTenths: 3000 }],
		{
			activityYear: TO_BOOK_YEAR,
			statusYear: TO_BOOK_YEAR + 1,
			source: 'https://example.com/fictional-thresholds',
			checked: '2095-01-01',
			tiers: {
				silver: { pqp: 6000, combined: null, unitedFlights: 4 },
				gold: { pqp: 12000, combined: null, unitedFlights: 4 }
			}
		},
		`${TO_BOOK_YEAR}-06-16`,
		[
			{ cabin: 'premium_economy', typicalPqp: 520 },
			{ cabin: 'first', typicalPqp: 710 },
			{ cabin: 'business', typicalPqp: 1450 }
		]
	);
	if (report.pace === null) throw new Error(`The fictional ${TO_BOOK_YEAR} has no pace.`);
	// Made-up prices (card #186): the year's two flights, one with a price and one with an estimate, and
	// the history of every cabin's flights that costs the trips to book, Premium Plus having none, so that
	// its trips have no cost. The costs are those of `costedReport`, as the years API gives them.
	/**
	 * @param {number} pqp
	 * @param {import('../src/lib/flight-format.ts').Cabin} cabin
	 * @param {number | 'estimate'} price
	 * @param {number | null} flownMiles
	 */
	const costFlight = (pqp, cabin, price, flownMiles) => ({
		priceCents: price === 'estimate' ? pqp * 100 : price,
		isEstimate: price === 'estimate',
		pqp,
		cabin,
		flownMiles
	});
	const costs = costedReport(
		report,
		[
			costFlight(2700, 'premium_economy', 150_000, 1800),
			costFlight(1500, 'first', 'estimate', 2400)
		],
		cabinHistoryTotals([
			costFlight(900, 'premium_economy', 90_000, 1200),
			costFlight(700, 'first', 'estimate', 1500),
			costFlight(1450, 'business', 160_000, 3000)
		])
	);
	if (costs.pace === null) throw new Error(`The fictional ${TO_BOOK_YEAR} has no pace.`);
	/**
	 * Silver's made-up chance and Gold's.
	 * @param {number} silver
	 * @param {number} gold
	 * @returns {{ tier: 'silver' | 'gold', chancePercent: number }[]}
	 */
	const chances = (silver, gold) => [
		{ tier: 'silver', chancePercent: silver },
		{ tier: 'gold', chancePercent: gold }
	];
	const pace = simulatedPace(costs.pace, {
		runs: 100,
		tiers: chances(97, 58),
		range: { lowTenths: 109000, highTenths: 131000 },
		whatIfs: [
			{ cabin: 'premium_economy', typicalPqp: 520, tiers: chances(98, 66) },
			{ cabin: 'first', typicalPqp: 710, tiers: chances(98, 71) },
			{ cabin: 'business', typicalPqp: 1450, tiers: chances(99, 84) }
		]
	});
	return [yearReportJson({ ...costs, pace })];
}

/** The line that a page for a computer shows a phone, and the link under it (card #190). */
export const COMPUTER_LINE = 'This page is for a computer.';
export const COMPUTER_LINK = 'Go to Pace';

/**
 * Whether a page of `PATHS` is for a computer: every page but the two for a phone, which shows a
 * phone only its heading, `COMPUTER_LINE` and `COMPUTER_LINK` (E1.08-T01-S02, card #190).
 * @param {string} path
 * @returns {boolean}
 */
export function isComputerPage(path) {
	return path !== '/pace' && path !== '/years';
}

/**
 * The texts that a page for a computer MUST show at a phone's width: its heading, the line and the
 * link. The check judges each at AAA in both schemes, and fails when one was not judged.
 * @param {string} path
 * @returns {string[]}
 */
export function phoneTextsOf(path) {
	return [HEADINGS[path], COMPUTER_LINE, COMPUTER_LINK];
}

/**
 * `years` gives an answer to serve in place of the years API's, `computerTexts` the texts that the
 * check MUST have judged at a computer's width, `phoneTexts` the texts that it MUST have judged at a
 * phone's, and `opener` the accessible name of the button that
 * opens the dialog of an `openDialog` target, where it is not the first flight's Delete button.
 * @typedef {{
 *   path: string,
 *   label: string,
 *   heading?: string,
 *   errorPage?: boolean,
 *   openDialog?: boolean,
 *   opener?: string,
 *   years?: () => unknown,
 *   computerTexts?: readonly string[],
 *   phoneTexts?: readonly string[]
 * }} Target
 */

/**
 * Every page the check visits: each of `PATHS`, then `/years` with trips to book, the 404 page and the
 * open delete dialogs of a flight and of a ticket.
 * @type {Target[]}
 */
export const TARGETS = [
	...PATHS.map((path) => ({
		path,
		label: path,
		heading: HEADINGS[path],
		...(isComputerPage(path) ? { phoneTexts: phoneTextsOf(path) } : {})
	})),
	{
		path: `/years/${TO_BOOK_YEAR}`,
		label: '/years with trips to book',
		heading: HEADINGS['/years'],
		years: toBookYear,
		computerTexts: [
			'Projected PQP',
			'Current total as of 2098-06-16:',
			'Projected flight PQP with 6.5 months remaining:',
			'7,410',
			'Projected activity PQP with 6.5 months remaining:',
			'162',
			'Estimated PQP by Dec 31:',
			'12,072',
			'Projected: 201%',
			'Book 2,538 PQP more to stay Safe, any one of:',
			'Economy Plus:',
			'5',
			// A row's words and its typical PQP, each a text of its own (card #176).
			'trips, typically',
			'520',
			'PQP each',
			'First:',
			'4',
			'710',
			'Polaris:',
			'2',
			'1,450',
			'Projected: 100%',
			'Book 9,738 PQP more to reach Safe, any one of:',
			'19',
			'14',
			'7',
			'Likely PQP by Dec 31, 8 years in 10:',
			'10,900 to 13,100',
			'97%',
			'58%',
			'chance',
			'Chance of Silver with one more trip:',
			'Chance of Gold with one more trip:',
			'98%',
			'99%',
			'66%',
			'71%',
			'84%',
			// What each cabin's trips cost, `about` and an amount of each, each a text of its own (card #186).
			'about',
			'$2,600',
			'$2,840',
			'$3,200',
			'$9,880',
			'$9,940',
			'$11,200',
			// The table of the year's flight costs, its headings and its cells (card #186). First has an
			// estimate alone, so its PQP per dollar is left out.
			'Flight costs',
			'PQP per $',
			'$ per mile',
			'PQP per flight',
			'Flights',
			'All flights',
			'Economy Plus',
			'First',
			'1.80',
			'$0.72',
			'2,100',
			'1 priced, 1 est.',
			'$0.84',
			'2,700',
			'1 priced',
			'$0.63',
			'1,500',
			'1 est.'
		]
	},
	{
		path: `/flights/${MISSING_FLIGHT_ID}`,
		label: 'A missing flight (404)',
		heading: 'Error 404',
		errorPage: true
	},
	{
		path: '/flights',
		label: '/flights with its delete dialog open',
		heading: HEADINGS['/flights'],
		openDialog: true
	},
	{
		// The ticket's delete dialog, opened from the ticket page's Delete ticket button (card #188).
		path: `/tickets/${TICKET_ID}`,
		label: '/tickets/<id> with its delete dialog open',
		heading: HEADINGS[`/tickets/${TICKET_ID}`],
		openDialog: true,
		opener: 'Delete ticket',
		computerTexts: [
			'Delete this ticket?',
			'This cannot be undone. Its flights are taken off it, so each has no price and shows an estimate until it has a price or another ticket.',
			'Base airfare',
			'$876.54',
			'Flights',
			'2',
			'Cancel',
			'Delete'
		]
	}
];

/** An error page's heading, from the root `+error.svelte`. */
const ERROR_HEADING = /^Error \d+$/;

/**
 * Why a run did not see the page it was asked for, if it did not: an empty list when it did. The
 * page drawn MUST carry the target's own heading, and only the 404 target MAY be the error page.
 * A run that judged no footer line, or for the dialog no text in it, did not see the page either.
 * @param {Target} target
 * @param {{ results: Result[], modal: boolean, headings: string[] }} run
 * @returns {string[]}
 */
export function judgeRun(target, { results, modal, headings }) {
	const reasons = [];
	const drawn = headings.map((h) => h.replace(/\s+/g, ' ').trim());
	const error = drawn.find((h) => ERROR_HEADING.test(h));
	if (target.heading === undefined) {
		reasons.push('no heading is recorded for this page in HEADINGS of scripts/check-contrast.js');
	} else if (!drawn.includes(target.heading)) {
		reasons.push(
			`it drew no "${target.heading}" heading, so it is not the page asked for, or, if the ` +
				'heading changed on purpose, update HEADINGS in scripts/check-contrast.js'
		);
	}
	if (!target.errorPage && error !== undefined) {
		reasons.push(`it drew the error page, "${error}", in place of the page`);
	}
	const saw = target.openDialog
		? modal && results.length > 0
		: results.some((r) => r.text.trim().startsWith('Latest backup:'));
	if (!saw) {
		const missing = target.openDialog ? 'no text in the dialog' : 'no footer line';
		reasons.push(`the check found ${missing}, so it did not see the page`);
	}
	return reasons;
}

/** The width from which `/years` shows what is for planning on a computer, in CSS pixels. */
const COMPUTER_WIDTH = 1024;

/**
 * The target's `computerTexts` that a run at a computer's width did not judge, and its `phoneTexts` that
 * a run at a narrower width did not, as reasons why it did not see all of the page: an empty list when
 * it judged every one.
 * @param {Target} target
 * @param {number} width
 * @param {Result[]} results
 * @returns {string[]}
 */
export function unjudgedTexts({ computerTexts = [], phoneTexts = [] }, width, results) {
	const judged = new Set(results.map(({ text }) => text.replace(/\s+/g, ' ').trim()));
	return (width < COMPUTER_WIDTH ? phoneTexts : computerTexts)
		.filter((text) => !judged.has(text))
		.map((text) => `it did not judge "${text}", which the page MUST show at this width`);
}

/**
 * Whether the check opens a target at a width. A delete dialog is opened from a button that only a
 * computer's width shows, because the page it belongs to is for a computer (card #190).
 * @param {Target} target
 * @param {number} width
 * @returns {boolean}
 */
export function runsAt({ openDialog }, width) {
	return !(openDialog && width < COMPUTER_WIDTH);
}

/**
 * Loads a page in a scheme and waits until it is stable.
 * @param {import('@playwright/test').BrowserContext} context
 * @param {string} origin
 * @param {Target} target
 * @param {string} scheme
 */
async function openStable(context, origin, target, scheme) {
	const page = await context.newPage();
	const { years } = target;
	if (years) await page.route('**/api/*/years', (route) => route.fulfill({ json: years() }));
	// `/years` is opened at the seeded year, whichever year it shows first (scripts/page-paths.js).
	const response = await page.goto(`${origin}${seededAddress(target.path)}`);
	if (response?.status() !== 200) {
		throw new Error(`${target.label} answered ${response?.status()}.`);
	}
	await page
		.getByText(/^Latest backup:/)
		.first()
		.waitFor({ state: 'visible', timeout: 30_000 });
	await page.waitForFunction(pageIsSettled, SETTLED_NAMES);
	await page.waitForLoadState('networkidle');
	if (target.openDialog) {
		const opener =
			target.opener === undefined
				? page.locator('button[title="Delete"]').first()
				: page.getByRole('button', { name: target.opener, exact: true });
		await opener.click();
		await page.waitForFunction(() => document.querySelector('dialog:modal') !== null);
	}
	await page.evaluate(async (wanted) => {
		document.documentElement.setAttribute('data-theme', wanted);
		await document.fonts.ready;
		await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
	}, scheme);
	await page.waitForFunction(pageIsSettled, SETTLED_NAMES);
	return page;
}

async function main() {
	const server = await createServer({ server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
	const browser = await webkit.launch();
	let failed = false;
	const totals = { texts: 0, pairs: new Set(), runs: 0, failures: 0 };
	/** @type {Partial<Record<Reason, number>>} */
	const left = {};
	try {
		// The canary: the measurement MUST find a known failure before its silence means anything.
		const canaryContext = await browser.newContext(WIDTHS[0].options);
		const canary = await canaryContext.newPage();
		await canary.setContent(CANARY_HTML);
		const { results: canaryResults } = await measure(canary);
		const canaryFailures = failures(canaryResults);
		const [found] = canaryFailures;
		if (
			canaryResults.length !== 2 ||
			canaryFailures.length !== 1 ||
			'problem' in found ||
			formatRatio(found.ratio) !== '5.13'
		) {
			throw new Error(
				'The check is blind: its fixture of one known failure, #ffffff on #2e7d32 at 5.13:1, ' +
					`gave ${JSON.stringify(canaryResults)}.`
			);
		}
		await canaryContext.close();

		await server.listen();
		const address = server.httpServer?.address();
		if (address === null || address === undefined || typeof address === 'string') {
			throw new Error('The dev server did not report a port.');
		}
		const origin = `http://127.0.0.1:${address.port}`;

		// The seed MUST be in the database the app reads, or the pages would have little text to judge.
		const seeded = await fetch(`${origin}/api/${API_VERSION}/flights/${FLIGHT_ID}`, {
			headers: { accept: 'application/json' }
		});
		await seeded.arrayBuffer();
		if (seeded.status !== 200) {
			throw new Error(
				`The API answered ${seeded.status} for the seeded flight: run npm run db:migrate:local ` +
					'and npm run e2e:seed.'
			);
		}

		for (const { width, options } of WIDTHS) {
			for (const scheme of SCHEMES) {
				const context = await browser.newContext(options);
				await context.addInitScript((wanted) => {
					try {
						localStorage.setItem('mdt-theme', wanted);
					} catch {
						// Without storage, the attribute that the check sets still chooses the scheme.
					}
				}, scheme);
				for (const target of TARGETS) {
					if (!runsAt(target, width)) continue;
					const where = `${target.label}, ${scheme}, ${width}px`;
					let page;
					try {
						page = await openStable(context, origin, target, scheme);
					} catch (error) {
						throw new Error(`${where}: the page did not become stable.`, { cause: error });
					}
					const { results, skipped, modal } = await measure(page);
					const headings = await page.locator('h1').allTextContents();
					const theme = await page.evaluate(() =>
						document.documentElement.getAttribute('data-theme')
					);
					await page.close();
					totals.runs++;
					if (theme !== scheme) {
						failed = true;
						console.error(`${where}: the page changed data-theme to ${theme}.`);
					}
					// A run that saw the error page, or judged nothing, would pass for want of looking.
					for (const reason of [
						...judgeRun(target, { results, modal, headings }),
						...unjudgedTexts(target, width, results)
					]) {
						failed = true;
						console.error(`${where}: ${reason}.`);
					}
					let below = 0;
					for (const result of results) {
						totals.texts++;
						if (!('problem' in result))
							totals.pairs.add(`${result.fg} ${result.bg} ${result.need}`);
						const line = describeFailure({ label: target.label, scheme, width }, result);
						if (line !== null) {
							below++;
							console.error(line);
						}
					}
					for (const [reason, count] of /** @type {[Reason, number][]} */ (
						Object.entries(skipped)
					)) {
						left[reason] = (left[reason] ?? 0) + count;
					}
					if (below > 0) failed = true;
					totals.failures += below;
					console.log(`${where}: ${results.length} texts, ${below} below AAA.`);
				}
				await context.close();
			}
		}
	} catch (error) {
		failed = true;
		console.error('The contrast check could not run:', error);
	} finally {
		await browser.close();
		await server.close();
	}

	const leftOut = Object.entries(left)
		.map(([reason, count]) => `${count} ${reason}`)
		.join(', ');
	console.log(
		`Checked ${totals.texts} texts in ${totals.runs} runs (${TARGETS.length} pages, ` +
			`${SCHEMES.length} schemes, ${WIDTHS.length} widths), ${totals.pairs.size} distinct colour ` +
			`pairs; ${totals.failures} below AAA. Left out: ${leftOut || 'none'}.`
	);
	if (failed) process.exit(1);
}

if (import.meta.main) await main();
