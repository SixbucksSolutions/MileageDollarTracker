-- Rebuilds the flights table: the uuid becomes the primary key, the integer id goes, and cabin,
-- fare class and price become optional.
-- RFC 2119 keywords, and the capitals are load-bearing.
--
-- SQLite cannot change a primary key or drop NOT NULL in place, so the table is rebuilt: a new
-- table is created, every row is copied into it, the old table is dropped and the new one takes its
-- name. Every row MUST survive with its values, its uuid and its timestamps unchanged.
--
-- - `uuid` is the primary key, NOT NULL, with the CHECK of migration 0004 for a lower-case
--   canonical UUIDv4, less the NULL that 0004 allowed for its backfill. A text primary key is not
--   an alias for the rowid, so NOT NULL MUST be spelled out, or SQLite would accept a NULL key. The
--   unique index `flights_uuid_unique` is not recreated, because the primary key is unique.
-- - The integer `id` is dropped, and with the old table goes its trigger `flights_fill_uuid`,
--   which MUST NOT be recreated: it keys on `id`, and every writer now supplies a uuid.
-- - `cabin`, `fare_class` and `price_cents` are nullable, and each keeps its CHECK for a value that
--   is not NULL.
-- - `operating_carrier`, `marketing_carrier` and `currency` stay, nullable, with the defaults UA, UA
--   and USD. The code deployed with this migration writes none of them and lets the defaults fill
--   them. A later migration MAY drop them once no deployed code reads or writes them.
-- - `flight_number` stays nullable, because a row saved before migration 0003 can lack one.
-- - The old table had no other index. No table has a foreign key to it, so no foreign key check
--   is affected by the drop and the rename, and no PRAGMA is needed.
--
-- Every migration MUST keep working with the code already deployed, and the deploy workflow
-- migrates the remote database before it deploys, so the v0.02 code runs against this schema for a
-- short time. It keeps working, because it names its columns when it reads and writes, writes a
-- uuid of its own on every insert, keys every read, update and delete on `uuid`, and never reads
-- `id`. It writes the carrier and currency columns, which stay. The tests in
-- `src/lib/server/migration-0005.spec.ts` run its exact statements against this schema.
--
-- D1 runs a migration file in one request, as one transaction, so a request from the running
-- Worker cannot land between the copy and the drop, and a failure leaves the old table in place.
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
	cabin TEXT CHECK (cabin IS NULL OR cabin IN ('economy', 'premium_economy', 'business', 'first')),
	fare_class TEXT CHECK (fare_class IS NULL OR fare_class GLOB '[A-Z]'),
	price_cents INTEGER CHECK (price_cents IS NULL OR (typeof(price_cents) = 'integer' AND price_cents >= 0)),
	currency TEXT DEFAULT 'USD' CHECK (currency IS NULL OR currency GLOB '[A-Z][A-Z][A-Z]'),
	pqp INTEGER NOT NULL CHECK (typeof(pqp) = 'integer' AND pqp >= 0),
	pqf INTEGER NOT NULL CHECK (pqf IN (0, 1)),
	flown_miles INTEGER CHECK (flown_miles IS NULL OR (typeof(flown_miles) = 'integer' AND flown_miles > 0)),
	created_at TEXT NOT NULL DEFAULT (datetime('now')),
	updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Every column is named on both sides, so the copy does not depend on the order of the columns.
INSERT INTO flights_new (
	uuid, departure_date, origin, destination, operating_carrier, marketing_carrier, flight_number,
	cabin, fare_class, price_cents, currency, pqp, pqf, flown_miles, created_at, updated_at
)
SELECT
	uuid, departure_date, origin, destination, operating_carrier, marketing_carrier, flight_number,
	cabin, fare_class, price_cents, currency, pqp, pqf, flown_miles, created_at, updated_at
FROM flights;

DROP TRIGGER flights_fill_uuid;

DROP INDEX flights_uuid_unique;

DROP TABLE flights;

ALTER TABLE flights_new RENAME TO flights;

INSERT INTO schema_version (version) VALUES (5);
