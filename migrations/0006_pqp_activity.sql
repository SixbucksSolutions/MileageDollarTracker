-- Adds the pqp_activity table, one row for each posting of PQP that is not a United flight, such as
-- a purchase, card spend, starter PQP or a partner flight.
-- RFC 2119 keywords; the capitals are load-bearing.
--
-- - `uuid` is the primary key, NOT NULL, with the CHECK of `flights.uuid` for a lower-case canonical
--   UUIDv4. A text primary key is not an alias for the rowid, so NOT NULL MUST be spelled out.
-- - `activity_date` is the date United posted the activity, `YYYY-MM-DD`.
-- - `description` is the activity as United or Terry wrote it: text of 1 to 200 characters. The
--   rules in `src/lib/pqp-activity-rules.ts` also trim it and refuse control characters.
-- - PQP is stored as `pqp_tenths`, a whole number of tenths of a PQP, so that 12.5 PQP is 125 and a
--   sum of rows is exact. It MAY be negative, as when a purchase is refunded, MUST NOT be 0, and
--   MUST be within 1,000,000 PQP (10,000,000 tenths) either way, so that a sum stays exact.
--   It is never a float. `src/lib/pqp-activity-rules.ts` converts to and from tenths.
-- - `pqf` is 0 or 1, 0 by default, and is 1 only for a partner flight that earned one.
--
-- Every migration MUST keep working with the code already deployed, and the deploy workflow
-- migrates the remote database before it deploys. This one only adds a table, which the deployed
-- code never reads or writes, so that code is unaffected. The tests in
-- `src/lib/server/migration-0006.spec.ts` apply this file to schema version 5 and run the deployed
-- flight code against the result.
CREATE TABLE pqp_activity (
	uuid TEXT NOT NULL PRIMARY KEY CHECK (
		typeof(uuid) = 'text'
		AND length(uuid) = 36
		AND length(CAST(uuid AS BLOB)) = 36
		AND substr(uuid, 9, 1) = '-'
		AND substr(uuid, 14, 1) = '-'
		AND substr(uuid, 19, 1) = '-'
		AND substr(uuid, 24, 1) = '-'
		AND length(replace(uuid, '-', '')) = 32
		AND substr(uuid, 15, 1) = '4'
		AND substr(uuid, 20, 1) IN ('8', '9', 'a', 'b')
		AND replace(uuid, '-', '') NOT GLOB '*[^0-9a-f]*'
	),
	activity_date TEXT NOT NULL CHECK (activity_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
	description TEXT NOT NULL CHECK (typeof(description) = 'text' AND length(description) BETWEEN 1 AND 200),
	pqp_tenths INTEGER NOT NULL CHECK (typeof(pqp_tenths) = 'integer' AND pqp_tenths <> 0 AND abs(pqp_tenths) <= 10000000),
	pqf INTEGER NOT NULL DEFAULT 0 CHECK (pqf IN (0, 1)),
	created_at TEXT NOT NULL DEFAULT (datetime('now')),
	updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT INTO schema_version (version) VALUES (6);
