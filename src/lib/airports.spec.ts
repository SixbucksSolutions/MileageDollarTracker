import { describe, expect, it } from 'vitest';
import {
	AIRPORTS,
	DEFAULT_SEARCH_LIMIT,
	airportByCode,
	isKnownAirport,
	searchAirports
} from './airports.ts';
import { AIRPORT_ROWS } from './airports-data.ts';
import extraFile from '../../scripts/airport-extras.json';

const extraCodes: string[] = extraFile;

describe('the committed airport table', () => {
	it('has no duplicate code', () => {
		const codes = AIRPORT_ROWS.map((row) => row[0]);
		expect(new Set(codes).size).toBe(codes.length);
	});

	it('has only codes of three capital letters', () => {
		for (const [code] of AIRPORT_ROWS) expect(code).toMatch(/^[A-Z]{3}$/);
	});

	it('is sorted by code', () => {
		const codes = AIRPORT_ROWS.map((row) => row[0]);
		expect(codes).toEqual([...codes].sort());
	});

	it('gives every airport a name, a country of two capital letters and a place on the earth', () => {
		for (const [code, name, , country, latitude, longitude] of AIRPORT_ROWS) {
			expect(name, code).not.toBe('');
			expect(country, code).toMatch(/^[A-Z]{2}$/);
			expect(Math.abs(latitude), code).toBeLessThanOrEqual(90);
			expect(Math.abs(longitude), code).toBeLessThanOrEqual(180);
		}
	});

	it('holds every code in the extras file', () => {
		expect(Array.isArray(extraCodes)).toBe(true);
		for (const code of extraCodes) expect(isKnownAirport(code), code).toBe(true);
	});

	it('holds the airports a flight is most likely to use', () => {
		for (const code of [
			'LAX',
			'JFK',
			'ORD',
			'SFO',
			'DEN',
			'IAD',
			'SJU',
			'GUM',
			'NRT',
			'CDG',
			'SYD',
			'GRU',
			'JNB'
		]) {
			expect(isKnownAirport(code), code).toBe(true);
		}
	});
});

describe('the table worldwide', () => {
	it('holds airports in countries outside the US', () => {
		expect(airportByCode('NRT')?.country).toBe('JP');
		expect(airportByCode('CDG')?.country).toBe('FR');
		expect(airportByCode('SYD')?.country).toBe('AU');
		expect(airportByCode('GRU')?.country).toBe('BR');
		expect(airportByCode('JNB')?.country).toBe('ZA');
	});

	it('is far bigger than the US list was', () => {
		expect(AIRPORTS.length).toBeGreaterThan(3000);
	});
});

describe('isKnownAirport', () => {
	it('says yes to a code in the table and no to one that is not', () => {
		expect(isKnownAirport('LAX')).toBe(true);
		expect(isKnownAirport('ZZZ')).toBe(false);
	});

	it('matches the code exactly, so lower case is not known', () => {
		expect(isKnownAirport('lax')).toBe(false);
		expect(isKnownAirport(' LAX')).toBe(false);
		expect(isKnownAirport('LAXX')).toBe(false);
		expect(isKnownAirport('')).toBe(false);
	});

	it('says no to anything that is not a string', () => {
		expect(isKnownAirport(undefined)).toBe(false);
		expect(isKnownAirport(null)).toBe(false);
		expect(isKnownAirport(123)).toBe(false);
		expect(isKnownAirport(['LAX'])).toBe(false);
	});

	it('says no to a name that is on every object', () => {
		expect(isKnownAirport('constructor')).toBe(false);
		expect(isKnownAirport('__proto__')).toBe(false);
	});
});

describe('the table in memory', () => {
	it('is frozen, with every airport in it', () => {
		expect(Object.isFrozen(AIRPORTS)).toBe(true);
		expect(AIRPORTS.every((a) => Object.isFrozen(a))).toBe(true);
	});

	it('hands out the frozen airports, so a caller cannot change the table', () => {
		const lax = airportByCode('LAX');
		expect(lax && Object.isFrozen(lax)).toBe(true);
		expect(Object.isFrozen(searchAirports('lax')[0])).toBe(true);
		expect(() => {
			(lax as { name: string }).name = 'Changed';
		}).toThrow(TypeError);
		expect(airportByCode('LAX')?.name).toBe('Los Angeles International Airport');
	});
});

