// Tests scripts/recorded-auds.js, which provision.yml uses to read the AUD tags that
// cloudflare.config.ts records without installing packages.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { recordedAuds } from './recorded-auds.js';

const CONFIG = fileURLToPath(new URL('../cloudflare.config.ts', import.meta.url));
const A = 'a'.repeat(64);
const B = 'b'.repeat(64);

describe('recordedAuds', () => {
	it('reads the same AUD tags as the imported configuration', async () => {
		const { default: config } = await import('../cloudflare.config.ts');
		expect(recordedAuds(readFileSync(CONFIG, 'utf8'))).toEqual({
			aud: config.worker.env.ACCESS_AUD.value,
			exportAud: config.worker.env.ACCESS_EXPORT_AUD.value
		});
	});

	it('prints them as JSON when run', () => {
		const run = spawnSync(
			process.execPath,
			[fileURLToPath(new URL('./recorded-auds.js', import.meta.url))],
			{
				encoding: 'utf8'
			}
		);
		expect(run.status).toBe(0);
		/** @type {unknown} */
		const printed = JSON.parse(run.stdout);
		const expected = recordedAuds(readFileSync(CONFIG, 'utf8'));
		expect(printed).toEqual(expected);
		expect(expected.aud).toMatch(/^[0-9a-f]{64}$/);
	});

	it('reads a tag split over lines, and an empty one', () => {
		const source = `ACCESS_AUD: bindings.text(''),\nACCESS_EXPORT_AUD: bindings.text(\n\t'${B}'\n),`;
		expect(recordedAuds(source)).toEqual({ aud: '', exportAud: B });
	});

	it.each([
		['a missing binding', `ACCESS_AUD: bindings.text('${A}'),`],
		[
			'a binding set twice',
			`ACCESS_AUD: bindings.text('${A}'), ACCESS_AUD: bindings.text('${A}'), ACCESS_EXPORT_AUD: bindings.text('${B}')`
		],
		[
			'a malformed tag',
			`ACCESS_AUD: bindings.text('xyz'), ACCESS_EXPORT_AUD: bindings.text('${B}')`
		],
		[
			'a value that is not a literal',
			`ACCESS_AUD: bindings.text(aud), ACCESS_EXPORT_AUD: bindings.text('${B}')`
		]
	])('refuses %s', (_label, source) => {
		expect(() => recordedAuds(source)).toThrow(/cloudflare\.config\.ts/);
	});
});
