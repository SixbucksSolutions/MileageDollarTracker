// How a year's report is put into words on the years page.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - Every function here is pure, and takes a `YearReport` from `year-standing.ts` or a part of one.
//   Every PQP in a report is in whole tenths, and this file MUST show it with `formatPqp`, which
//   uses integer arithmetic only, never a float, so that a sum stays exact.
// - The wording is fixed here, and not in the page, so that a test can check it without a DOM:
//   - A threshold's margin reads `N over`, `exactly met` or `short by N`, where N is the distance
//     from the threshold, never negative.
//   - A tier reads `met by PQP alone`, `met by PQP and PQF` or `not met`. When both paths are met
//     it is `PQP alone`, as `year-standing.ts` decides.
//   - The headline standing counts booked flights, as Terry counts them. A year that has a booked
//     flight says how much of its PQP and PQF and how many of its United-operated flights are
//     booked, and gives the standing on flown flights alone as one more line.
// - This file MUST stay usable from both the client and the server, so it MUST NOT import anything
//   from `src/lib/server/`, and it MUST NOT import `airports.ts`.
import { formatPqp } from './activity-display.ts';
import type { CountMargin, PqpMargin, TierStanding, YearReport } from './year-standing.ts';

/** A count with thousands separators: `1,200`. */
export function formatCount(count: number): string {
	if (!Number.isSafeInteger(count)) throw new RangeError('The count is not a safe integer.');
	return `${count < 0 ? '-' : ''}${String(Math.abs(count)).replace(/\B(?=(\d{3})+$)/g, ',')}`;
}

/** How far a margin is from its threshold, in words, given its distance already formatted. */
function marginWords(difference: number, distance: string): string {
	if (difference > 0) return `${distance} over`;
	if (difference === 0) return 'exactly met';
	return `short by ${distance}`;
}

/** A PQP threshold's margin: `1,234.5 over`, `exactly met` or `short by 800`. */
export function pqpMarginText(margin: PqpMargin): string {
	return marginWords(margin.differenceTenths, formatPqp(Math.abs(margin.differenceTenths)));
}

/** A count threshold's margin: `3 over`, `exactly met` or `short by 1`. */
export function countMarginText(margin: CountMargin): string {
	return marginWords(margin.difference, formatCount(Math.abs(margin.difference)));
}

/** A tier's verdict: `Silver: met by PQP alone`, `Silver: met by PQP and PQF` or `Silver: not met`. */
export function tierHeadline(tier: TierStanding): string {
	if (tier.path === 'pqp') return `${tier.name}: met by PQP alone`;
	if (tier.path === 'combined') return `${tier.name}: met by PQP and PQF`;
	return `${tier.name}: not met`;
}

/**
 * The lines under a tier's verdict, one for each path and one for the United-operated flights, each
 * with its threshold and how far the year is from it. The line for the combined path is left out
 * when the year has none.
 */
export function tierLines(tier: TierStanding): string[] {
	const lines = [
		`PQP alone: ${formatPqp(tier.pqp.requiredTenths)} needed, ${pqpMarginText(tier.pqp)}`
	];
	if (tier.combined) {
		lines.push(
			`PQP with PQF: ${formatPqp(tier.combined.pqp.requiredTenths)} PQP, ` +
				`${pqpMarginText(tier.combined.pqp)}; ${formatCount(tier.combined.pqf.required)} PQF, ` +
				countMarginText(tier.combined.pqf)
		);
	}
	lines.push(
		`United-operated flights: ${formatCount(tier.unitedFlights.required)} needed, ` +
			countMarginText(tier.unitedFlights)
	);
	return lines;
}

/** One row of a year's totals. */
export interface TotalRow {
	label: string;
	value: string;
}

/** The heading of a year: `2026 activity, for 2027 status`, or `2099 activity` without thresholds. */
export function yearHeading(report: YearReport): string {
	return report.thresholds
		? `${report.year} activity, for ${report.thresholds.statusYear} status`
		: `${report.year} activity`;
}

/** True when the year has a flight dated after the day the report counted as today. */
export function hasBookedFlights(report: YearReport): boolean {
	return report.totals.booked.flights > 0;
}

/** True when any of the year's tiers has a combined path, so that its PQF counts toward status. */
export function hasCombinedPath(report: YearReport): boolean {
	return report.tiers.some((tier) => tier.combined !== null);
}

/**
 * The year's totals as label and value rows: PQP from flights, from activity and in all, PQF where
 * the year has a combined path, and United-operated flights. When the year has booked flights, the
 * flight rows say how much of each is booked.
 */
export function totalRows(report: YearReport): TotalRow[] {
	const { totals } = report;
	const hasBooked = hasBookedFlights(report);
	const withBooked = (value: string, booked: string, verb: 'is' | 'are') =>
		hasBooked ? `${value}, of which ${booked} ${verb} booked` : value;

	const rows: TotalRow[] = [
		{
			label: 'PQP from flights',
			value: withBooked(
				formatPqp(totals.flights.pqpTenths),
				formatPqp(totals.booked.pqpTenths),
				'is'
			)
		},
		{ label: 'PQP from activity', value: formatPqp(totals.activity.pqpTenths) },
		{ label: 'PQP in all', value: formatPqp(totals.all.pqpTenths) }
	];
	if (hasCombinedPath(report)) {
		rows.push({
			label: 'PQF',
			value: withBooked(formatCount(totals.all.pqf), formatCount(totals.booked.pqf), 'is')
		});
	}
	rows.push({
		label: 'United-operated flights',
		value: withBooked(
			formatCount(totals.all.unitedFlights),
			formatCount(totals.booked.unitedFlights),
			'are'
		)
	});
	return rows;
}

/**
 * A tier's standing on flown flights and activity alone, in a line's words: `Silver met by PQP
 * alone`, or `Silver not met`, with what it is short of on the PQP-alone path and in
 * United-operated flights.
 */
function flownTierText(tier: TierStanding): string {
	if (tier.path === 'pqp') return `${tier.name} met by PQP alone`;
	if (tier.path === 'combined') return `${tier.name} met by PQP and PQF`;
	const reasons: string[] = [];
	if (!tier.pqp.met) reasons.push(`PQP alone ${pqpMarginText(tier.pqp)}`);
	if (!tier.unitedFlights.met) {
		reasons.push(`United-operated flights ${countMarginText(tier.unitedFlights)}`);
	}
	return `${tier.name} not met (${reasons.join(', ')})`;
}

/**
 * The secondary line of a year with booked flights: its standing on flown flights and activity
 * alone, such as `Flown flights alone, 4,100 PQP: Silver not met (PQP alone short by 1,900); Gold
 * not met (PQP alone short by 3,900)`. It is null for a year with no booked flight, and for one
 * with no thresholds, which has no standing.
 */
export function flownLine(report: YearReport): string | null {
	if (!hasBookedFlights(report) || report.flownTiers.length === 0) return null;
	return (
		`Flown flights alone, ${formatPqp(report.totals.flownAndActivity.pqpTenths)} PQP: ` +
		report.flownTiers.map(flownTierText).join('; ')
	);
}

/** The line that says which day counted as today, so that the split into booked is understood. */
export function asOfText(asOf: string): string {
	return (
		`Booked: flights dated after ${asOf}, which is today in UTC. ` +
		'Booked flights count in every total and standing below.'
	);
}
