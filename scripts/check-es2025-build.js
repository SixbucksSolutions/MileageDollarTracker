// Fails if the built client has down-levelled syntax, which means the build did not target ES2025.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// vite.config.ts sets build.target to es2025. This scans every built client .js file, skipping
// source maps, for the marks in scripts/downlevel-helpers.js. Run it after `npm run build`;
// CI runs it after the build step.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { findDownlevelling } from './downlevel-helpers.js';

const CLIENT_DIRS = ['.svelte-kit/output/client', '.cloudflare/output/v1/workers/default/assets'];

let scanned = 0;
const found = [];
for (const dir of CLIENT_DIRS) {
	if (!existsSync(dir)) {
		console.error(`${dir} does not exist; run npm run build first.`);
		process.exit(1);
	}
	for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
		if (!entry.isFile() || !entry.name.endsWith('.js')) continue;
		const path = join(entry.parentPath, entry.name);
		scanned += 1;
		for (const mark of findDownlevelling(readFileSync(path, 'utf8'))) {
			found.push(`${path}: ${mark}`);
		}
	}
}

if (scanned === 0) {
	console.error('No built client .js files were found; run npm run build first.');
	process.exit(1);
}
if (found.length > 0) {
	console.error('The built client has down-levelled syntax:');
	for (const line of found) console.error(`  ${line}`);
	process.exit(1);
}
console.log(`Checked ${scanned} built client .js files; none has down-levelled syntax.`);
