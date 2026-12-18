-- Fictional rows for the phone guard (card #74). Applied by scripts/db-seed-e2e.js to the local D1
-- database only, after the migrations.
-- RFC 2119 keywords; the capitals are load-bearing.
--
-- - Every row is made up. It MUST NOT be built from, or edited from, a real flight or a real PQP
--   activity row, and a real figure MUST NOT be pasted in.
-- - The flights use only the flight numbers 9990 to 9999 and only the test airports NRT, CDG, SYD,
--   GRU and JNB, so that no row can pass for a real one.
-- - `{{YEAR}}` is replaced by scripts/db-seed-e2e.js with the seed year of scripts/seed-year.js: the
--   activity year that contains the time a day from now in UTC if `src/lib/qualification-years.json`
--   has thresholds for it, and otherwise the earliest later year that has them, or today's year when
--   there is none, on December 31 of the last year in the file. Only a year with thresholds is
--   paced, and the day's lead keeps it paced when a run crosses midnight UTC on December 31.
-- - Nothing is projected, so that every figure of the pace is the same whichever day CI runs
--   (cards #152 and #158). The flights' PQP rises through the year to the last, on December 31, so on
--   every day the flights still to come earn more than the flights flown by then would project. Every
--   activity row is marked annual recurring, and such a row is left out of the activity projected.
--   Another row that earns PQP MUST keep to both. `seed-year.spec.js` checks it. The trips still to book
--   alone move with the day, as a trip counts once its last flight is past (card #163). The seed has
--   them for Gold, whose badge is Impossible, so no page shows them.
-- - Neither page shows a flight's number, airport or carrier, or an activity's description, so
--   those columns only make the rows valid. What the rows exercise is a paced year with a PQP total
--   of 10,700.6, over 10,000, so that the years page's longest lines are shown, in which Silver is
--   met and Gold, at 89%, is not possible, so that both pages show both badges. The test requires `10,700.6`
--   on /years, and on /pace Silver's date, April 17, which is the fourth flight's, and its margin of
--   78%, so a change to the PQP or the flights here MUST change `e2e/phone.e2e.ts` too.
-- - The ticket of card #184 is here too: one fictional ticket of two flights, with a made-up airfare, so
--   that the flight list, the ticket page and a ticketed flight's page have a ticket for the shell and
--   contrast checks to open, and so that the list tests that measure the seeded `/flights` at 1280 pixels
--   see a flight on a ticket (card #188). They MUST pass with its Ticket cell, which reads only the
--   number of flights. The ticket's flights are dated in 2090, a year with no thresholds, so that they are
--   on no year's pace and no figure above moves, and they carry no typed price, as a flight on a ticket
--   has none. `scripts/page-paths.js` names the ticket's id and the first of the two flights' ids, and
--   `scripts/shell-verdict.js` lists them as seeded values. Like the other flights, they use only the
--   flight numbers 9990 to 9999 and the test airports.
-- - The script can run again: it removes these rows by their ids before it inserts them.
DELETE FROM flights WHERE uuid LIKE '00000000-0000-4000-8000-0000000099%';
DELETE FROM tickets WHERE uuid LIKE '00000000-0000-4000-8000-0000000097%';
DELETE FROM pqp_activity WHERE uuid LIKE '00000000-0000-4000-8000-0000000098%';

INSERT INTO flights (
	uuid, departure_date, origin, destination, operating_carrier, marketing_carrier, flight_number,
	cabin, fare_class, price_cents, pqp, pqf
) VALUES
	('00000000-0000-4000-8000-000000009990', '{{YEAR}}-01-12', 'NRT', 'CDG', 'UA', 'UA', 9990, 'first', 'F', 123456, 5, 1),
	('00000000-0000-4000-8000-000000009991', '{{YEAR}}-02-20', 'CDG', 'SYD', 'UA', 'UA', 9991, 'business', 'J', 234567, 8, 1),
	('00000000-0000-4000-8000-000000009992', '{{YEAR}}-03-08', 'SYD', 'GRU', 'UA', 'UA', 9992, 'business', 'J', 234567, 10, 1),
	('00000000-0000-4000-8000-000000009993', '{{YEAR}}-04-17', 'GRU', 'JNB', 'NH', 'UA', 9993, 'premium_economy', 'W', 98765, 12, 1),
	('00000000-0000-4000-8000-000000009994', '{{YEAR}}-05-25', 'JNB', 'NRT', 'UA', 'UA', 9994, 'economy', 'Y', 45678, 15, 1),
	('00000000-0000-4000-8000-000000009995', '{{YEAR}}-06-30', 'NRT', 'SYD', 'UA', 'UA', 9995, 'first', 'F', 345678, 20, 1),
	('00000000-0000-4000-8000-000000009996', '{{YEAR}}-08-09', 'CDG', 'GRU', 'UA', 'UA', 9996, 'business', 'J', 234567, 25, 1),
	('00000000-0000-4000-8000-000000009997', '{{YEAR}}-09-14', 'SYD', 'JNB', 'UA', 'UA', 9997, 'economy', 'Y', 56789, 30, 1),
	('00000000-0000-4000-8000-000000009998', '{{YEAR}}-10-22', 'GRU', 'NRT', 'UA', 'UA', 9998, 'business', 'J', 234567, 35, 1),
	('00000000-0000-4000-8000-000000009999', '{{YEAR}}-12-31', 'JNB', 'CDG', 'UA', 'UA', 9999, 'first', 'F', 456789, 40, 1);

-- The ticket's airfare is made up. A ticket MUST be inserted before the flights that name it.
INSERT INTO tickets (uuid, airfare_cents) VALUES
	('00000000-0000-4000-8000-000000009790', 87654);

INSERT INTO flights (
	uuid, departure_date, origin, destination, operating_carrier, marketing_carrier, flight_number,
	cabin, fare_class, price_cents, pqp, pqf, ticket_id
) VALUES
	('00000000-0000-4000-8000-000000009980', '2090-03-10', 'SYD', 'NRT', 'UA', 'UA', 9991, 'business', 'J', NULL, 40, 1, '00000000-0000-4000-8000-000000009790'),
	('00000000-0000-4000-8000-000000009981', '2090-03-24', 'NRT', 'SYD', 'UA', 'UA', 9992, 'business', 'J', NULL, 60, 1, '00000000-0000-4000-8000-000000009790');

INSERT INTO pqp_activity (
	uuid, activity_date, description, pqp_tenths, pqf, annual_recurring
) VALUES
	('00000000-0000-4000-8000-000000009890', '{{YEAR}}-03-15', 'Fictional seat purchase with a long description for the phone guard, written to run to the full two hundred characters that the table allows, so that the widest text a page shows is exercised here ok.', 100006, 0, 1),
	('00000000-0000-4000-8000-000000009891', '{{YEAR}}-07-04', 'Fictional card spend', 5000, 0, 1);
