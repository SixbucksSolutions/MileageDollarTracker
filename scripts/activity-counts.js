// Runs the activity CSV parser over a file and prints counts, never a value from the file.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// Usage:
//   node scripts/activity-counts.js <file.csv>           Counts of each kind of row
//   node scripts/activity-counts.js <file.csv> --types   Also the distinct Activity Type values
//
// - The default output MUST NOT print any value from the file: only counts, line numbers and the
//   parser's reasons, which hold no value from the file.
// - The exit code is 0 when the file was parsed, bad rows included, 1 for a usage or read error and
//   2 when the file is refused.
// - `--types` prints the Activity Type values with their counts. They are the file's content, so the
//   output of that flag MUST NOT be pasted into a card, a commit, a PR or a message.
import { readFile } from 'node:fs/promises';
import { parseActivityCsv } from '../src/lib/activity-csv.ts';

const args = process.argv.slice(2);
const types = args.includes('--types');
const paths = args.filter((arg) => arg !== '--types');
if (paths.length !== 1 || paths[0].startsWith('--')) {
	console.error('Usage: node scripts/activity-counts.js <file.csv> [--types]');
	process.exit(1);
}

/** @type {string} */
let text;
try {
	text = await readFile(paths[0], 'utf8');
} catch (error) {
	const code = /** @type {NodeJS.ErrnoException} */ (error).code ?? 'unknown';
	console.error(`Cannot read the file: ${code}.`);
	process.exit(1);
}

const result = parseActivityCsv(text);
if (!result.ok) {
	console.log(`The file is refused: ${result.message}`);
	process.exit(2);
}

const rows = result.rows;
/** @param {string} kind */
const count = (kind) => rows.filter((row) => row.kind === kind).length;
console.log(`Total rows: ${rows.length}`);
console.log(`Flights: ${count('flight')}`);
console.log(`Non-flight activity that earns PQP: ${count('pqp-activity')}`);
console.log(`Other activity: ${count('other')}`);
console.log(`Bad rows: ${count('bad')}`);

/** @type {Map<string, number[]>} */
const reasons = new Map();
for (const row of rows) {
	if (row.kind !== 'bad') continue;
	reasons.set(row.reason, [...(reasons.get(row.reason) ?? []), row.line]);
}
for (const [reason, lines] of reasons) {
	console.log(`  ${lines.length} x ${reason} Lines: ${lines.join(', ')}`);
}

if (types) {
	/** @type {Map<string, number>} */
	const seen = new Map();
	for (const row of rows) {
		if (row.activityType === null) continue;
		seen.set(row.activityType, (seen.get(row.activityType) ?? 0) + 1);
	}
	console.log('Activity Type values, which are file content and MUST NOT be pasted anywhere:');
	for (const [type, n] of [...seen].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))) {
		console.log(`  ${n} x ${JSON.stringify(type)}`);
	}
}
