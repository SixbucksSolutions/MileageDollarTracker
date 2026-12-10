// Reads a flight's id from a route.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// Every route under `/flights/[id]` MUST read its `id` with `parseFlightId`, so that a missing or
// malformed id is answered the same way on every page.
import { error } from '@sveltejs/kit';

// A lower-case canonical UUIDv4: version nibble 4, variant nibble 8, 9, a or b. The pattern has
// no flags, so upper case does not match, and without the `m` flag `$` matches only at the very
// end, so a trailing newline does not match either.
const flightId = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/**
 * True when `raw` is a lower-case canonical UUIDv4, the form of every id the app writes. A PQP
 * activity row's id is read with the same test.
 */
export function isLowerCaseUuidV4(raw: string): boolean {
	return flightId.test(raw);
}

/**
 * Reads the route's `id` as a flight's UUIDv4, or answers 404. Only a lower-case canonical UUIDv4
 * is accepted, so an old integer id such as `5` is answered with 404, and so is a UUID in upper
 * case, in braces, without hyphens or with any other version or variant.
 */
export function parseFlightId(raw: string | undefined): string {
	if (raw === undefined || !isLowerCaseUuidV4(raw)) error(404, 'Flight not found.');
	return raw;
}
