-- Rebuilds the flights table so that its cabin CHECK accepts `premium_plus`, United's Premium Plus, as a
-- fifth cabin (card #168; Terry, 2026-12-17: "We should leave the ability to mark Premium Plus").
-- RFC 2119 keywords, and the capitals are load-bearing.
--
-- SQLite cannot change a CHECK in place, so the table is rebuilt as migration 0005 rebuilt it: a new
-- table is created, every row is copied into it, the old table is dropped and the new one takes its
-- name. Every row MUST survive with every value as it was, its timestamps and its rowid included.
--
-- - The new table is the table that migration 0005 made, column for column and in the same order,
--   with the same types, NOT NULLs, defaults and CHECKs. The one change is that `cabin` also accepts
--   `premium_plus`. `premium_economy` stays the stored value of Economy Plus, and no row's cabin
--   changes.
-- - The rowid is copied with the row. The flight list breaks a tie of date and `created_at` by the
--   rowid, newest first, so a rebuild that numbered the rows again could change the order of the
--   flights of one import.
-- - The table has no index but its primary key's own, no trigger and no view, and no table has a
--   foreign key to it, so nothing else is made again and no PRAGMA is needed.
--
-- Every migration MUST keep working with the code already deployed, and the deploy workflow migrates
-- the remote database before it deploys, so the v1.05 code runs against this schema for a short time.
-- It keeps working, because it names every column it reads and writes, keys on `uuid`, and never
-- writes `premium_plus`, which its own rules refuse. The tests in
-- `src/lib/server/migration-0009.spec.ts` apply this file to schema version 8 and run that code's
-- statements against the result.
--
-- D1 runs a migration file in one request, as one transaction, so a request from the running Worker
-- cannot land between the copy and the drop, and a failure leaves the old table in place.
CREATE TABLE flights_new (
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
	departure_date TEXT NOT NULL CHECK (departure_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
	origin TEXT NOT NULL CHECK (origin GLOB '[A-Z][A-Z][A-Z]'),
	destination TEXT NOT NULL CHECK (destination GLOB '[A-Z][A-Z][A-Z]' AND destination <> origin),
	operating_carrier TEXT DEFAULT 'UA' CHECK (operating_carrier IS NULL OR operating_carrier GLOB '[A-Z0-9][A-Z0-9]'),
	marketing_carrier TEXT DEFAULT 'UA' CHECK (marketing_carrier IS NULL OR marketing_carrier GLOB '[A-Z0-9][A-Z0-9]'),
	flight_number INTEGER CHECK (flight_number IS NULL OR (typeof(flight_number) = 'integer' AND flight_number BETWEEN 1 AND 9999)),
	cabin TEXT CHECK (cabin IS NULL OR cabin IN ('economy', 'premium_economy', 'business', 'first', 'premium_plus')),
	fare_class TEXT CHECK (fare_class IS NULL OR fare_class GLOB '[A-Z]'),
	price_cents INTEGER CHECK (price_cents IS NULL OR (typeof(price_cents) = 'integer' AND price_cents >= 0)),
	currency TEXT DEFAULT 'USD' CHECK (currency IS NULL OR currency GLOB '[A-Z][A-Z][A-Z]'),
	pqp INTEGER NOT NULL CHECK (typeof(pqp) = 'integer' AND pqp >= 0),
	pqf INTEGER NOT NULL CHECK (pqf IN (0, 1)),
	flown_miles INTEGER CHECK (flown_miles IS NULL OR (typeof(flown_miles) = 'integer' AND flown_miles > 0)),
	created_at TEXT NOT NULL DEFAULT (datetime('now')),
	updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Every column is named on both sides, the rowid first, so the copy does not depend on the order of
-- the columns.
INSERT INTO flights_new (
	rowid, uuid, departure_date, origin, destination, operating_carrier, marketing_carrier,
	flight_number, cabin, fare_class, price_cents, currency, pqp, pqf, flown_miles, created_at,
	updated_at
)
SELECT
	rowid, uuid, departure_date, origin, destination, operating_carrier, marketing_carrier,
	flight_number, cabin, fare_class, price_cents, currency, pqp, pqf, flown_miles, created_at,
	updated_at
FROM flights;

DROP TABLE flights;

ALTER TABLE flights_new RENAME TO flights;

INSERT INTO schema_version (version) VALUES (9);
