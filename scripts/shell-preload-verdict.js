// Judges each served shell's preload of the root error page's module, for the built shell's
// preload check. scripts/check-built-shell-preload.js uses it; scripts/shell-preload-verdict.spec.js
// tests it (card #120).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - Every page's shell, the unknown route's 404 included, MUST carry exactly one `modulepreload`
//   link that resolves to the error node's module, `expected`, which the check reads from
//   SvelteKit's record of the built error node.
// - A link inside an HTML comment, or in the text of a `<script>` or `<style>` element, MUST count
//   as absent, because the browser does not load it. A comment or element left open runs to the
//   end of the page, as it does in the browser.
// - A shell MUST NOT carry a `modulepreload` link with an href from the site root that resolves to
//   anything else, because SvelteKit's own links are relative and so such a link is a wrong copy of
//   the build's.
// - Each href the shells preload from the site root MUST answer 200 with a JavaScript type.
// - A reason names the path and what was wrong, and never any other text of the page.

/**
 * Splits `html` into what the browser reads as markup and what it does not: HTML comments and the
 * text of `<script>` and `<style>` elements. `visible` is the markup alone, and `open` names the
 * comment or element still open at the end of `html`, or is `null`.
 *
 * @param {string} html
 * @returns {{ visible: string, open: 'comment' | 'script' | 'style' | null }}
 */
export function scanHidden(html) {
	let visible = '';
	let at = 0;
	for (;;) {
		const rest = html.slice(at);
		const opener = /<!--|<(script|style)\b[^>]*>/i.exec(rest);
		if (opener === null) return { visible: visible + rest, open: null };
		visible += rest.slice(0, opener.index);
		const element = opener[1]?.toLowerCase();
		const start = at + opener.index + opener[0].length;
		const closer = element === undefined ? /-->/ : new RegExp(`</${element}\\s*>`, 'i');
		const close = closer.exec(html.slice(start));
		if (close === null) {
			return { visible, open: element === 'script' || element === 'style' ? element : 'comment' };
		}
		at = start + close.index + close[0].length;
	}
}

/** The `href` of every `<link>` in `html` whose `rel` is `modulepreload`. */
function modulepreloadHrefs(/** @type {string} */ html) {
	/** @type {string[]} */
	const hrefs = [];
	for (const [tag] of html.matchAll(/<link\b[^>]*>/gi)) {
		const rel = /\brel\s*=\s*["']?([^"'\s>]+)/i.exec(tag)?.[1];
		const href = /\bhref\s*=\s*["']?([^"'\s>]+)/i.exec(tag)?.[1];
		if (rel?.toLowerCase() === 'modulepreload' && href !== undefined) hrefs.push(href);
	}
	return hrefs;
}

/** `once`, or the number of times. */
export function times(/** @type {number} */ count) {
	return count === 1 ? 'once' : `${count} times`;
}

/**
 * Judges one served shell, and returns its reasons for failing and the hrefs from the site root it
 * preloads, which the caller fetches.
 *
 * @param {{ path: string, status: number, expectedStatus: number, html: string, expected: string }} shell
 *   `expected` is the error node's module as a path from the site root, such as
 *   `/_app/immutable/nodes/1.AbCd1234.js`.
 * @returns {{ reasons: string[], count: number, rootHrefs: string[] }}
 */
export function judgeShell({ path, status, expectedStatus, html, expected }) {
	/** @type {string[]} */
	const reasons = [];
	if (status !== expectedStatus) {
		reasons.push(`${path} answered ${status}, not ${expectedStatus}.`);
	}
	const page = new URL(path, 'https://app.example.test');
	const isExpected = (/** @type {string} */ href) => new URL(href, page).pathname === expected;
	const hrefs = modulepreloadHrefs(scanHidden(html).visible);
	const count = hrefs.filter(isExpected).length;
	if (count !== 1) {
		const hidden = modulepreloadHrefs(html).filter(isExpected).length - count;
		const where = hidden > 0 ? `, and ${times(hidden)} where the browser does not load it` : '';
		reasons.push(`${path} preloads the error node's module ${times(count)}${where}, not once.`);
	}
	const rootHrefs = hrefs.filter((href) => href.startsWith('/') && !href.startsWith('//'));
	for (const href of rootHrefs) {
		if (!isExpected(href)) {
			reasons.push(`${path} preloads ${href}, which is not the error node's module.`);
		}
	}
	return { reasons, count, rootHrefs };
}

/**
 * Judges the answer to a preloaded href, and returns the reason it fails, or `null`.
 *
 * @param {{ href: string, status: number, type: string | null }} answer
 */
export function judgeModule({ href, status, type }) {
	if (status !== 200) return `${href} answered ${status}, not 200.`;
	if (type === null || !/^(text|application)\/javascript\b/i.test(type)) {
		return `${href} answered with type ${type ?? 'none'}, not JavaScript.`;
	}
	return null;
}
