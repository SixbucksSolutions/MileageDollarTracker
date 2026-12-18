// A PQP activity row as the JSON API sends it.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// The shape is the contract of API version `2026-12-11`, which every later date to `2026-12-20` keeps
// (see `src/lib/api.ts`): a field MUST NOT be renamed, removed or given another type under the
// served date, and a new optional field MAY be added to it. The fields are listed here by
// name, so that a field added to the stored `PqpActivity` does not reach the API unseen.
//
// - `id` is the row's lower-case UUIDv4.
// - `activityDate` is the date United posted the activity, `YYYY-MM-DD`.
// - `description` is the activity as it was saved, trimmed.
// - `pqp` is a JSON number of PQP with at most one decimal place, such as 12.5, converted from the
//   stored tenths by `pqpFromTenths`. It is never 0 and MAY be negative. A caller that adds PQP
//   SHOULD add tenths, as `pqp-activity-rules.ts` says, and not add these numbers as floats.
// - `pqf` is the JSON number 0 or 1, the form a body sends it in, and not a boolean as a flight's is.
// - `annualRecurring` is a JSON boolean, true for PQP that comes once a year. It was added under
//   `2026-12-14` (card #149), because a new field breaks no caller.
import { pqpFromTenths } from '#lib/pqp-activity-rules.ts';
import type { PqpActivity } from './pqp-activity.ts';

/** The JSON of one PQP activity row. */
export function pqpActivityJson(activity: PqpActivity) {
	return {
		id: activity.id,
		activityDate: activity.activityDate,
		description: activity.description,
		pqp: pqpFromTenths(activity.pqpTenths),
		pqf: activity.pqf ? 1 : 0,
		annualRecurring: activity.annualRecurring
	};
}
