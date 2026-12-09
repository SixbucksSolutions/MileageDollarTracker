// Settings that belong to this deployment of the app.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// This file MUST stay usable from both the client and the server, so it MUST NOT import anything
// from `src/lib/server/`. The flight form shows the airline and the currency, and the server writes them.

/**
 * The airline every flight in this deployment is flown and sold by, as a two-character IATA code.
 *
 * Changing it is a code change by design (Terry, 2026-12-09: "UA will be fixed for this
 * deployment"). The app MUST NOT read an airline from a request, and the server MUST write this
 * value to both carrier columns of every flight it saves.
 */
export const AIRLINE = 'UA';

/**
 * The currency every flight in this deployment is paid in, as an ISO 4217 code.
 *
 * Changing it is a code change by design (Terry, 2026-12-09: "USD is assumed, gray it out and make
 * it disabled like UA"). The app MUST NOT read a currency from a request, and the server MUST write
 * this value to the `currency` column of every flight it saves. Rows saved earlier keep the code
 * they have until they are edited; saving one writes `CURRENCY`, and the amount is not converted.
 * The list shows a price in another currency with its code.
 */
export const CURRENCY = 'USD';
