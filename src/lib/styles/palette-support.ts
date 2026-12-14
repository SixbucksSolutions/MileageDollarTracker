// Shared by the specs that check colours against the palette in global.css (card #112): the WCAG
// contrast formula, the palette of each scheme, and a finder of colour literals. No app code
// imports this module.
import { readFileSync } from 'node:fs';

/** The stylesheet that holds the palette. */
export const GLOBAL_CSS = new URL('./global.css', import.meta.url);

// The WCAG 2.x relative luminance and contrast ratio, written out so that the tests do not depend
// on a library. https://www.w3.org/TR/WCAG22/#dfn-relative-luminance
function channel(value: number): number {
	const c = value / 255;
	return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
	const n = parseInt(hex.slice(1), 16);
	return 0.2126 * channel(n >> 16) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

/** The WCAG 2.x contrast ratio of two six-digit hex colours. */
export function contrast(a: string, b: string): number {
	const [x, y] = [luminance(a), luminance(b)];
	return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** The CSS with its comments taken out. */
export function withoutComments(css: string): string {
	return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

/** The `--mdt-*` declarations of the block of `css` whose selector is exactly `selector`. */
export function variables(css: string, selector: string): Record<string, string> | undefined {
	const escaped = selector.replace(/[[\]().'=-]/g, '\\$&');
	const body = new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(
		withoutComments(css)
	)?.[1];
	if (body === undefined) return undefined;
	return Object.fromEntries(
		[...body.matchAll(/(--mdt-[a-z0-9-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()])
	);
}

/** The palette of each scheme, read from global.css. */
export function readPalette(): { dark: Record<string, string>; light: Record<string, string> } {
	const css = readFileSync(GLOBAL_CSS, 'utf8');
	return {
		dark: variables(css, ':root') ?? {},
		light: variables(css, ":root[data-theme='light']") ?? {}
	};
}

/**
 * A colour named by `var(--mdt-*)` in `value`, read from `palette`, or undefined when the value
 * names no such variable or the palette does not set it.
 */
export function resolve(value: string, palette: Record<string, string>): string | undefined {
	const name = /var\((--mdt-[a-z0-9-]+)\)/.exec(value)?.[1];
	return name === undefined ? undefined : palette[name];
}

// The CSS named colours (CSS Color Module Level 4). `transparent`, `currentColor` and the system
// colours, such as `CanvasText`, are not among them, so they are never reported.
const NAMED_COLOURS = new Set(
	(
		'aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue ' +
		'blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk ' +
		'crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki ' +
		'darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen ' +
		'darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue ' +
		'dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite ' +
		'gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki ' +
		'lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan ' +
		'lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen ' +
		'lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen ' +
		'magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen ' +
		'mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream ' +
		'mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid ' +
		'palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum ' +
		'powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown ' +
		'seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen ' +
		'steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen'
	).split(' ')
);

/**
 * Every colour written as a literal in the declarations of `css`: a hex colour, a colour function
 * (`rgb`, `rgba`, `hsl`, `hsla`, `hwb`, `lab`, `lch`, `oklab`, `oklch`, `color`, `color-mix`) or a
 * named colour. Only declaration values are read, so a selector or a property such as
 * `white-space` is never taken for a colour. `transparent`, `currentColor`, `inherit` and the
 * system colours are not literals of a colour and are not reported.
 */
export function colourLiterals(css: string): string[] {
	const found: string[] = [];
	for (const [, value] of withoutComments(css).matchAll(/[a-z-]+\s*:\s*([^;{}]+)[;}]/gi)) {
		for (const match of value.matchAll(
			/#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix)\(/gi
		)) {
			found.push(match[0]);
		}
		for (const [word] of value.matchAll(/(?<![-\w])[a-z]+(?![-\w(])/gi)) {
			if (NAMED_COLOURS.has(word.toLowerCase())) found.push(word);
		}
	}
	return found;
}
