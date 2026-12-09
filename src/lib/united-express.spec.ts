import { describe, expect, it } from 'vitest';
import { AIRLINE } from './deployment.ts';
import { EXPRESS_AIRLINE, readCarrier, UNITED_EXPRESS_CARRIERS } from './united-express.ts';

// Carriers named here are real operating carriers or clearly fake codes; no flight appears.

describe('the United Express list', () => {
	it('holds the six carriers Terry decided on, each once', () => {
		const codes = UNITED_EXPRESS_CARRIERS.map((carrier) => carrier.code);
		expect(codes).toEqual(['OO', 'YV', 'YX', 'C5', 'G7', 'ZW']);
		expect(new Set(codes).size).toBe(codes.length);
	});

	it('writes every code as two capitals or digits, as the parser returns a carrier', () => {
		for (const { code, name } of UNITED_EXPRESS_CARRIERS) {
			expect(code).toMatch(/^[A-Z0-9]{2}$/);
			expect(name).not.toBe('');
		}
	});

	it('belongs to the deployment’s airline', () => {
		expect(EXPRESS_AIRLINE).toBe('UA');
		expect(AIRLINE).toBe(EXPRESS_AIRLINE);
	});
});

describe('readCarrier', () => {
	it('reads the airline itself as the airline, with no Express carrier', () => {
		expect(readCarrier(AIRLINE)).toEqual({ ok: true, express: null });
	});

	it.each(UNITED_EXPRESS_CARRIERS.map((carrier) => [carrier.code, carrier] as const))(
		'reads %s as a United Express carrier',
		(code, carrier) => {
			expect(readCarrier(code)).toEqual({ ok: true, express: carrier });
		}
	);

	it.each(['ZZ', 'Q9', 'AA', 'oo', 'O O', ''])('refuses %j', (code) => {
		expect(readCarrier(code)).toEqual({ ok: false });
	});

	it('applies the list only to UA, so another deployment refuses an Express carrier', () => {
		expect(readCarrier('OO', 'ZQ')).toEqual({ ok: false });
		expect(readCarrier('ZQ', 'ZQ')).toEqual({ ok: true, express: null });
		expect(readCarrier('UA', 'ZQ')).toEqual({ ok: false });
	});
});
