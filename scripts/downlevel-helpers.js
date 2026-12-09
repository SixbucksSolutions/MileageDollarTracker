// Finds the marks of down-levelled syntax in built JavaScript.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// A build that targets an older ECMAScript than the source uses replaces newer syntax with helper
// functions, such as one for class fields or for object spread. The minifier renames those helpers,
// so a name alone does not find them. This looks for marks that survive minification: the text of
// the helpers' directives and error messages, and the shape of the class-field helper, and also for
// the helpers' own names, which survive when a build is not minified.
//
// Oxc lowers some syntax inline, with no helper function, so the marks cannot see it. For that,
// NATIVE_SYNTAX lists syntax that a build for ES2025 keeps and an older target removes, and the
// scan MUST fail unless the built client contains every one of them. "==null?void 0:" MUST NOT be
// added as a mark, because the clean ES2025 build contains it once.
//
// The list MUST NOT match code that ES2025 output legitimately contains. A mark that does, such as
// a bare "writable:!0" descriptor, which Svelte's own proxy code has, MUST NOT be added.
// scripts/downlevel-helpers.spec.js proves that each mark finds something and that clean code is not flagged.

export const MARKS = [
	{
		name: 'a Babel or Oxc helper directive',
		pattern: /@babel\/(?:helpers|runtime)|@oxc-project\/runtime/
	},
	{ name: 'the toPrimitive helper', pattern: /@@toPrimitive must return a primitive value/ },
	{
		name: 'the class field helper',
		pattern:
			/\{\s*value\s*:\s*\w+\s*,\s*enumerable\s*:\s*(?:!0|true)\s*,\s*configurable\s*:\s*(?:!0|true)\s*,\s*writable\s*:\s*(?:!0|true)\s*\}\s*\)\s*:\s*\w+\s*\[\s*\w+\s*\]\s*=\s*\w+/
	},
	{
		name: 'a named helper',
		pattern:
			/\b(?:__publicField|__privateGet|__privateSet|__privateAdd|__privateMethod|__async|__spreadValues|__spreadProps|__objRest|__generator|_optionalChain\w*|_nullishCoalesce\w*|_classPrivateField\w*|_classPrivateMethod\w*|_defineProperty\w*|_asyncToGenerator\w*|_objectSpread\w*|_toConsumableArray\w*|_slicedToArray\w*|_createClass\w*|_classCallCheck\w*|_inherits\w*|regeneratorRuntime)\b/
	}
];

/**
 * Returns the names of the marks that the text contains, empty for clean code.
 * @param {string} text
 * @returns {string[]}
 */
export function findDownlevelling(text) {
	return MARKS.filter((mark) => mark.pattern.test(text)).map((mark) => mark.name);
}

// Syntax that the built client keeps at ES2025 and loses at an older target: optional chaining is
// gone at es2018, "??=" at es2020 and a private field read at es2021. A "?." followed by a digit is a
// conditional expression, not optional chaining.
export const NATIVE_SYNTAX = [
	{ name: 'optional chaining', pattern: /\?\.[A-Za-z_$([]/ },
	{ name: 'logical nullish assignment', pattern: /\?\?=/ },
	{ name: 'private field access', pattern: /this\.#/ }
];

/**
 * Returns the names of the native syntax that the text lacks, empty when it has all of it.
 * @param {string} text
 * @returns {string[]}
 */
export function findMissingNativeSyntax(text) {
	return NATIVE_SYNTAX.filter((syntax) => !syntax.pattern.test(text)).map((syntax) => syntax.name);
}
