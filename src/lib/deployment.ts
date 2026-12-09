// Settings that belong to this deployment of the app.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// This file MUST stay usable from both the client and the server, so it MUST NOT import anything
// from `src/lib/server/`. The flight form shows the airline and the currency, and the server
// reports them on every flight it reads.

/**
 * The airline every flight in this deployment is flown and sold by, as a two-character IATA code.
 *
 * Changing it is a code change by design (Terry, 2026-12-09: "UA will be fixed for this
 * deployment"). The app MUST NOT read an airline from a request. Every flight the server reads has
 * this airline, whatever its carrier columns hold. Those columns are left to their default, `UA`,
 * from migration 0005 on, and a later migration drops them.
 */
export const AIRLINE = 'UA';

/**
 * The currency every flight in this deployment is paid in, as an ISO 4217 code.
 *
 * Changing it is a code change by design (Terry, 2026-12-09: "USD is assumed, gray it out and make
 * it disabled like UA"). The app MUST NOT read a currency from a request. From migration 0005 on,
 * the server does not write the `currency` column: a new flight gets the column's default, `USD`,
 * so changing this constant MUST come with a migration that changes that default. A row saved
 * before the currency became a constant keeps the code it has, also when it is edited, and the
 * amount is not converted. The list shows a price in another currency with its code.
 */
export const CURRENCY = 'USD';
