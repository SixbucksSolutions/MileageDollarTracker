-- Adds the flight's UUIDv4 beside the integer key, and gives every existing flight one.
-- RFC 2119 keywords; the capitals are load-bearing.
--
-- SQLite cannot change a primary key's type in place, so this migration only expands: `uuid` sits
-- beside `id`. The app addresses a flight by `uuid` from now on. The table rebuild in v0.03
-- SHOULD make `uuid` the primary key, drop `id` and drop the trigger below, which a NOT NULL key
-- makes unnecessary.
--
-- Every migration MUST keep working with the code already deployed, and the deploy workflow
-- migrates the remote database before it deploys, so the code that reads integer ids runs against
-- this schema for a short time. It keeps working, because it names its columns when it inserts and
-- when it reads, so the new column is ignored, and it keys on `id`, which stays. A flight it adds
-- in that time arrives with no `uuid`, and the trigger gives it one.
--
-- The CHECK allows NULL, because ALTER TABLE ADD COLUMN gives every existing row NULL until the
-- backfill below runs, and SQLite cannot put UNIQUE in ADD COLUMN, so the unique index is separate.
-- It accepts only a lower-case canonical UUIDv4: 36 characters and 36 bytes, hyphens at positions
-- 9, 14, 19 and 24 and nowhere else, the version nibble 4, the variant nibble 8, 9, a or b, and
-- every other character a digit or a letter from a to f. The byte length is checked as well,
-- because length() stops at a NUL byte, so a valid UUID followed by a NUL and more text would pass
-- the character length. The CHECK is spelled out with substr() and a short GLOB because D1
-- refuses a GLOB or LIKE pattern longer than 50 bytes, so one pattern for the whole UUID does not
-- work. GLOB is case-sensitive, so upper case fails the last test.
ALTER TABLE flights ADD COLUMN uuid TEXT CHECK (
	uuid IS NULL OR (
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
	)
);

-- The trigger comes before the backfill, so that no flight inserted after the ALTER can be left
-- without a uuid, even if the statements of this file do not run as one transaction. `random() & 3`
-- is always from 0 to 3, unlike `abs(random()) % 4`, which raises an error for the one value
-- `abs` cannot negate. An UPDATE inside the trigger does not fire it again, because it is an
-- AFTER INSERT trigger.
CREATE TRIGGER flights_fill_uuid AFTER INSERT ON flights
WHEN NEW.uuid IS NULL
BEGIN
	UPDATE flights
	SET uuid = lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4'
		|| substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (random() & 3), 1)
		|| substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))
	WHERE id = NEW.id;
END;

-- SQLite evaluates randomblob() and random() once per row in an UPDATE, so every row gets its own
-- value; the tests check that the values are distinct.
UPDATE flights
SET uuid = lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4'
	|| substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (random() & 3), 1)
	|| substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))
WHERE uuid IS NULL;

CREATE UNIQUE INDEX flights_uuid_unique ON flights (uuid);

INSERT INTO schema_version (version) VALUES (4);
