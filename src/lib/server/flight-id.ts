// Reads a flight's id from a route.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// Every route under `/flights/[id]` MUST read its `id` with `parseId`, so that a missing or
// malformed id is answered the same way on every page.
import { error } from '@sveltejs/kit';

/**
 * Reads the route's `id` as a positive integer, or answers 404. Only digits are accepted, with no
 * sign, no leading zero, no decimal point and no exponent, and the value MUST be a safe integer.
 */
export function parseId(raw: string | undefined): number {
	const id = raw !== undefined && /^[1-9]\d*$/.test(raw) ? Number(raw) : NaN;
	if (!Number.isSafeInteger(id)) error(404, 'Flight not found.');
	return id;
}
