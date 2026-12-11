-- Fictional rows for the phone guard (card #74). Applied by scripts/db-seed-e2e.js to the local D1
-- database only, after the migrations.
-- RFC 2119 keywords; the capitals are load-bearing.
--
-- - Every row is made up. It MUST NOT be built from, or edited from, a real flight or a real PQP
--   activity row, and a real figure MUST NOT be pasted in.
-- - The flights use only the flight numbers 9990 to 9999 and only the test airports NRT, CDG, SYD,
--   GRU and JNB, so that no row can pass for a real one.
-- - The dates are in 2027, because only a year with thresholds is paced, and 2027 has them. A year
--   that is 2027 or later in UTC keeps its pace, and a 2027 flight keeps 2027 paced before it.
-- - The values are the widest the pages show: a PQP total over 10,000 that is short of Gold, so the
--   pace says how short it ends the year, a description of 200 characters, flight numbers of four
--   digits and a foreign operating carrier.
-- - The script can run again: it removes these rows by their ids before it inserts them.
DELETE FROM flights WHERE uuid LIKE '00000000-0000-4000-8000-0000000099%';
DELETE FROM pqp_activity WHERE uuid LIKE '00000000-0000-4000-8000-0000000098%';

INSERT INTO flights (
	uuid, departure_date, origin, destination, operating_carrier, marketing_carrier, flight_number,
	cabin, fare_class, price_cents, pqp, pqf
) VALUES
	('00000000-0000-4000-8000-000000009990', '2027-01-12', 'NRT', 'CDG', 'UA', 'UA', 9990, 'first', 'F', 123456, 40, 1),
	('00000000-0000-4000-8000-000000009991', '2027-02-20', 'CDG', 'SYD', 'UA', 'UA', 9991, 'business', 'J', 234567, 35, 1),
	('00000000-0000-4000-8000-000000009992', '2027-03-08', 'SYD', 'GRU', 'UA', 'UA', 9992, 'business', 'J', 234567, 30, 1),
	('00000000-0000-4000-8000-000000009993', '2027-04-17', 'GRU', 'JNB', 'NH', 'UA', 9993, 'premium_economy', 'W', 98765, 25, 1),
	('00000000-0000-4000-8000-000000009994', '2027-05-25', 'JNB', 'NRT', 'UA', 'UA', 9994, 'economy', 'Y', 45678, 20, 1),
	('00000000-0000-4000-8000-000000009995', '2027-06-30', 'NRT', 'SYD', 'UA', 'UA', 9995, 'first', 'F', 345678, 15, 1),
	('00000000-0000-4000-8000-000000009996', '2027-08-09', 'CDG', 'GRU', 'UA', 'UA', 9996, 'business', 'J', 234567, 12, 1),
	('00000000-0000-4000-8000-000000009997', '2027-09-14', 'SYD', 'JNB', 'UA', 'UA', 9997, 'economy', 'Y', 56789, 10, 1),
	('00000000-0000-4000-8000-000000009998', '2027-10-22', 'GRU', 'NRT', 'UA', 'UA', 9998, 'business', 'J', 234567, 8, 1),
	('00000000-0000-4000-8000-000000009999', '2027-12-05', 'JNB', 'CDG', 'UA', 'UA', 9999, 'first', 'F', 456789, 5, 1);

INSERT INTO pqp_activity (uuid, activity_date, description, pqp_tenths, pqf) VALUES
	('00000000-0000-4000-8000-000000009890', '2027-03-15', 'Fictional seat purchase with a long description for the phone guard, written to run to the full two hundred characters that the table allows, so that the widest text a page shows is exercised here ok.', 100006, 0),
	('00000000-0000-4000-8000-000000009891', '2027-07-04', 'Fictional card spend', 5000, 0);
