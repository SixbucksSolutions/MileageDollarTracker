import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

// The file is fictional: carrier ZZ, flight 9999, airports AAA and BBB, dates in 2099.

const SCRIPT = fileURLToPath(new URL('./activity-counts.js', import.meta.url));
const HEADER = 'Transaction Date,Activity Type,Description,PQF,PQP,PQM,PQS,PQD,Miles';
const FILE = [
	HEADER,
	'2099-01-01,Fictional Flight Type,ZZ 9999 AAA - BBB,1,500,,,,',
	'2099-01-02,Fictional Flight Type,ZZ 9998 BBB - AAA,1,400,,,,',
	'2099-01-03,Fictional Purchase Type,A fictional upgrade,0,120,,,,',
	'2099-01-04,Fictional Bonus Type,A fictional bonus,0,0,,,,',
	'not a date,Fictional Flight Type,ZZ 9997 AAA - BBB,1,5,,,,',
	'also not a date,Fictional Flight Type,ZZ 9996 AAA - BBB,1,5,,,,',
	''
].join('\n');

const dir = mkdtempSync(join(tmpdir(), 'activity-counts-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/**
 * @param {string} name
 * @param {string} text
 */
function write(name, text) {
	const path = join(dir, name);
	writeFileSync(path, text);
	return path;
}

describe('activity-counts', () => {
	it('prints only counts by default, with the line numbers of bad rows', () => {
		const output = execFileSync('node', [SCRIPT, write('a.csv', FILE)], { encoding: 'utf8' });
		expect(output).toContain('Total rows: 6\n');
		expect(output).toContain('Flights: 2\n');
		expect(output).toContain('Non-flight activity that earns PQP: 1\n');
		expect(output).toContain('Other activity: 1\n');
		expect(output).toContain('Bad rows: 2\n');
		expect(output).toContain(
			'2 x The Transaction Date is not a date in a known format. Lines: 6, 7'
		);
		for (const value of ['Fictional', 'ZZ', '9999', 'AAA', 'BBB', '2099', 'upgrade', 'bonus']) {
			expect(output, value).not.toContain(value);
		}
	});

	it('prints the Activity Type values only behind --types', () => {
		const output = execFileSync('node', [SCRIPT, write('b.csv', FILE), '--types'], {
			encoding: 'utf8'
		});
		expect(output).toContain('4 x "Fictional Flight Type"');
		expect(output).toContain('1 x "Fictional Purchase Type"');
		expect(output).toContain('1 x "Fictional Bonus Type"');
		expect(output).not.toContain('9999');
	});

	it('prints a refusal without any value from the file', () => {
		const result = spawnSync('node', [SCRIPT, write('c.csv', 'Secret One,Description\nx,y\n')], {
			encoding: 'utf8'
		});
		expect(result.status).toBe(2);
		expect(result.stdout).toContain('The file is refused: The header is missing the columns');
		expect(result.stdout).not.toContain('Secret');
	});

	it('explains its usage, and a file it cannot read', () => {
		const usage = spawnSync('node', [SCRIPT], { encoding: 'utf8' });
		expect(usage.status).toBe(1);
		expect(usage.stderr).toContain('Usage: node scripts/activity-counts.js');
		const missing = spawnSync('node', [SCRIPT, join(dir, 'nope.csv')], { encoding: 'utf8' });
		expect(missing.status).toBe(1);
		expect(missing.stderr).toContain('Cannot read the file: ENOENT.');
	});
});
