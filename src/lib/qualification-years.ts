// Each qualification year's Silver and Gold thresholds, read from `qualification-years.json`.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - The thresholds live in `qualification-years.json`, committed beside this file, and not in the
//   code or the database (Terry, 2026-12-10: a config file "easy to update later"). A threshold
//   MUST NOT be written in code. Changing a value is a pull request that edits the JSON file only.
// - The tiers are `TIERS`, Silver then Gold, and nowhere else. Adding a tier, such as Platinum, MUST
//   take only a new entry in `TIERS` and that tier's thresholds for every year in the file.
// - The file is checked when this module is imported, and an import of a bad file throws an error
//   that names the year and the field. `vite.config.ts` imports this module, so a bad file fails
//   `npm run dev`, `npm test` and `npm run build`. `validateQualificationYears` is exported so that
//   tests can feed it bad input.
// - This file MUST stay usable from both the client and the server, so it MUST NOT import anything
//   from `src/lib/server/`.
//
// The file is one JSON object, `{ "years": [ ... ] }`, with one entry per activity year:
//
//   {
//     "activityYear": 2099,        The calendar year whose flights and activity count.
//     "statusYear": 2100,          The year the status is held: the activity year plus one.
//     "source": "https://...",     United's page that the values were taken from.
//     "checked": "2099-01-01",     The date the values were last checked against that page.
//     "tiers": {
//       "silver": {
//         "pqp": 1000,             The PQP that earns the tier on its own.
//         "combined": {            Optional: a lower PQP with a PQF minimum (2026 and earlier).
//           "pqp": 800,
//           "pqf": 10
//         },
//         "unitedFlights": 2       The flights operated by United or United Express needed on
//       },                         either path.
//       "gold": { ... }
//     }
//   }
//
// Every tier in `TIERS` MUST be given for every year, every value is a whole number of zero or more,
// and PQP thresholds are whole PQP. A year with no combined path leaves `combined` out, and a
// combined path's PQP MUST be below the tier's PQP alone. The values above are fictional.
import file from './qualification-years.json' with { type: 'json' };

/** The status tiers the app tracks, lowest first. */
export const TIERS = [
	{ id: 'silver', name: 'Silver' },
	{ id: 'gold', name: 'Gold' }
] as const;

export type Tier = (typeof TIERS)[number];
export type TierId = Tier['id'];

/** One tier's thresholds for one activity year. */
export interface TierThresholds {
	/** The PQP, whole, that earns the tier on its own. */
	pqp: number;
	/** A lower PQP with a PQF minimum that earns the tier too, or null when the year has none. */
	combined: { pqp: number; pqf: number } | null;
	/** The flights operated by United or United Express that either path needs. */
	unitedFlights: number;
}

/** One activity year's entry in the file, once checked. */
export interface QualificationYear {
	activityYear: number;
	statusYear: number;
	/** United's page the values were taken from, an `https:` URL. */
	source: string;
	/** The date, `YYYY-MM-DD`, the values were last checked against the source. */
	checked: string;
	/** Every tier of `TIERS`, by id. */
	tiers: Record<TierId, TierThresholds>;
}

export type QualificationYearsCheck =
	{ ok: true; years: QualificationYear[] } | { ok: false; errors: string[] };

const YEAR_FIELDS = ['activityYear', 'statusYear', 'source', 'checked', 'tiers'];
const TIER_FIELDS = ['pqp', 'combined', 'unitedFlights'];
const COMBINED_FIELDS = ['pqp', 'pqf'];

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isRealDate(date: string): boolean {
	const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
	if (!match) return false;
	const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
	const parsed = new Date(Date.UTC(year, month - 1, day));
	return (
		parsed.getUTCFullYear() === year &&
		parsed.getUTCMonth() === month - 1 &&
		parsed.getUTCDate() === day
	);
}

function isHttpsUrl(value: string): boolean {
	try {
		return new URL(value).protocol === 'https:';
	} catch {
		return false;
	}
}

/**
 * Checks the parsed contents of `qualification-years.json`. It returns the years sorted by activity
 * year, or every refusal it found, each naming the year, or the entry's position when the year
 * cannot be read, and the field.
 */
