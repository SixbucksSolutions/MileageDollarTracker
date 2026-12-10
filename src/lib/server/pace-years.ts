// The years the pace page shows, read from the database.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - It reads the year reports with `listYearReports` in `years.ts`, as the years page does, and
//   MUST NOT query the database itself or write. It keeps the reports that have a pace and puts
//   the earliest year first, as `pacedYears` in `src/lib/pace-display.ts` says.
// - Every report stays whole, so that the page shows the pace's values as the report gives them.
//   A caller, such as a test, MAY pass its own thresholds and today, as `listYearReports` takes
//   them.
import { pacedYears } from '#lib/pace-display.ts';
import type { YearReport } from '#lib/year-standing.ts';
import { listYearReports, type YearsOptions } from './years.ts';

/** The reports of the years that have a pace, earliest first. Throws when the database fails. */
export async function listPacedYears(
	db: D1Database,
	options: YearsOptions = {}
): Promise<YearReport[]> {
	return pacedYears(await listYearReports(db, options));
}
