// Reads a flight's id from a route.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// Every route under `/flights/[id]` MUST read its `id` with `parseFlightId`, so that a missing or
// malformed id is answered the same way on every page.
import { error } from '@sveltejs/kit';
import { isLowerCaseUuidV4 } from '#lib/uuid.ts';

export { isLowerCaseUuidV4 };

/**
 * Reads the route's `id` as a flight's UUIDv4, or answers 404. Only a lower-case canonical UUIDv4
 * is accepted, so an old integer id such as `5` is answered with 404, and so is a UUID in upper
 * case, in braces, without hyphens or with any other version or variant.
 */
export function parseFlightId(raw: string | undefined): string {
	if (raw === undefined || !isLowerCaseUuidV4(raw)) error(404, 'Flight not found.');
	return raw;
}
