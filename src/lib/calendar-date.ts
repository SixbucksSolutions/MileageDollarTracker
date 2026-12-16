// Calendar dates written as `YYYY-MM-DD`, and the days of a year, shared by the flight rules, the PQP
// activity rules, the pace and the estimate.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// This file MUST stay usable from both the client and the server, and MUST NOT import anything, so
// that a module that needs only a date check does not load the airport table.

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The year, month and day of a date written as `YYYY-MM-DD`. It throws on any other text. */
export function dateParts(date: string): [number, number, number] {
	const match = DATE.exec(date);
	if (!match)
		throw new RangeError(`The date ${JSON.stringify(date)} is not written as YYYY-MM-DD.`);
	return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function isLeap(year: number): boolean {
	return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

function monthLengths(year: number): number[] {
	return [31, isLeap(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
}

/** The days in `year`: 365, or 366 in a leap year. */
export function daysInYear(year: number): number {
	return isLeap(year) ? 366 : 365;
}

/** The day of the year of a `YYYY-MM-DD` date, January 1 being day 1. */
export function dayOfYear(date: string): number {
	const [year, month, day] = dateParts(date);
	const lengths = monthLengths(year);
	if (month < 1 || month > 12 || day < 1 || day > lengths[month - 1]) {
		throw new RangeError(`The date ${JSON.stringify(date)} is not a real date.`);
	}
	let days = day;
	for (let index = 0; index < month - 1; index += 1) days += lengths[index];
	return days;
}

/** The `YYYY-MM-DD` date of day `day` of `year`, January 1 being day 1. */
export function dateOfDay(year: number, day: number): string {
	if (!Number.isSafeInteger(day) || day < 1 || day > daysInYear(year)) {
		throw new RangeError(`${year} has no day ${day}.`);
	}
	const lengths = monthLengths(year);
	let month = 0;
	let rest = day;
	while (rest > lengths[month]) {
		rest -= lengths[month];
		month += 1;
	}
	const two = (value: number) => String(value).padStart(2, '0');
	return `${String(year).padStart(4, '0')}-${two(month + 1)}-${two(rest)}`;
}

/** True for a real calendar date written as `YYYY-MM-DD` with a four-digit year from 1000 on. */
export function isRealDate(date: string): boolean {
	const match = DATE.exec(date);
	if (!match) return false;
	const year = Number(match[1]);
	const month = Number(match[2]);
	const day = Number(match[3]);
	if (year < 1000 || month < 1 || month > 12 || day < 1) return false;
	return day <= monthLengths(year)[month - 1];
}
