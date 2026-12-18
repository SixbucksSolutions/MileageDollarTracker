// A flight's flown miles, worked out from its two airports, for the client and the Worker alike.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// Flown miles MUST be the great-circle distance between the origin and the destination, worked out
// for every flight in place of a typed value (Terry, 2026-12-18, Q3 on #86). The distance MUST be the
// haversine on a sphere of the mean Earth radius, 3,958.8 statute miles, rounded to the nearest whole
// mile. An airport the table has no coordinates for MUST give null, never zero.
//
// This module imports only `./airports.ts`, which brings the bundled airport table with it, and MUST
// NOT import anything from `src/lib/server/`, so that both sides MAY import it.
import { airportByCode } from './airports.ts';

/** The mean Earth radius in statute miles. */
export const EARTH_RADIUS_MILES = 3958.8;

/** The haversine distance in miles between two points given in degrees, not rounded. */
function haversineMiles(lat1: number, lon1: number, lat2: number, lon2: number): number {
	const toRadians = Math.PI / 180;
	const phi1 = lat1 * toRadians;
	const phi2 = lat2 * toRadians;
	const dPhi = (lat2 - lat1) * toRadians;
	const dLambda = (lon2 - lon1) * toRadians;
	const h = Math.sin(dPhi / 2) ** 2 + Math.cos(phi1) * Math.cos(phi2) * Math.sin(dLambda / 2) ** 2;
	// Clamped, because rounding can push h a hair past 1 for opposite points.
	return 2 * EARTH_RADIUS_MILES * Math.asin(Math.sqrt(Math.min(1, h)));
}

/**
 * The great-circle miles between two airports, to the nearest whole mile, or null when either code
 * is not in the table. The match is exact, as in `airportByCode`. The same airport twice gives 0,
 * which is a true distance and not a missing one; a caller that treats 0 as a flight with no length
 * decides that itself. The distance is the same in both directions.
 */
export function flownMiles(origin: unknown, destination: unknown): number | null {
	const from = airportByCode(origin);
	const to = airportByCode(destination);
	if (!from || !to) return null;
	return Math.round(haversineMiles(from.latitude, from.longitude, to.latitude, to.longitude));
}

/** The flown miles of anything with an origin and a destination, such as a flight. */
export function flownMilesOf(flight: {
	readonly origin: unknown;
	readonly destination: unknown;
}): number | null {
	return flownMiles(flight.origin, flight.destination);
}
