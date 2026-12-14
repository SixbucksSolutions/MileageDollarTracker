// The `Idempotency-Key` request header of the API's adds, following the IETF draft
// `draft-ietf-httpapi-idempotency-key-header`: what the browser sends and what the server accepts.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - The header is optional, and only `POST .../flights` and `POST .../pqp-activity` read it. Every
//   other route ignores it.
// - Its value MUST be a lower-case UUIDv4. The draft makes the header a Structured Field String,
//   which is the UUID in double quotes, such as `"00000000-0000-4000-8000-000000000001"`, and the
//   server also accepts the bare UUID, so that a hand-written request works. Any other value,
//   an empty one included, is refused with a 400 that names the header.
// - The browser MUST make one key when an add form opens and send it on every attempt from that
//   form, so that a retry of an add whose answer was lost cannot save the row twice.
// - This file MUST stay usable from both the client and the server, so it MUST NOT import anything
//   from `src/lib/server/`.
import { isLowerCaseUuidV4 } from './uuid.ts';

/** The header's name, in the lower case that `Headers` gives it. */
export const IDEMPOTENCY_KEY_HEADER = 'idempotency-key';

/** The header's name as the README and the API's problems spell it. */
export const IDEMPOTENCY_KEY_HEADER_NAME = 'Idempotency-Key';

/** A new key for an add form: a lower-case UUIDv4. */
export function newIdempotencyKey(): string {
	return crypto.randomUUID();
}

/** The header's value for a key, in the draft's form: the key as a Structured Field String. */
export function idempotencyKeyHeaderValue(key: string): string {
	return `"${key}"`;
}

/**
 * Reads the header's value. It returns the key for a lower-case UUIDv4, quoted or bare, and null
 * for any other value.
 */
export function parseIdempotencyKey(raw: string): string | null {
	const key = raw.length >= 2 && raw.startsWith('"') && raw.endsWith('"') ? raw.slice(1, -1) : raw;
	return isLowerCaseUuidV4(key) ? key : null;
}
