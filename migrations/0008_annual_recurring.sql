-- Adds the column annual_recurring to the pqp_activity table: the mark on a row whose PQP comes once
-- a year, such as starter PQP (card #149; Terry, 2026-12-16, who named it "annual recurring").
-- RFC 2119 keywords; the capitals are load-bearing.
--
-- - `annual_recurring` is 0 or 1, 0 by default, so every row already saved is not annual recurring.
-- - The mark MUST NOT change any total or standing. A marked row's PQP counts in full.
--
-- Every migration MUST keep working with the code already deployed, and the deploy workflow
-- migrates the remote database before it deploys. The deployed code names every column it reads and
-- writes, so it never sees this one, and a row it adds takes the default. The daily backup and the
-- restore drill read a table's columns when they run, so they cover this one with no change. The
-- column is added in place and the table is not rebuilt, so every row keeps its rowid, which the
-- order of rows saved in one second rests on. The tests in `src/lib/server/migration-0008.spec.ts`
-- apply this file to schema version 7 and run the deployed code's statements against the result.
ALTER TABLE pqp_activity ADD COLUMN annual_recurring INTEGER NOT NULL DEFAULT 0 CHECK (annual_recurring IN (0, 1));

INSERT INTO schema_version (version) VALUES (8);
