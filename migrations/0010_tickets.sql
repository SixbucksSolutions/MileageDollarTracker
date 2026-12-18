-- Adds the tickets table, one base airfare in US dollars with its flights linked to it, and the column
-- ticket_id to the flights table, which links a flight to its ticket (card #178; Terry, 2026-12-10 and
-- 2026-12-18). RFC 2119 keywords; the capitals are load-bearing.
--
-- - `tickets.uuid` is the primary key, NOT NULL, with the CHECK of `flights.uuid` for a lower-case
--   canonical UUIDv4, so a ticket's id is made as a flight's is. A text primary key is not an alias
--   for the rowid, so NOT NULL MUST be spelled out.
-- - `airfare_cents` is the base airfare in whole US cents, and MUST be above zero. A ticket has no
--   currency column, because the currency is the deployment's constant, US dollars.
-- - `created_at` and `updated_at` are when the ticket was made and last changed, as a flight's are.
-- - `flights.ticket_id` is the uuid of the ticket the flight is on, or null, so a flight sits on at
--   most one ticket. It has the same CHECK as a uuid, or is null, and is null for every row already
--   saved. A ticket MAY have no flight; the code that writes tickets decides whether it keeps one.
-- - The airfare's split across a ticket's flights MUST NOT be stored: `src/lib/ticket-split.ts`
--   works it out on every read, so that a PQP the import corrects re-splits its ticket. A flight on a
--   ticket keeps a null `price_cents`, and its share wins over a typed price.
-- - `ticket_id` has an index, so that the flights of one ticket are read without a scan of the table.
--   A migration that rebuilds `flights` MUST make the index again.
--
-- `ticket_id` has no foreign key, by design. The restore of a backup, in `backup-format.ts`, writes
-- the tables in the order of their names, `flights` before `tickets`, and the restore drill loads them
-- in several requests, so a foreign key would refuse a restored flight on a ticket. An ON DELETE action
-- would also clear the restored flights' links when the restore empties `tickets`. So the code that
-- deletes a ticket MUST clear its flights' `ticket_id` in the same D1 batch, and a read MUST treat a
-- `ticket_id` with no saved ticket as no ticket.
--
-- Every migration MUST keep working with the code already deployed, and the deploy workflow migrates
-- the remote database before it deploys. The deployed code names every column it reads and writes, so
-- it never sees `ticket_id`, and a flight it adds takes the column's default, null; it never reads or
-- writes `tickets`. The column is added in place and the table is not rebuilt, so every row keeps its
-- rowid and every value. The daily backup and the restore drill read the tables and their columns when
-- they run, so they cover both with no change. The tests in `src/lib/server/migration-0010.spec.ts`
-- apply this file to schema version 9 and run the deployed code's statements against the result.
CREATE TABLE tickets (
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
	airfare_cents INTEGER NOT NULL CHECK (typeof(airfare_cents) = 'integer' AND airfare_cents > 0),
	created_at TEXT NOT NULL DEFAULT (datetime('now')),
	updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

ALTER TABLE flights ADD COLUMN ticket_id TEXT CHECK (
	ticket_id IS NULL OR (
		typeof(ticket_id) = 'text'
		AND length(ticket_id) = 36
		AND length(CAST(ticket_id AS BLOB)) = 36
		AND substr(ticket_id, 9, 1) = '-'
		AND substr(ticket_id, 14, 1) = '-'
		AND substr(ticket_id, 19, 1) = '-'
		AND substr(ticket_id, 24, 1) = '-'
		AND length(replace(ticket_id, '-', '')) = 32
		AND substr(ticket_id, 15, 1) = '4'
		AND substr(ticket_id, 20, 1) IN ('8', '9', 'a', 'b')
		AND replace(ticket_id, '-', '') NOT GLOB '*[^0-9a-f]*'
	)
);

CREATE INDEX flights_ticket_id ON flights (ticket_id);

INSERT INTO schema_version (version) VALUES (10);
