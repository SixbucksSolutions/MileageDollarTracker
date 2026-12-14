-- Adds the idempotency_keys table, one row for each `Idempotency-Key` that an add of a flight or a
-- PQP activity row carried, so that a retry of the add is answered with the row it saved instead of
-- saving another (card #103).
-- RFC 2119 keywords; the capitals are load-bearing.
--
-- - `idempotency_key` is the primary key: the header's lower-case UUIDv4, with the CHECK of
--   `flights.uuid`. A text primary key is not an alias for the rowid, so NOT NULL MUST be spelled
--   out. A second add with the same key fails on it, which is what keeps two racing adds from
--   saving two rows.
-- - `resource` is the collection the add was made to: `flights` or `pqp-activity`.
-- - `created_id` is the uuid of the row the add saved, with the same CHECK. It is not a foreign
--   key, because a row MAY be deleted while its key is kept.
-- - `body_sha256` is the SHA-256, in 64 lower-case hex digits, of the add's body as it was read
--   and checked, in the canonical form that `src/lib/server/idempotency.ts` describes.
-- - `created_at` is when the add was saved, in UTC, as `datetime('now')` writes it, and its CHECK
--   refuses any other form. The code writes it from its own clock, so that a test can fix the time.
--   A key 24 hours old or older counts as unknown, and the next keyed add deletes it. The CHECK
--   MUST NOT be a GLOB of that form: D1 refuses so long a pattern as too complex when a row is
--   written, though not when the table is made.
--
-- Every migration MUST keep working with the code already deployed, and the deploy workflow
-- migrates the remote database before it deploys. This one only adds a table, which the deployed
-- code never reads or writes, so that code is unaffected. The daily backup and the restore drill
-- find their tables when they run, so they cover this one with no change. The tests in
-- `src/lib/server/migration-0007.spec.ts` apply this file to schema version 6 and run the deployed
-- code against the result.
CREATE TABLE idempotency_keys (
	idempotency_key TEXT NOT NULL PRIMARY KEY CHECK (
		typeof(idempotency_key) = 'text'
		AND length(idempotency_key) = 36
		AND length(CAST(idempotency_key AS BLOB)) = 36
		AND substr(idempotency_key, 9, 1) = '-'
		AND substr(idempotency_key, 14, 1) = '-'
		AND substr(idempotency_key, 19, 1) = '-'
		AND substr(idempotency_key, 24, 1) = '-'
		AND length(replace(idempotency_key, '-', '')) = 32
		AND substr(idempotency_key, 15, 1) = '4'
		AND substr(idempotency_key, 20, 1) IN ('8', '9', 'a', 'b')
		AND replace(idempotency_key, '-', '') NOT GLOB '*[^0-9a-f]*'
	),
	resource TEXT NOT NULL CHECK (resource IN ('flights', 'pqp-activity')),
	created_id TEXT NOT NULL CHECK (
		typeof(created_id) = 'text'
		AND length(created_id) = 36
		AND length(CAST(created_id AS BLOB)) = 36
		AND substr(created_id, 9, 1) = '-'
		AND substr(created_id, 14, 1) = '-'
		AND substr(created_id, 19, 1) = '-'
		AND substr(created_id, 24, 1) = '-'
		AND length(replace(created_id, '-', '')) = 32
		AND substr(created_id, 15, 1) = '4'
		AND substr(created_id, 20, 1) IN ('8', '9', 'a', 'b')
		AND replace(created_id, '-', '') NOT GLOB '*[^0-9a-f]*'
	),
	body_sha256 TEXT NOT NULL CHECK (
		typeof(body_sha256) = 'text'
		AND length(body_sha256) = 64
		AND length(CAST(body_sha256 AS BLOB)) = 64
		AND body_sha256 NOT GLOB '*[^0-9a-f]*'
	),
	created_at TEXT NOT NULL DEFAULT (datetime('now')) CHECK (
		typeof(created_at) = 'text' AND created_at IS datetime(created_at)
	)
);

INSERT INTO schema_version (version) VALUES (7);
