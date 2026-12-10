// The form of every id the app writes: a lower-case canonical UUIDv4.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// This file MUST stay usable from both the client and the server, so it MUST NOT import anything
// from `src/lib/server/`.

// A lower-case canonical UUIDv4: version nibble 4, variant nibble 8, 9, a or b. The pattern has
// no flags, so upper case does not match, and without the `m` flag `$` matches only at the very
// end, so a trailing newline does not match either.
const lowerCaseUuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/**
 * True when `raw` is a lower-case canonical UUIDv4, the form of every id the app writes, for a
 * flight and for a PQP activity row alike.
 */
export function isLowerCaseUuidV4(raw: string): boolean {
	return lowerCaseUuidV4.test(raw);
}