export function validateQualificationYears(data: unknown): QualificationYearsCheck {
	const errors: string[] = [];

	if (!isObject(data)) return { ok: false, errors: ['The file is not a JSON object.'] };
	for (const key of Object.keys(data)) {
		if (key !== 'years') errors.push(`The field ${key} is not known.`);
	}
	if (!Array.isArray(data.years)) {
		return { ok: false, errors: [...errors, 'The field years is missing or not a list.'] };
	}

	const years: QualificationYear[] = [];
	const seen = new Set<number>();

	data.years.forEach((entry: unknown, index: number) => {
		if (!isObject(entry)) {
			errors.push(`Entry ${index + 1} is not a JSON object.`);
			return;
		}

		const activityYear = entry.activityYear;
		const yearKnown =
			typeof activityYear === 'number' &&
			Number.isInteger(activityYear) &&
			activityYear >= 1000 &&
			activityYear <= 9998;
		const where = yearKnown ? `Year ${activityYear}` : `Entry ${index + 1}`;
		const fail = (message: string) => errors.push(`${where}: ${message}`);
		const failures = errors.length;

		if (!yearKnown) {
			fail(
				activityYear === undefined
					? 'activityYear is missing.'
					: 'activityYear is not a whole year from 1000 to 9998.'
			);
		} else if (seen.has(activityYear)) {
			fail('activityYear appears more than once.');
		} else {
			seen.add(activityYear);
		}

		for (const key of Object.keys(entry)) {
			if (!YEAR_FIELDS.includes(key)) fail(`the field ${key} is not known.`);
		}

		if (entry.statusYear === undefined) fail('statusYear is missing.');
		else if (yearKnown && entry.statusYear !== activityYear + 1) {
			fail(`statusYear is not ${activityYear + 1}, the year after the activity year.`);
		} else if (!yearKnown && typeof entry.statusYear !== 'number') {
			fail('statusYear is not a year.');
		}

		if (entry.source === undefined || entry.source === '') fail('source is missing.');
		else if (typeof entry.source !== 'string' || !isHttpsUrl(entry.source)) {
			fail('source is not an https URL.');
		}

		if (entry.checked === undefined) fail('checked is missing.');
		else if (typeof entry.checked !== 'string' || !isRealDate(entry.checked)) {
			fail('checked is not a real date written as YYYY-MM-DD.');
		}

		const tiers: Partial<Record<TierId, TierThresholds>> = {};
		if (entry.tiers === undefined) fail('tiers is missing.');
		else if (!isObject(entry.tiers)) fail('tiers is not a JSON object.');
		else {
			const given = entry.tiers;
			for (const key of Object.keys(given)) {
				if (!TIERS.some((tier) => tier.id === key)) {
					fail(`tiers.${key} is not a tier; the tiers are ${TIERS.map((t) => t.id).join(', ')}.`);
				}
			}
			for (const { id } of TIERS) {
				const thresholds = checkTier(given[id], `tiers.${id}`, fail);
				if (thresholds) tiers[id] = thresholds;
			}
		}

		if (errors.length === failures && yearKnown) {
			years.push({
				activityYear,
				statusYear: activityYear + 1,
				source: entry.source as string,
				checked: entry.checked as string,
				tiers: tiers as Record<TierId, TierThresholds>
			});
		}
	});

	if (errors.length > 0) return { ok: false, errors };
	years.sort((a, b) => a.activityYear - b.activityYear);
	return { ok: true, years };
}

// A threshold: a whole number of zero or more that a JavaScript number holds exactly.
function checkThreshold(
	value: unknown,
	field: string,
	fail: (message: string) => void
): number | null {
	if (value === undefined || value === null) {
		fail(`${field} is missing.`);
		return null;
	}
	if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
		fail(`${field} is not a whole number.`);
		return null;
	}
	if (value < 0) {
		fail(`${field} is negative.`);
		return null;
	}
	return value + 0;
}

function checkTier(
	value: unknown,
	field: string,
	fail: (message: string) => void
): TierThresholds | null {
	if (value === undefined) {
		fail(`${field} is missing.`);
		return null;
	}
	if (!isObject(value)) {
		fail(`${field} is not a JSON object.`);
		return null;
	}
	for (const key of Object.keys(value)) {
		if (!TIER_FIELDS.includes(key)) fail(`the field ${field}.${key} is not known.`);
	}

	const pqp = checkThreshold(value.pqp, `${field}.pqp`, fail);
	const unitedFlights = checkThreshold(value.unitedFlights, `${field}.unitedFlights`, fail);

	let combined: TierThresholds['combined'] = null;
	let combinedOk = true;
	if (value.combined !== undefined) {
		if (!isObject(value.combined)) {
			fail(`${field}.combined is not a JSON object; leave it out when the year has none.`);
			combinedOk = false;
		} else {
			for (const key of Object.keys(value.combined)) {
				if (!COMBINED_FIELDS.includes(key))
					fail(`the field ${field}.combined.${key} is not known.`);
			}
			const combinedPqp = checkThreshold(value.combined.pqp, `${field}.combined.pqp`, fail);
			const combinedPqf = checkThreshold(value.combined.pqf, `${field}.combined.pqf`, fail);
			if (combinedPqp === null || combinedPqf === null) combinedOk = false;
			else if (pqp !== null && combinedPqp >= pqp) {
				fail(`${field}.combined.pqp is not below ${field}.pqp.`);
				combinedOk = false;
			} else combined = { pqp: combinedPqp, pqf: combinedPqf };
		}
	}

	if (pqp === null || unitedFlights === null || !combinedOk) return null;
	return { pqp, combined, unitedFlights };
}

/** Checks the file's contents and returns its years, or throws an error listing every refusal. */
export function loadQualificationYears(data: unknown): QualificationYear[] {
	const check = validateQualificationYears(data);
	if (!check.ok) {
		throw new Error(
			`src/lib/qualification-years.json is not valid:\n${check.errors.map((e) => `- ${e}`).join('\n')}`
		);
	}
	return check.years;
}

/** Every year in `qualification-years.json`, sorted by activity year, checked on import. */
export const QUALIFICATION_YEARS: readonly QualificationYear[] = loadQualificationYears(file);

/** The entry for an activity year, or null when the file has none. */
export function qualificationYear(
	activityYear: number,
	years: readonly QualificationYear[] = QUALIFICATION_YEARS
): QualificationYear | null {
	return years.find((year) => year.activityYear === activityYear) ?? null;
}
