// Judges each served shell's preloads of the root error page's files, for the built shell's preload
// check. scripts/check-built-shell-preload.js uses it; scripts/shell-preload-verdict.spec.js tests
// it (card #120).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - Every page's shell, the unknown route's 404 included, MUST carry exactly one link for each file
//   the build preloads (`expected`, from scripts/shell-preloads.ts and SvelteKit's record of the
//   built error node): a `modulepreload` for a module, and a `preload` as a style for a stylesheet.
// - A link inside an HTML comment, or in the text of a `<script>`, `<style>`, `<template>`,
//   `<noscript>`, `<title>` or `<textarea>` element, MUST count as absent, because the browser does
//   not load it. A comment or element left open runs to the end of the page, as it does in the
//   browser.
// - A shell MUST NOT carry such a link with an href from the site root that resolves to anything
//   else, because SvelteKit's own links are relative, and so such a link is a wrong copy of the
//   build's.
// - Each href the shells preload from the site root MUST answer 200 with the type of what it
//   preloads: JavaScript for a module, and `text/css` for a stylesheet.
// - The stylesheets the shell preloads MUST be exactly the ones the client loads with the error
//   node's module, which it loads before it shows any page: the stylesheets among that module's
//   dependencies in the client entry that every shell loads. A preloaded stylesheet the client
//   does not load would be unused on every visit, and a stylesheet the client loads but the shell
//   does not preload would lose the saving, so either MUST fail. A module with no stylesheet, and
//   no preload of one, passes.
// - A reason names the path and what was wrong, and never any other text of the page.

/** The elements whose content the browser does not read as markup that loads a link. */
const HIDING_ELEMENTS = ['script', 'style', 'template', 'noscript', 'title', 'textarea'];

/**
 * Splits `html` into what the browser reads as markup that loads a link, and what it does not:
 * HTML comments and the content of `HIDING_ELEMENTS`. `visible` is the markup alone, and `open`
 * names the comment or element still open at the end of `html`, or is `null`.
 *
 * @param {string} html
 * @returns {{ visible: string, open: string | null }}
 */
export function scanHidden(html) {
	const openers = new RegExp(`<!--|<(${HIDING_ELEMENTS.join('|')})\\b[^>]*>`, 'i');
	let visible = '';
	let at = 0;
	for (;;) {
		const rest = html.slice(at);
		const opener = openers.exec(rest);
		if (opener === null) return { visible: visible + rest, open: null };
		visible += rest.slice(0, opener.index);
		const element = opener[1]?.toLowerCase();
		const start = at + opener.index + opener[0].length;
		const closer = element === undefined ? /-->/ : new RegExp(`</${element}\\s*>`, 'i');
		const close = closer.exec(html.slice(start));
		if (close === null) return { visible, open: element ?? 'comment' };
		at = start + close.index + close[0].length;
	}
}

/**
 * @typedef {{ href: string, as: 'script' | 'style' }} Preload
 *   A preload link's href, as written, and what it preloads.
 */

/**
 * Every `modulepreload` link in `html`, and every `preload` link as a style.
 *
 * @param {string} html
 * @returns {Preload[]}
 */
function preloadLinks(html) {
	/** @type {Preload[]} */
	const links = [];
	for (const [tag] of html.matchAll(/<link\b[^>]*>/gi)) {
		const attribute = (/** @type {string} */ name) =>
			new RegExp(`\\b${name}\\s*=\\s*["']?([^"'\\s>]+)`, 'i').exec(tag)?.[1];
		const rel = attribute('rel')?.toLowerCase();
		const href = attribute('href');
		if (href === undefined) continue;
		if (rel === 'modulepreload') links.push({ href, as: 'script' });
		if (rel === 'preload' && attribute('as')?.toLowerCase() === 'style') {
			links.push({ href, as: 'style' });
		}
	}
	return links;
}

/** `once`, or the number of times. */
export function times(/** @type {number} */ count) {
	return count === 1 ? 'once' : `${count} times`;
}

/**
 * Judges one served shell, and returns its reasons for failing, how many times it preloads each
 * expected file, and the links from the site root it preloads, which the caller fetches.
 *
 * @param {{ path: string, status: number, expectedStatus: number, html: string, expected: Preload[] }} shell
 *   Each of `expected` is a file the build preloads, as a path from the site root, such as
 *   `{ href: '/_app/immutable/nodes/1.AbCd1234.js', as: 'script' }`.
 * @returns {{ reasons: string[], counts: number[], rootLinks: Preload[] }}
 */
