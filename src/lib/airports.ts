// The airport table's lookup and search, for the client and the Worker alike.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// The table is src/lib/airports-data.ts, built from OurAirports' public-domain data by
// scripts/build-airports.js, and is bundled with the code: it MUST NOT be read from the network at
// run time. This module has no server-only imports, so both sides MAY import it.
import { AIRPORT_ROWS } from './airports-data.ts';

export type Airport = {
	/** Three capital letters, such as `LAX`. */
	readonly code: string;
	readonly name: string;
	/** The city the airport serves, which can be empty. */
	readonly municipality: string;
	/** The ISO 3166-1 country, such as `US` or `PR`. */
	readonly country: string;
	readonly latitude: number;
	readonly longitude: number;
};

/**
 * The table, sorted by code. The array and every airport in it are frozen, because a Worker isolate
 * serves many requests from one copy and a change by one would reach the rest.
 */
export const AIRPORTS: readonly Airport[] = Object.freeze(
	AIRPORT_ROWS.map(([code, name, municipality, country, latitude, longitude]) =>
		Object.freeze({ code, name, municipality, country, latitude, longitude })
	)
);

const BY_CODE: ReadonlyMap<string, Airport> = new Map(AIRPORTS.map((a) => [a.code, a]));

/** How many results `searchAirports` returns when it is not told. */
export const DEFAULT_SEARCH_LIMIT = 8;

/**
 * Whether the table has this code. The match is exact, so `lax` is not known: a caller that accepts
 * lower case MUST upper-case first. A code that is not a string is not known.
 */
export function isKnownAirport(code: unknown): boolean {
	return typeof code === 'string' && BY_CODE.has(code);
}

/** The airport with this exact code, or undefined. */
export function airportByCode(code: unknown): Airport | undefined {
	return typeof code === 'string' ? BY_CODE.get(code) : undefined;
}

/** Lower case, without accents, so that "hagatna" finds "Hagåtña". */
function fold(text: string): string {
	return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/** Whether `needle` occurs in `text` at the start of a word, that is, at the start or after a character that is not a letter or digit. */
function startsAWord(text: string, needle: string): boolean {
	for (let at = text.indexOf(needle); at !== -1; at = text.indexOf(needle, at + 1)) {
		if (at === 0 || !/[\p{L}\p{N}]/u.test(text[at - 1])) return true;
	}
	return false;
}

type Folded = {
	/** The first letters of the municipality's words, so that `san francisco` gives `sf`. */
	initials: string;
	airport: Airport;
	code: string;
	municipality: string;
	name: string;
	size: number;
};

let folded: Folded[] | undefined;

function foldedTable(): Folded[] {
	folded ??= AIRPORTS.map((airport, i) => ({
		airport,
		size: AIRPORT_ROWS[i][6],
		initials: fold(airport.municipality)
			.split(/[^\p{L}\p{N}]+/u)
			.map((word) => word.charAt(0))
			.join(''),
		code: airport.code.toLowerCase(),
		municipality: fold(airport.municipality),
		name: fold(airport.name)
	}));
	return folded;
}

/**
 * Airports matching what a person has typed, best first, case-insensitive:
 *
 * 1. Airports whose code starts with the query.
 * 2. Airports whose municipality has a word starting with the query.
 * 3. Airports whose name has a word starting with the query.
 *
 * An airport appears once, in the first group it fits, and each group lists large airports, then
 * medium ones, then the rest, each in code order, so that `chi` offers Chicago's airports before a
 * small field elsewhere. The code group also breaks ties on the municipality's initials, so that
 * `sf` offers San Francisco's airport first. The query MAY be several words, such as `new y`,
 * which then has to start a word and carry on from there.
 * A blank query, one with no letter or digit (such as `-` or `/`), or a limit under 1 gives
 * nothing; a limit is cut to a whole number. The airports in the result are the table's own, frozen.
 */
export function searchAirports(query: string, limit: number = DEFAULT_SEARCH_LIMIT): Airport[] {
	const needle = fold(query).trim().replace(/\s+/g, ' ');
	const max = Math.floor(limit);
	if (!/[\p{L}\p{N}]/u.test(needle) || !(max >= 1)) return [];

	const groups: Folded[][] = [[], [], []];
	for (const entry of foldedTable()) {
		if (entry.code.startsWith(needle)) groups[0].push(entry);
		else if (startsAWord(entry.municipality, needle)) groups[1].push(entry);
		else if (startsAWord(entry.name, needle)) groups[2].push(entry);
	}
	// A match on the code is ordered by size, then by whether the query is the initials of the
	// municipality, so that `sf` offers San Francisco's airport before the other `SF` codes. The
	// sort is stable, so the rest stays in code order.
	groups[0].sort(
		(a, b) =>
			a.size - b.size ||
			Number(b.initials.startsWith(needle)) - Number(a.initials.startsWith(needle))
	);
	return groups
		.flatMap((group, i) => (i === 0 ? group : group.toSorted((a, b) => a.size - b.size)))
		.slice(0, max)
		.map((entry) => entry.airport);
}
