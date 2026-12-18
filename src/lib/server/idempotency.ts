// The only code that reads or writes the `idempotency_keys` table: an add of a flight, a PQP
// activity row or a ticket that carries an `Idempotency-Key` (card #103; Terry, 2026-12-13, question 3
// on #83: one table for both adds, and a key is kept 24 hours; tickets from card #181).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - Every query MUST use bound parameters, and a value MUST NOT be interpolated into SQL.
// - A new key MUST be saved in the same D1 batch as the row its add saves, before the row's INSERT
//   and every other statement of the add, such as a ticket's links to its flights, so that all are
//   saved or none. D1 runs a batch as one transaction, so a second add with the
//   same key fails on the key's primary key and nothing of it is saved. It is then answered from
//   the key the first add saved, as a repeat, so two racing adds MUST NOT save two rows.
// - An add that is refused before its write, such as a 400, MUST NOT save a key.
// - A key lasts `IDEMPOTENCY_KEY_TTL_MS`. A key whose age is that or more counts as unknown,
//   whether or not it has been deleted yet, so every read MUST check the age itself. The batch of
//   each keyed add that saves a row MUST delete the keys that have reached that age. A repeat, a
//   key reused with another body and a refused add save nothing, so they delete nothing either.
//   The backup cron MUST NOT be changed to delete keys.
// - `created_at` is written from the caller's clock, `now`, in the form of `datetime('now')`, UTC
//   to the second, so that a test can fix the time. Its age is compared as that text, which sorts
//   in time order because it has a fixed width, so a key's age is counted in whole seconds of
//   `created_at`: the fraction of a second in which it was saved is not kept.
//
// What a key's `body_sha256` covers, so that a retry of the same add matches however its JSON is
// written: SHA-256, in lower-case hex, of the UTF-8 bytes of the canonical form (`canonicalJson` in
// `backup-format.ts`: no whitespace, keys sorted by UTF-16 code unit) of the body's fields after the
// API has read and checked them, each by name, as the row would be saved:
//
// - A flight: `departureDate`, `origin`, `destination`, `flightNumber`, `cabin`, `fareClass`,
//   `priceCents`, `pqp`, `pqf` and `flownMiles`, as `parseFlightJson` returns them. So an airport
//   code sent in lower case hashes as the capitals it is saved in, a missing optional field hashes
//   as the `null` it is saved as, and the ignored `id`, `airline` and `currency` do not count.
//   `flownMiles` is read-only from v1.07, so it is always hashed as `null` (card #181), which keeps a
//   key saved before then for a body without miles a match.
// - A ticket: `airfareCents`, and `flightIds` as one string, the ids sorted and joined by commas, as
//   `parseTicketJson` returns them, so that the order of the ids does not count and the ignored `id`
//   and `flights` do not either.
// - A PQP activity row: `activityDate`, `description`, `pqpTenths` and `pqf`, as
//   `parsePqpActivityJson` returns them. So the description is hashed trimmed, PQP as whole
//   tenths, so that `12.5` and `12.50` are the same, `pqf` as a boolean, and a missing `pqf` as
//   `false`, and the ignored `id` does not count. `annualRecurring` (card #149) is hashed as `true`
//   when the row is marked and MUST be left out when it is not, so that a key saved before the
//   field existed still matches a retry of its add, and so a missing one and `false` are the same
//   body.
//
// The resource is kept in its own column, not in the hash, and a key is a repeat only when both
// match.
import {
	IDEMPOTENCY_KEY_HEADER,
	IDEMPOTENCY_KEY_HEADER_NAME,
	parseIdempotencyKey
} from '#lib/idempotency-key.ts';
import { problem } from './api-response.ts';
import { canonicalJson, sha256Hex } from './backup-format.ts';

/** How long a key lasts: 24 hours (Terry, 2026-12-13). */
export const IDEMPOTENCY_KEY_TTL_MS = 24 * 60 * 60 * 1000;

/** The collections whose `POST` reads an `Idempotency-Key`, as the `resource` column names them. */
export type IdempotentResource = 'flights' | 'pqp-activity' | 'tickets';

/** A value of the canonical form: only what a checked body holds. */
type BodyValue = string | number | boolean | null;

/** What an add with a key came to. */
export type KeyedAddResult =
	/** The key was new, and the add saved the row `id` with it. */
	| { kind: 'created'; id: string }
	/** The key was saved by an earlier add of the same resource and body, which saved `id`. */
	| { kind: 'repeat'; id: string }
	/** The key was saved by an earlier add of another resource or another body. Nothing was saved. */
	| { kind: 'mismatch' };

/** What `addWithKey` needs to know about the add. */
export interface KeyedAdd {
	/** The key, a lower-case UUIDv4, as `parseIdempotencyKey` returns it. */
	key: string;
	resource: IdempotentResource;
	/** The SHA-256 of the checked body, from {@link bodySha256}. */
	bodySha256: string;
	/** The time of the add. */
	now: Date;
	/**
	 * The statements that save the row under `id`, which the add MUST NOT run itself: the row's INSERT,
	 * and any other statement that MUST be saved with it, in the order they run.
	 */
	insert: (id: string) => D1PreparedStatement | readonly D1PreparedStatement[];
}