describe('airportByCode', () => {
	it('returns the airport with its details', () => {
		expect(airportByCode('LAX')).toMatchObject({
			code: 'LAX',
			name: 'Los Angeles International Airport',
			municipality: 'Los Angeles',
			country: 'US'
		});
		const lax = airportByCode('LAX');
		expect(lax?.latitude).toBeCloseTo(33.94, 1);
		expect(lax?.longitude).toBeCloseTo(-118.41, 1);
	});

	it('returns an airport in a US territory with its own country', () => {
		expect(airportByCode('GUM')?.country).toBe('GU');
	});

	it('returns undefined for an unknown code, a lower-case one and a non-string', () => {
		expect(airportByCode('ZZZ')).toBeUndefined();
		expect(airportByCode('lax')).toBeUndefined();
		expect(airportByCode(7)).toBeUndefined();
	});
});

/** Which group of searchAirports' ranking an airport falls in for a query, worked out on its own. */
function group(code: string, query: string): number | null {
	const airport = airportByCode(code);
	if (!airport) throw new Error(`${code} is not in the table.`);
	const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
	const q = query.toLowerCase();
	if (airport.code.toLowerCase().startsWith(q)) return 0;
	const startsWord = (text: string) => new RegExp(`(^|[^\\p{L}\\p{N}])${q}`, 'u').test(fold(text));
	if (startsWord(airport.municipality)) return 1;
	if (startsWord(airport.name)) return 2;
	return null;
}

