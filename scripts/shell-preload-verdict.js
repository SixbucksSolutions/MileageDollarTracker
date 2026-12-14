// Judges each served shell's preload of the root error page's module, for the built shell's
// preload check. scripts/check-built-shell-preload.js uses it; scripts/shell-preload-verdict.spec.js
// tests it (card #120).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - Every page's shell, the unknown route's 404 included, MUST carry exactly one `modulepreload`
//   link that resolves to the error node's module, `expected`, which the check reads from
//   SvelteKit's record of the built error node.
// - A shell MUST NOT carry a `modulepreload` link with an href from the site root that resolves to
//   anything else, because SvelteKit's own links are relative and so such a link is a wrong copy of
//   the build's.
// - Each href the shells preload from the site root MUST answer 200 with a JavaScript type.
// - A reason names the path and what was wrong, and never any other text of the page.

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
	const hrefs = modulepreloadHrefs(html);
	const count = hrefs.filter((href) => new URL(href, page).pathname === expected).length;
	if (count !== 1) {
		reasons.push(`${path} preloads the error node's module ${count} times, not once.`);
	}
	const rootHrefs = hrefs.filter((href) => href.startsWith('/') && !href.startsWith('//'));
	for (const href of rootHrefs) {
		if (new URL(href, page).pathname !== expected) {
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
