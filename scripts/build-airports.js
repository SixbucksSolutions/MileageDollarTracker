// Rebuilds src/lib/airports-data.ts from OurAirports' airports.csv and scripts/airport-extras.json.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// Usage:
//   node scripts/build-airports.js --download     Downloads airports.csv, then rebuilds
//   node scripts/build-airports.js [airports.csv] Rebuilds from a file already downloaded
//
// The download goes to data/ourairports/airports.csv, which .gitignore excludes, and MUST NOT be
// committed. The build MUST fail on a fault in the input, and the same input MUST give the same
// output byte for byte. Nothing reads the network at run time: only this command does, and only
// with --download.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildAirports, renderModule } from './airports-build.js';

const SOURCE = 'https://davidmegginson.github.io/ourairports-data/airports.csv';
const DOWNLOAD = fileURLToPath(new URL('../data/ourairports/airports.csv', import.meta.url));
const EXTRAS = fileURLToPath(new URL('./airport-extras.json', import.meta.url));
const OUTPUT = fileURLToPath(new URL('../src/lib/airports-data.ts', import.meta.url));

const args = process.argv.slice(2);
const download = args.includes('--download');
const paths = args.filter((arg) => arg !== '--download');
if (paths.length > 1 || paths.some((arg) => arg.startsWith('--')) || (download && paths.length)) {
	console.error('Usage: node scripts/build-airports.js --download | [airports.csv]');
	process.exit(1);
}

try {
	const input = paths[0] ?? DOWNLOAD;
	if (download) {
		const response = await fetch(SOURCE);
		if (!response.ok) throw new Error(`${SOURCE} answered ${response.status}.`);
		await mkdir(dirname(DOWNLOAD), { recursive: true });
		await writeFile(DOWNLOAD, Buffer.from(await response.arrayBuffer()));
		console.log(`Downloaded ${SOURCE} to ${DOWNLOAD}.`);
	}
	const csv = await readFile(input, 'utf8');
	const extras = /** @type {unknown} */ (JSON.parse(await readFile(EXTRAS, 'utf8')));
	const airports = buildAirports(csv, extras);
	await writeFile(OUTPUT, renderModule(airports));
	console.log(`Wrote ${airports.length} airports to ${OUTPUT}.`);
} catch (error) {
	console.error(
		`The airport table was not rebuilt: ${error instanceof Error ? error.message : String(error)}`
	);
	process.exit(1);
}