/**
 * The SHA-256 of a checked body's fields, in the canonical form above, as 64 lower-case hex digits.
 * Every number MUST be a safe integer, which every checked field is, and the canonical form throws
 * on any other.
 */
export function bodySha256(fields: Readonly<Record<string, BodyValue>>): Promise<string> {
	return sha256Hex(canonicalJson(fields));
}

/** A time as `datetime('now')` writes it: `YYYY-MM-DD HH:MM:SS`, in UTC, to the second. */
export function sqliteTime(time: Date): string {
	return time.toISOString().slice(0, 19).replace('T', ' ');
}

/** The newest `created_at` that has reached the key's age limit at `now`. */
function expiredAtOrBefore(now: Date): string {
	return sqliteTime(new Date(now.getTime() - IDEMPOTENCY_KEY_TTL_MS));
}

type KeyRow = { resource: string; created_id: string; body_sha256: string };

/** Reads a key that has not reached its age limit at `now`, or null when there is none. */
async function readLiveKey(db: D1Database, key: string, now: Date): Promise<KeyRow | null> {
	return db
		.prepare(
			'SELECT resource, created_id, body_sha256 FROM idempotency_keys ' +
				'WHERE idempotency_key = ? AND created_at > ?'
		)
		.bind(key, expiredAtOrBefore(now))
		.first<KeyRow>();
}

/** What a saved key says about an add with the same key. */
function answerFrom(row: KeyRow, add: KeyedAdd): KeyedAddResult {
	if (row.resource !== add.resource || row.body_sha256 !== add.bodySha256) {
		return { kind: 'mismatch' };
	}
	return { kind: 'repeat', id: row.created_id };
}

/**
 * Makes an add that carries a key: it answers from the key when an earlier add saved it, and
 * otherwise saves the key and the row in one batch, which first deletes every key that has
 * reached its age limit. When that batch fails, it reads the key again: a key that another add
 * saved in the meantime answers it, and otherwise the failure is thrown.
 *
 * A `repeat` says nothing about whether its row is still saved; the caller reads it.
 */
export async function addWithKey(db: D1Database, add: KeyedAdd): Promise<KeyedAddResult> {
	const saved = await readLiveKey(db, add.key, add.now);
	if (saved !== null) return answerFrom(saved, add);

	const id = crypto.randomUUID();
	try {
		await db.batch([
			db
				.prepare('DELETE FROM idempotency_keys WHERE created_at <= ?')
				.bind(expiredAtOrBefore(add.now)),
			db
				.prepare(
					'INSERT INTO idempotency_keys (idempotency_key, resource, created_id, body_sha256, created_at) ' +
						'VALUES (?, ?, ?, ?, ?)'
				)
				.bind(add.key, add.resource, id, add.bodySha256, sqliteTime(add.now)),
			...[add.insert(id)].flat()
		]);
	} catch (error) {
		// Another add with the same key saved it between the read above and this batch, which then
		// failed on the key's primary key and saved nothing.
		const raced = await readLiveKey(db, add.key, add.now);
		if (raced !== null) return answerFrom(raced, add);
		throw error;
	}
	return { kind: 'created', id };
}

/** What the `Idempotency-Key` header of a request says. */
export type KeyHeader =
	/** The request carries no key, or carries a valid one. */
	| { ok: true; key: string | null }
	/** The request carries a key that is not a lower-case UUIDv4: the 400 to answer with. */
	| { ok: false; response: Response };

/**
 * Reads a request's `Idempotency-Key`: null when it has none, the key when it is a lower-case
 * UUIDv4, quoted or bare, and otherwise a 400 problem that names the header.
 */
export function readIdempotencyKey(request: Request): KeyHeader {
	const raw = request.headers.get(IDEMPOTENCY_KEY_HEADER);
	if (raw === null) return { ok: true, key: null };
	const key = parseIdempotencyKey(raw);
	if (key !== null) return { ok: true, key };
	return {
		ok: false,
		response: problem(
			400,
			`The ${IDEMPOTENCY_KEY_HEADER_NAME} header is not a lower-case UUIDv4. Send one, such as "00000000-0000-4000-8000-000000000000", or leave the header out.`
		)
	};
}

/**
 * The 422 for a key that an earlier add saved with another resource or another body. Nothing was
 * saved.
 */
export function keyReusedProblem(): Response {
	return problem(
		422,
		`This ${IDEMPOTENCY_KEY_HEADER_NAME} was used by an earlier add with another body or to another collection, so nothing was saved. Send a new key for a new add.`
	);
}

/** The 409 for a repeat whose row was saved by the first add and has since been deleted. */
export function addedThenDeletedProblem(): Response {
	return problem(
		409,
		`An earlier add with this ${IDEMPOTENCY_KEY_HEADER_NAME} was saved, and the row it saved has since been deleted, so nothing was saved. Send a new key to add it again.`
	);
}
