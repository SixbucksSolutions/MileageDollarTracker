// Reads a PQP activity row's id from a route.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// Every route that takes a PQP activity row's id MUST read it with `parsePqpActivityId`, so that a
// missing or malformed id is answered the same way everywhere, and the same way as a flight's.
import { error } from '@sveltejs/kit';
import { isLowerCaseUuidV4 } from './flight-id.ts';

/** The message of the 404 for a PQP activity row that is not there or whose id is malformed. */
export const PQP_ACTIVITY_NOT_FOUND = 'PQP activity not found.';

/**
 * Reads the route's `id` as a PQP activity row's UUIDv4, or answers 404. Only a lower-case
 * canonical UUIDv4 is accepted, by the same test as a flight's id.
 */
export function parsePqpActivityId(raw: string | undefined): string {
	if (raw === undefined || !isLowerCaseUuidV4(raw)) error(404, PQP_ACTIVITY_NOT_FOUND);
	return raw;
}
