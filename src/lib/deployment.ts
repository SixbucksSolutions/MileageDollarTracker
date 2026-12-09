// Settings that belong to this deployment of the app.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// This file MUST stay usable from both the client and the server, so it MUST NOT import anything
// from `src/lib/server/`. The flight form shows the airline, and the server writes it.

/**
 * The airline every flight in this deployment is flown and sold by, as a two-character IATA code.
 *
 * Changing it is a code change by design (Terry, 2026-12-09: "UA will be fixed for this
 * deployment"). The app MUST NOT read an airline from a request, and the server MUST write this
 * value to both carrier columns of every flight it saves.
 */
export const AIRLINE = 'UA';
