-- Rebuilds the idempotency_keys table so that its resource CHECK accepts `tickets`, so that an add of a
-- ticket MAY carry an `Idempotency-Key` as an add of a flight does (card #181).
-- RFC 2119 keywords; the capitals are load-bearing.
--
-- SQLite cannot change a CHECK in place, so the table is rebuilt as migration 0009 rebuilt `flights`: a
-- new table is created, every row is copied into it, the old table is dropped and the new one takes its
-- name. Every key MUST survive with every value as it was, so that a retry of an add made before this
-- migration is still answered from its key.
--
-- - The new table is the table that migration 0007 made, column for column and in the same order,
--   with the same types, NOT NULLs, defaults and CHECKs. The one change is that `resource` also accepts
--   `tickets`.
-- - The table has no index but its primary key's own, no trigger and no view, and no table has a
--   foreign key to it, so nothing else is made again and no PRAGMA is needed. Nothing reads its rowid.
--
-- Every migration MUST keep working with the code already deployed, and the deploy workflow migrates
-- the remote database before it deploys, so the v1.07 code before this story runs against this schema
-- for a short time. It keeps working, because it names every column it reads and writes, and writes
-- only `flights` and `pqp-activity`. The daily backup and the restore drill read the tables and their
-- columns when they run, so they cover the new table with no change. The tests in
-- `src/lib/server/migration-0011.spec.ts` apply this file to schema version 10 and run that code's
-- statements against the result.
--
-- D1 runs a migration file in one request, as one transaction, so a request from the running Worker
-- cannot land between the copy and the drop, and a failure leaves the old table in place.
CREATE TABLE idempotency_keys_new (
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
	resource TEXT NOT NULL CHECK (resource IN ('flights', 'pqp-activity', 'tickets')),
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

INSERT INTO idempotency_keys_new (idempotency_key, resource, created_id, body_sha256, created_at)
SELECT idempotency_key, resource, created_id, body_sha256, created_at FROM idempotency_keys;

DROP TABLE idempotency_keys;

ALTER TABLE idempotency_keys_new RENAME TO idempotency_keys;

INSERT INTO schema_version (version) VALUES (11);
