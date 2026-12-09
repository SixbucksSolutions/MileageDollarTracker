// The United Express operating carriers, whose flights the import reads as United's.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - United's activity CSV names some flights by the regional carrier that operated them, such as
//   `OO 1234`, and not by `UA`. Terry decided on 2026-12-09 that a flight of a carrier on this list
//   counts as a flight of the deployment's airline, because United sells and markets it as United
//   Express.
// - The list is committed, and a carrier is added to it by pull request. A carrier on no list MUST
//   still be refused by the import.
// - The flight number is kept exactly as the file gives it. It MUST NOT be translated to a `UA`
//   number, so that the duplicate check compares a later import of the same file like with like.
// - The list belongs to United. It applies only while the deployment's airline is `UA`, so that a
//   deployment for another airline does not read these carriers as its own.
// - This file MUST stay usable from both the client and the server, so it MUST NOT import anything
//   from `src/lib/server/`.
import { AIRLINE } from './deployment.ts';

/** The airline whose regional carriers are listed here. */
export const EXPRESS_AIRLINE = 'UA';

/** The United Express operating carriers, by two-character IATA code. */
export const UNITED_EXPRESS_CARRIERS = [
	{ code: 'OO', name: 'SkyWest Airlines' },
	{ code: 'YV', name: 'Mesa Airlines' },
	{ code: 'YX', name: 'Republic Airways' },
	{ code: 'C5', name: 'CommuteAir' },
	{ code: 'G7', name: 'GoJet Airlines' },
	{ code: 'ZW', name: 'Air Wisconsin' }
] as const;

export type ExpressCarrier = (typeof UNITED_EXPRESS_CARRIERS)[number];

/** How a carrier from the file is read. */
export type CarrierReading =
	/** The carrier is the deployment's airline. */
	| { ok: true; express: null }
	/** The carrier operates flights for the deployment's airline, which counts as that airline. */
	| { ok: true; express: ExpressCarrier }
	/** The carrier is neither, so its flight is refused. */
	| { ok: false };

/**
 * Reads a carrier code, in capitals as the parser returns it, as the deployment's airline, as a
 * United Express carrier, or as neither. `airline` is the deployment's airline, which a test MAY
 * pass to show that the list applies only to `UA`.
 */
export function readCarrier(carrier: string, airline: string = AIRLINE): CarrierReading {
	if (carrier === airline) return { ok: true, express: null };
	if (airline !== EXPRESS_AIRLINE) return { ok: false };
	const express = UNITED_EXPRESS_CARRIERS.find((entry) => entry.code === carrier);
	return express === undefined ? { ok: false } : { ok: true, express };
}
