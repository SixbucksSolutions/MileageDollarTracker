-- Adds the flights table, one row per flight segment.
-- RFC 2119 keywords; the capitals are load-bearing.
-- Money is integer cents, never a float. The CHECK constraints keep bad rows out of the table
-- whatever code writes to it. Every migration MUST keep working with the code already deployed, so
-- this one only adds a table that no deployed code reads.
CREATE TABLE flights (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	departure_date TEXT NOT NULL CHECK (departure_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
	origin TEXT NOT NULL CHECK (origin GLOB '[A-Z][A-Z][A-Z]'),
	destination TEXT NOT NULL CHECK (destination GLOB '[A-Z][A-Z][A-Z]' AND destination <> origin),
	operating_carrier TEXT NOT NULL CHECK (operating_carrier GLOB '[A-Z0-9][A-Z0-9]'),
	marketing_carrier TEXT NOT NULL CHECK (marketing_carrier GLOB '[A-Z0-9][A-Z0-9]'),
	cabin TEXT NOT NULL CHECK (cabin IN ('economy', 'premium_economy', 'business', 'first')),
	fare_class TEXT NOT NULL CHECK (fare_class GLOB '[A-Z]'),
	price_cents INTEGER NOT NULL CHECK (typeof(price_cents) = 'integer' AND price_cents >= 0),
	currency TEXT NOT NULL DEFAULT 'USD' CHECK (currency GLOB '[A-Z][A-Z][A-Z]'),
	pqp INTEGER NOT NULL CHECK (typeof(pqp) = 'integer' AND pqp >= 0),
	pqf INTEGER NOT NULL CHECK (pqf IN (0, 1)),
	flown_miles INTEGER CHECK (flown_miles IS NULL OR (typeof(flown_miles) = 'integer' AND flown_miles > 0)),
	created_at TEXT NOT NULL DEFAULT (datetime('now')),
	updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT INTO schema_version (version) VALUES (2);
