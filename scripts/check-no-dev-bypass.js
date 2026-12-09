// Fails if the dev bypass of the Access token check is in the built Worker.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// The bypass in src/lib/server/dev-access.ts MUST NOT reach a build. This looks for its marks in
// every built .js file, skipping source maps, which embed the hook's source text. Run it after
// `npm run build`; CI runs it on a normal build and on one made with NODE_ENV=development.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const OUTPUT_DIRS = ['.cloudflare/output', '.svelte-kit/output/server'];
const MARKS = ['example.invalid', 'createDevAccessHandle'];

let scanned = 0;
const found = [];
for (const dir of OUTPUT_DIRS) {
	if (!existsSync(dir)) {
		console.error(`${dir} does not exist; run npm run build first.`);
		process.exit(1);
	}
	for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
		if (!entry.isFile() || !entry.name.endsWith('.js')) continue;
		const path = join(entry.parentPath, entry.name);
		const text = readFileSync(path, 'utf8');
		scanned += 1;
		for (const mark of MARKS) {
			if (text.includes(mark)) found.push(`${path}: ${mark}`);
		}
	}
}

if (scanned === 0) {
	console.error('No built .js files were found; run npm run build first.');
	process.exit(1);
}
if (found.length > 0) {
	console.error('The dev bypass is in the built Worker:');
	for (const line of found) console.error(`  ${line}`);
	process.exit(1);
}
console.log(`Checked ${scanned} built .js files; the dev bypass is not in any of them.`);
