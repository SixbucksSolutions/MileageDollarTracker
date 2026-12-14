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

/**
 * The heading of a year, which `/pace` and `/years` share: `2028 Status (2027 Activity)`, the status
 * year first, or `2099 Activity` for a year without thresholds (Terry, 2026-12-14: "it reads a bit
 * cleaner").
 */
export function yearHeading(report: YearReport): string {
	return report.thresholds
		? `${report.thresholds.statusYear} Status (${report.year} Activity)`
		: `${report.year} Activity`;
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
 * flight rows say how much of each is booked. A PQP amount is `is booked`, and a count is `is
 * booked` for one and `are booked` for any other number.
 */
export function totalRows(report: YearReport): TotalRow[] {
	const { totals } = report;
	const hasBooked = hasBookedFlights(report);
	const amountBooked = (value: string, booked: string) =>
		hasBooked ? `${value}, of which ${booked} is booked` : value;
	const countBooked = (value: number, booked: number) =>
		hasBooked
			? `${formatCount(value)}, of which ${formatCount(booked)} ${booked === 1 ? 'is' : 'are'} booked`
			: formatCount(value);

	const rows: TotalRow[] = [
		{
			label: 'PQP from flights',
			value: amountBooked(formatPqp(totals.flights.pqpTenths), formatPqp(totals.booked.pqpTenths))
		},
		{ label: 'PQP from activity', value: formatPqp(totals.activity.pqpTenths) },
		{ label: 'PQP in all', value: formatPqp(totals.all.pqpTenths) }
	];
	if (hasCombinedPath(report)) {
		rows.push({ label: 'PQF', value: countBooked(totals.all.pqf, totals.booked.pqf) });
	}
	rows.push({
		label: 'United-operated flights',
		value: countBooked(totals.all.unitedFlights, totals.booked.unitedFlights)
	});
	return rows;
}

/**
 * A tier's standing without the booked flights, in a line's words: `Silver: met by PQP alone`, or
 * `Silver: not met` with what it is short of. The PQP-alone path's shortfall comes first, then the
 * combined path's PQP and PQF when the year has one and it is not met either, then the
 * United-operated flights. A tier whose PQP is met and whose flights are short says only the flights.
 */
function flownTierText(tier: TierStanding): string {
	if (tier.path === 'pqp') return `${tier.name}: met by PQP alone`;
	if (tier.path === 'combined') return `${tier.name}: met by PQP and PQF`;
	const reasons: string[] = [];
	if (!tier.pqp.met) {
		reasons.push(`PQP alone ${pqpMarginText(tier.pqp)}`);
		if (tier.combined && !(tier.combined.pqp.met && tier.combined.pqf.met)) {
			const parts: string[] = [];
			if (!tier.combined.pqp.met) parts.push(`PQP ${pqpMarginText(tier.combined.pqp)}`);
			if (!tier.combined.pqf.met) parts.push(`PQF ${countMarginText(tier.combined.pqf)}`);
			reasons.push(`PQP with PQF: ${parts.join(', ')}`);
		}
	}
	if (!tier.unitedFlights.met) {
		reasons.push(`United-operated flights ${countMarginText(tier.unitedFlights)}`);
	}
	return `${tier.name}: not met (${reasons.join('; ')})`;
}

/** The standing of a year without its booked flights, as a heading and one line for each tier. */
export interface FlownSection {
	/** `Without booked flights: 812.5 PQP`, the PQP of the flown flights and the activity. */
	heading: string;
	lines: string[];
}

/**
 * The secondary standing of a year with booked flights: the standing on flown flights and activity
 * alone. It is null for a year with no booked flight, and for one with no thresholds, which has no
 * standing.
 */
export function flownSection(report: YearReport): FlownSection | null {
	if (!hasBookedFlights(report) || report.flownTiers.length === 0) return null;
	return {
		heading: `Without booked flights: ${formatPqp(report.totals.flownAndActivity.pqpTenths)} PQP`,
		lines: report.flownTiers.map(flownTierText)
	};
}

/** The line that says which day counted as today, so that the split into booked is understood. */
export function asOfText(asOf: string): string {
	return (
		`Booked: flights dated after ${asOf}, which is today in UTC. ` +
		'Booked flights count in every total and standing below, except under the heading ' +
		'that says without them.'
	);
}