describe('searchAirports', () => {
	it('puts an exact code first', () => {
		expect(searchAirports('lax')[0].code).toBe('LAX');
		expect(searchAirports('ORD')[0].code).toBe('ORD');
	});

	it('ranks code-prefix matches, then city-word matches, then name-word matches', () => {
		const results = searchAirports('la', AIRPORTS.length);
		const groups = results.map((a) => group(a.code, 'la'));
		expect(groups).not.toContain(null);
		expect(groups).toEqual([...groups].sort());
		// All three groups are present for this query, so the ordering is really tested.
		expect(new Set(groups)).toEqual(new Set([0, 1, 2]));
	});

	it('keeps the municipality and name groups in order of size, large airports first, then in code order', () => {
		const size = new Map(AIRPORT_ROWS.map((row) => [row[0], row[6]]));
		const results = searchAirports('la', AIRPORTS.length);
		for (const g of [1, 2]) {
			const codes = results.filter((a) => group(a.code, 'la') === g).map((a) => a.code);
			const expected = [...codes].sort(
				(x, y) => (size.get(x) ?? 0) - (size.get(y) ?? 0) || (x < y ? -1 : 1)
			);
			expect(codes, `group ${g}`).toEqual(expected);
		}
	});

	it('keeps the code group in order of size, then municipality initials, then code', () => {
		const size = new Map(AIRPORT_ROWS.map((row) => [row[0], row[6]]));
		const initials = (code: string) =>
			(airportByCode(code)?.municipality ?? '')
				.toLowerCase()
				.split(/[^\p{L}\p{N}]+/u)
				.map((word) => word.charAt(0))
				.join('');
		for (const query of ['sf', 'la', 'sa']) {
			const codes = searchAirports(query, AIRPORTS.length)
				.map((a) => a.code)
				.filter((code) => group(code, query) === 0);
			const key = (code: string) => [size.get(code) ?? 0, initials(code).startsWith(query) ? 0 : 1];
			const expected = [...codes].sort(
				(x, y) => key(x)[0] - key(y)[0] || key(x)[1] - key(y)[1] || (x < y ? -1 : x > y ? 1 : 0)
			);
			expect(codes.length, query).toBeGreaterThan(1);
			expect(codes, query).toEqual(expected);
		}
	});

	it('offers the large airports of Chicago, SFO first for sf and LAX first for la', () => {
		expect(searchAirports('chi').map((a) => a.code)).toEqual(
			expect.arrayContaining(['MDW', 'ORD'])
		);
		expect(searchAirports('sf')[0].code).toBe('SFO');
		expect(searchAirports('la')[0].code).toBe('LAX');
	});

	it('finds every airport that fits and none that does not', () => {
		const expected = AIRPORTS.filter((a) => group(a.code, 'la') !== null).map((a) => a.code);
		const found = searchAirports('la', AIRPORTS.length).map((a) => a.code);
		expect(found.toSorted()).toEqual(expected.toSorted());
	});

	it('lists a city before an airport that only has the word in its name', () => {
		const codes = searchAirports('chicago', AIRPORTS.length).map((a) => a.code);
		// ORD and MDW serve Chicago. GYY is named for Chicago but serves Gary.
		expect(codes.indexOf('ORD')).toBeGreaterThanOrEqual(0);
		expect(codes.indexOf('GYY')).toBeGreaterThan(codes.indexOf('ORD'));
		expect(codes.indexOf('GYY')).toBeGreaterThan(codes.indexOf('MDW'));
	});

	it('matches only at the start of a word', () => {
		// "ngeles" is inside "Angeles", so it starts no word of Los Angeles International.
		expect(searchAirports('ngeles')).toEqual([]);
		// "angeles" starts a word, so it finds the city's airport.
		expect(searchAirports('angeles').map((a) => a.code)).toContain('LAX');
	});

	it('ignores case, and spaces around the query', () => {
		expect(searchAirports('  LoS AnGeLeS ')).toEqual(searchAirports('los angeles'));
		expect(searchAirports('los angeles').map((a) => a.code)).toContain('LAX');
	});

	it('takes a query of several words, which has to start a word', () => {
		const codes = searchAirports('new y', AIRPORTS.length).map((a) => a.code);
		expect(codes).toContain('JFK');
		expect(codes).toContain('LGA');
		expect(searchAirports('new y')[0].code).toBe('JFK');
		expect(searchAirports('ew york')).toEqual([]);
	});

	it('matches without the accents of the data', () => {
		expect(searchAirports('hagatna').map((a) => a.code)).toContain('GUM');
		expect(searchAirports('Hagåtña').map((a) => a.code)).toContain('GUM');
	});

	it('stops at the limit, keeping the best results', () => {
		const all = searchAirports('a', AIRPORTS.length);
		expect(all.length).toBeGreaterThan(10);
		expect(searchAirports('a', 3)).toEqual(all.slice(0, 3));
		expect(searchAirports('a', 1)).toEqual(all.slice(0, 1));
	});

	it('has a default limit', () => {
		expect(searchAirports('a')).toHaveLength(DEFAULT_SEARCH_LIMIT);
	});

	it('gives nothing for a blank query or a limit under 1', () => {
		expect(searchAirports('')).toEqual([]);
		expect(searchAirports('   ')).toEqual([]);
		expect(searchAirports('la', 0)).toEqual([]);
		expect(searchAirports('la', -3)).toEqual([]);
		expect(searchAirports('la', Number.NaN)).toEqual([]);
	});

	it('cuts a fractional limit to a whole number', () => {
		expect(searchAirports('a', 2.9)).toHaveLength(2);
	});

	it('gives nothing for a query with no letter or digit', () => {
		for (const query of ['-', '/', ' - ', '.', '()', '--', "'"]) {
			expect(searchAirports(query), query).toEqual([]);
		}
	});

	it('still finds a query that has punctuation beside a letter or digit', () => {
		expect(searchAirports("o'hare").map((a) => a.code)).toContain('ORD');
	});

	it('gives nothing for a query that fits no airport', () => {
		expect(searchAirports('zzzzz')).toEqual([]);
	});

	it('treats characters that mean something in a pattern as plain text', () => {
		expect(searchAirports('.*')).toEqual([]);
		expect(searchAirports('[a-z]')).toEqual([]);
		expect(searchAirports('a+')).toEqual([]);
	});
});
