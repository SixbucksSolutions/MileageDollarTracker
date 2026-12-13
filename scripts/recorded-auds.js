// Prints the two Access AUD tags that cloudflare.config.ts records, as JSON:
// {"aud": "<ACCESS_AUD>", "exportAud": "<ACCESS_EXPORT_AUD>"}, each an empty string when the file
// records none.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// Usage: node scripts/recorded-auds.js
//
// .github/workflows/provision.yml uses it, so that it never creates an Access application whose AUD
// tag the repository already records, and requires each application's AUD tag to be the recorded
// one (card #94). Provision installs no packages, and cloudflare.config.ts imports cf/config, so
// this reads the file as text instead of importing it. scripts/recorded-auds.spec.js requires the
// values it reads to equal what the imported configuration holds. AUD tags are not secrets.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * The value of one text binding in the configuration's source, as a string literal in single
 * quotes, or null when the binding is missing or not written that way.
 *
 * @param {string} source
 * @param {string} name
 * @returns {string | null}
 */
function textBinding(source, name) {
	const pattern = new RegExp(`\\b${name}:\\s*bindings\\.text\\(\\s*'([^'\\\\]*)'\\s*\\)`, 'g');
	const matches = [...source.matchAll(pattern)];
	return matches.length === 1 ? matches[0][1] : null;
}

/**
 * Reads both AUD tags from the configuration's source. Each MUST be a 64-character hex tag or
 * empty, and the binding MUST appear exactly once; otherwise this throws.
 *
 * @param {string} source
 * @returns {{ aud: string, exportAud: string }}
 */
export function recordedAuds(source) {
	/** @param {string} name */
	const read = (name) => {
		const value = textBinding(source, name);
		if (value === null || (value !== '' && !/^[0-9a-f]{64}$/.test(value))) {
			throw new Error(
				`cloudflare.config.ts does not set ${name} once, as bindings.text('<AUD tag>') or bindings.text('').`
			);
		}
		return value;
	};
	return { aud: read('ACCESS_AUD'), exportAud: read('ACCESS_EXPORT_AUD') };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	try {
		const source = readFileSync(new URL('../cloudflare.config.ts', import.meta.url), 'utf8');
		console.log(JSON.stringify(recordedAuds(source)));
	} catch (error) {
		console.error(error instanceof Error ? error.message : 'Could not read cloudflare.config.ts.');
		process.exit(1);
	}
}
