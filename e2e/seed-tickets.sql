-- One fictional ticket of two flights (card #184). Applied by `npm run e2e:seed-tickets`, which is
-- scripts/db-seed-e2e.js with `--tickets`, to the local D1 database only, after `npm run e2e:seed`.
-- RFC 2119 keywords; the capitals are load-bearing.
--
-- - It is not in e2e/seed.sql, because a flight on a ticket draws a ticket link in the flight list, whose
--   cell is wider than its header, and the list tests that open the seeded `/flights` at 1280 pixels
--   (`e2e/flights-alignment.e2e.ts` and `e2e/list-tables.e2e.ts`) MUST see the list without one. They run
--   under `npm run e2e`, so this file MUST be applied after that step and before the shell check and the
--   contrast check, which open the ticket pages and the ticketed flight's own page. `.github/workflows/ci.yml`
--   runs them in that order.
-- - Every row is made up. The ticket's airfare and the two flights' PQP are fictional, and the flights
--   use only the flight numbers 9990 to 9999 and the test airports NRT and SYD.
-- - The flights are dated in 2090, a year with no thresholds, so that they are on no year's pace.
--   They carry no typed price, as a flight on a ticket has none.
-- - `scripts/page-paths.js` names the ticket's id and the first of the two flights' ids, and
--   `scripts/shell-verdict.js` lists them as seeded values.
-- - The script can run again, because it removes these rows by their ids before it inserts them, and
--   `npm run e2e:seed` removes them too, because it deletes the flights by the `0000000099` prefix and
--   the tickets by the `0000000097` prefix, so that the seed is then the one the list tests need.
DELETE FROM flights WHERE uuid IN (
	'00000000-0000-4000-8000-000000009980', '00000000-0000-4000-8000-000000009981'
);
DELETE FROM tickets WHERE uuid = '00000000-0000-4000-8000-000000009790';

INSERT INTO tickets (uuid, airfare_cents) VALUES
	('00000000-0000-4000-8000-000000009790', 87654);

INSERT INTO flights (
	uuid, departure_date, origin, destination, operating_carrier, marketing_carrier, flight_number,
	cabin, fare_class, price_cents, pqp, pqf, ticket_id
) VALUES
	('00000000-0000-4000-8000-000000009980', '2090-03-10', 'SYD', 'NRT', 'UA', 'UA', 9991, 'business', 'J', NULL, 40, 1, '00000000-0000-4000-8000-000000009790'),
	('00000000-0000-4000-8000-000000009981', '2090-03-24', 'NRT', 'SYD', 'UA', 'UA', 9992, 'business', 'J', NULL, 60, 1, '00000000-0000-4000-8000-000000009790');