export function judgeShell({ path, status, expectedStatus, html, expected }) {
	/** @type {string[]} */
	const reasons = [];
	if (status !== expectedStatus) {
		reasons.push(`${path} answered ${status}, not ${expectedStatus}.`);
	}
	const page = new URL(path, 'https://app.example.test');
	/** Whether `link` preloads `file`. */
	const preloads = (/** @type {Preload} */ link, /** @type {Preload} */ file) =>
		link.as === file.as && new URL(link.href, page).pathname === file.href;
	const links = preloadLinks(scanHidden(html).visible);
	const everyLink = preloadLinks(html);
	const counts = expected.map((file) => {
		const count = links.filter((link) => preloads(link, file)).length;
		if (count !== 1) {
			const hidden = everyLink.filter((link) => preloads(link, file)).length - count;
			const where = hidden > 0 ? `, and ${times(hidden)} where the browser does not load it` : '';
			reasons.push(`${path} preloads ${file.href} ${times(count)}${where}, not once.`);
		}
		return count;
	});
	const rootLinks = links.filter(({ href }) => href.startsWith('/') && !href.startsWith('//'));
	for (const link of rootLinks) {
		if (!expected.some((file) => preloads(link, file))) {
			reasons.push(`${path} preloads ${link.href}, which is not one the build chose.`);
		}
	}
	return { reasons, counts, rootLinks };
}

/**
 * Judges the answer to a preloaded href, and returns the reason it fails, or `null`.
 *
 * @param {{ href: string, as: 'script' | 'style', status: number, type: string | null }} answer
 */
export function judgeAsset({ href, as, status, type }) {
	if (status !== 200) return `${href} answered ${status}, not 200.`;
	const [pattern, name] =
		as === 'script'
			? [/^(text|application)\/javascript\b/i, 'JavaScript']
			: [/^text\/css\b/i, 'text/css'];
	if (type === null || !pattern.test(type)) {
		return `${href} answered with type ${type ?? 'none'}, not ${name}.`;
	}
	return null;
}

/**
 * The hrefs of the client entry, `<appDir>/immutable/entry/app.<hash>.js`, that a shell
 * modulepreloads, outside the regions the browser does not read, as paths from the site root.
 *
 * @param {string} path The page's path.
 * @param {string} html
 */
export function clientEntries(path, html) {
	const page = new URL(path, 'https://app.example.test');
	return preloadLinks(scanHidden(html).visible)
		.filter((link) => link.as === 'script')
		.map((link) => new URL(link.href, page).pathname)
		.filter((href) => /\/immutable\/entry\/app\.[A-Za-z0-9_-]+\.js$/.test(href));
}

/**
 * The stylesheets that the client entry at `entry` loads with the error node's `module`, read from
 * Vite's list of dependencies in its code (`__vite__mapDeps`), or the reason they cannot be read.
 * Each path is from the site root.
 *
 * @param {{ entry: string, code: string, module: string }} entry
 * @returns {{ stylesheets: string[] } | { reason: string }}
 */
export function entryStylesheets({ entry, code, module }) {
	const base = new URL(entry, 'https://app.example.test');
	const resolve = (/** @type {string} */ file) => new URL(file, base).pathname;
	const list = /\bm\.f\s*=\s*\[([^\]]*)\]/.exec(code);
	const deps =
		list === null ? [] : [...list[1].matchAll(/["'`]([^"'`]+)["'`]/g)].map(([, f]) => resolve(f));
	const imports = [
		...code.matchAll(
			/\bimport\(\s*["'`]([^"'`]+)["'`]\s*\)\s*\)?\s*(?:,\s*__vite__mapDeps\(\s*\[([^\]]*)\]\s*\))?/g
		)
	].filter(([, file]) => resolve(file) === module);
	if (imports.length !== 1) {
		return {
			reason: `${entry} imports the error node's module ${times(imports.length)}, not once.`
		};
	}
	const indices = (imports[0][2] ?? '').split(',').filter((n) => n.trim() !== '');
	const files = indices.map((n) => deps[Number(n)]);
	if (files.some((file) => file === undefined)) {
		return {
			reason: `${entry} lists a dependency of the error node's module that it does not hold.`
		};
	}
	return { stylesheets: files.filter((file) => file.endsWith('.css')) };
}

/**
 * Judges whether the stylesheets the shell preloads, `preloaded`, are exactly the ones the client
 * entry at `entry` loads with the error node's `module`, and returns the reason they are not, or
 * `null`. Each path is from the site root.
 *
 * @param {{ entry: string, code: string, module: string, preloaded: string[] }} entry
 */
export function judgeEntryStylesheets({ entry, code, module, preloaded }) {
	const found = entryStylesheets({ entry, code, module });
	if ('reason' in found) return found.reason;
	const missing = found.stylesheets.filter((file) => !preloaded.includes(file));
	if (missing.length > 0) {
		return `${entry} loads ${missing.join(' and ')} with the error node's module, and the shell does not preload it.`;
	}
	const unused = preloaded.filter((file) => !found.stylesheets.includes(file));
	if (unused.length > 0) {
		return `${entry} does not load ${unused.join(' and ')} with the error node's module, so no page would use its preload.`;
	}
	return null;
}
