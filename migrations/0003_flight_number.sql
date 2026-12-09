-- Adds the flight number to the flights table.
-- RFC 2119 keywords; the capitals are load-bearing.
-- The column is nullable because rows saved before this migration have no flight number. The
-- CHECK keeps anything but a whole number from 1 to 9999 out, whatever code writes to it.
-- Every migration MUST keep working with the code already deployed. The code deployed before this
-- one names its columns when it inserts a flight, so the new column is NULL for the rows it
-- writes, and it never reads the column.
ALTER TABLE flights ADD COLUMN flight_number INTEGER CHECK (flight_number IS NULL OR (typeof(flight_number) = 'integer' AND flight_number BETWEEN 1 AND 9999));

INSERT INTO schema_version (version) VALUES (3);
