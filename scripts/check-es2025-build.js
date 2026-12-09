// Fails if the built client has down-levelled syntax, which means the build did not target ES2025.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// vite.config.ts sets build.target to es2025. This scans every built client .js file, skipping
// source maps, for the marks in scripts/downlevel-helpers.js, which find lowered syntax that
// leaves a helper function. Oxc lowers optional chaining, "??=" and private fields inline, so the
// scan also MUST fail unless the whole built client contains each of them natively. Run it after
// `npm run build`; CI runs it after the build step.
//
// It scans only the client output. The copy of it under .cloudflare/output is the same files, so
// scanning both would count each one twice.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { findDownlevelling, findMissingNativeSyntax } from './downlevel-helpers.js';

const CLIENT_DIR = '.svelte-kit/output/client';

if (!existsSync(CLIENT_DIR)) {
	console.error(`${CLIENT_DIR} does not exist; run npm run build first.`);
	process.exit(1);
}

let scanned = 0;
let all = '';
const found = [];
for (const entry of readdirSync(CLIENT_DIR, { recursive: true, withFileTypes: true })) {
	if (!entry.isFile() || !entry.name.endsWith('.js')) continue;
	const path = join(entry.parentPath, entry.name);
	const text = readFileSync(path, 'utf8');
	scanned += 1;
	all += `${text}\n`;
	for (const mark of findDownlevelling(text)) found.push(`${path}: ${mark}`);
}

if (scanned === 0) {
	console.error('No built client .js files were found; run npm run build first.');
	process.exit(1);
}
const missing = findMissingNativeSyntax(all);
if (found.length > 0 || missing.length > 0) {
	if (found.length > 0) {
		console.error('The built client has down-levelled syntax:');
		for (const line of found) console.error(`  ${line}`);
	}
	if (missing.length > 0) {
		console.error('The built client lacks native syntax that ES2025 keeps, so it was lowered:');
		for (const name of missing) console.error(`  ${name}`);
	}
	process.exit(1);
}
console.log(
	`Checked ${scanned} built client .js files; none has down-levelled syntax, and together they keep native optional chaining, "??=" and private fields.`
);
