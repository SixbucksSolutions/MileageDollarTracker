import { isHttpError } from '@sveltejs/kit';
import { describe, expect, it } from 'vitest';
import { parseFlightId } from './flight-id.ts';

// Every value is fictional.
const valid = '3f2b8c1e-9d4a-4e7b-8a6c-0b1d2e3f4a5b';

function status(raw: string | undefined): number | 'accepted' {
	try {
		parseFlightId(raw);
		return 'accepted';
	} catch (e) {
		if (isHttpError(e)) return e.status;
		throw e;
	}
}

describe('parseFlightId', () => {
	it('accepts a lower-case canonical UUIDv4 and returns it unchanged', () => {
		expect(parseFlightId(valid)).toBe(valid);
	});

	it.each(['8', '9', 'a', 'b'])('accepts the variant nibble %s', (variant) => {
		const id = `3f2b8c1e-9d4a-4e7b-${variant}a6c-0b1d2e3f4a5b`;
		expect(parseFlightId(id)).toBe(id);
	});

	it('accepts the lowest and the highest v4', () => {
		for (const id of [
			'00000000-0000-4000-8000-000000000000',
			'ffffffff-ffff-4fff-bfff-ffffffffffff'
		]) {
			expect(parseFlightId(id)).toBe(id);
		}
	});

	const refused: [string, string | undefined][] = [
		['the integer 5', '5'],
		['the integer 1', '1'],
		['zero', '0'],
		['a negative integer', '-1'],
		['a decimal', '1.5'],
		['an empty string', ''],
		['undefined', undefined],
		['an upper-case UUID', valid.toUpperCase()],
		['a mixed-case UUID', valid.replace('3f2b', '3F2b')],
		['a v1 UUID', '3f2b8c1e-9d4a-1e7b-8a6c-0b1d2e3f4a5b'],
		['a v3 UUID', '3f2b8c1e-9d4a-3e7b-8a6c-0b1d2e3f4a5b'],
		['a v5 UUID', '3f2b8c1e-9d4a-5e7b-8a6c-0b1d2e3f4a5b'],
		['a v7 UUID', '3f2b8c1e-9d4a-7e7b-8a6c-0b1d2e3f4a5b'],
		['a variant nibble of 0', '3f2b8c1e-9d4a-4e7b-0a6c-0b1d2e3f4a5b'],
		['a variant nibble of 7', '3f2b8c1e-9d4a-4e7b-7a6c-0b1d2e3f4a5b'],
		['a variant nibble of c', '3f2b8c1e-9d4a-4e7b-ca6c-0b1d2e3f4a5b'],
		['a UUID with no hyphens', valid.replaceAll('-', '')],
		['a UUID in braces', `{${valid}}`],
		['a UUID with a trailing newline', `${valid}\n`],
		['a UUID with a leading space', ` ${valid}`],
		['a UUID with a trailing space', `${valid} `],
		['a UUID that is one digit short', valid.slice(0, -1)],
		['a UUID that is one digit long', `${valid}0`],
		['a UUID with a non-hex digit', valid.replace('3f2b', '3g2b')],
		['a UUID with a urn prefix', `urn:uuid:${valid}`]
	];

	it.each(refused)('answers 404 to %s', (_name, raw) => {
		expect(status(raw)).toBe(404);
	});

	it('answers with the message Flight not found.', () => {
		try {
			parseFlightId('5');
		} catch (e) {
			expect(isHttpError(e) && e.body.message).toBe('Flight not found.');
			return;
		}
		throw new Error('parseFlightId did not throw.');
	});
});
