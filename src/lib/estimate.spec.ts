import { describe, expect, it } from 'vitest';
import { dateOfDay, dayOfYear, daysInYear } from './calendar-date.ts';
import {
	lastTwelveMonths,
	yearEstimate,
	type EstimateActivity,
	type EstimateFlight,
	type EstimateInput
} from './estimate.ts';

// Every row here is fictional: dates far in the future and made-up values. 2096 and 2104 are leap years,
// and 2095 and 2097 to 2101 are common years.

// 2099-10-19 is day 292 of 365, so 73 days, a fifth of the year or 2.4 months, are left after it.
const OCTOBER_19 = '2099-10-19';

function flight(departureDate: string, pqp: number): EstimateFlight {
	return { departureDate, pqp };
}

function activity(
	date: string,
	pqpTenths: number,
	annualRecurring = false,
	description = 'Fictional activity'
): EstimateActivity {
	return { date, description, pqpTenths, annualRecurring };
}

function estimate(input: Partial<EstimateInput>) {
	return yearEstimate({
		today: OCTOBER_19,
		year: 2099,
		currentTenths: 0,
		flights: [],
		activity: [],
		...input
	});
}

describe('yearEstimate: a year in progress', () => {
	it('adds the projected flights and activity to the current total', () => {
		const result = estimate({
			currentTenths: 70_000,
			flights: [flight('2099-02-01', 600), flight('2099-08-02', 400)],
			activity: [activity('2099-03-05', 2000), activity('2099-06-05', 500)]
		});
		// A fifth of 1,000 PQP, and a fifth of 250.
		expect(result).toEqual({
			flights: { pqpTenths: 2000, monthsTenths: 24 },
			activity: { pqpTenths: 500, monthsTenths: 24 },
			yearEndTenths: 72_500
		});
	});

	it('projects flights from a booked flight larger than the rate, and activity from today', () => {
		// 2099-11-30 is day 334, so 31 days are left after it: 365 x 31 / 365, and 1.01 months.
		const result = estimate({
			flights: [flight('2099-05-01', 365), flight('2099-11-30', 9000)],
			activity: [activity('2099-05-01', 3650)]
		});
		expect(result.flights).toEqual({ pqpTenths: 310, monthsTenths: 10 });
		expect(result.activity).toEqual({ pqpTenths: 730, monthsTenths: 24 });
	});

	it('projects no flights beside a large one booked on December 31, and still projects activity', () => {
		const result = estimate({
			currentTenths: 5000,
			// A fifth of 1,000 PQP is less than the 300 booked.
			flights: [flight('2099-05-01', 1000), flight('2099-12-31', 300)],
			activity: [activity('2099-05-01', 1000)]
		});
		expect(result).toEqual({
			flights: null,
			activity: { pqpTenths: 200, monthsTenths: 24 },
			yearEndTenths: 5200
		});
	});

	it('projects nothing on December 31, nor once the year is over', () => {
		for (const today of ['2099-12-31', '2100-03-01']) {
			const result = estimate({
				today,
				currentTenths: 4321,
				flights: [flight('2099-11-01', 5000)],
				activity: [activity('2099-11-01', 50_000)]
			});
			expect(result).toEqual({ flights: null, activity: null, yearEndTenths: 4321 });
		}
	});
});

describe('yearEstimate: a year not begun', () => {
	const rows = {
		flights: [flight('2099-05-01', 1000)],
		activity: [activity('2099-05-01', 3000)]
	};

	it('counts its twelve months and none before its January 1', () => {
		for (const year of [2100, 2101, 2104]) {
			expect(estimate({ ...rows, year, currentTenths: 70 })).toEqual({
				flights: { pqpTenths: 10_000, monthsTenths: 120 },
				activity: { pqpTenths: 3000, monthsTenths: 120 },
				yearEndTenths: 13_070
			});
		}
	});

	it('projects flights from a booked flight larger than the rate, and activity from its January 1', () => {
		// 2100-05-26 is day 146 of 365, which leaves three fifths of the year. The rate gives 400 by then.
		const flights = [...rows.flights, flight('2100-05-26', 500)];
		expect(estimate({ ...rows, year: 2100, currentTenths: 5000, flights })).toEqual({
			flights: { pqpTenths: 6000, monthsTenths: 72 },
			activity: { pqpTenths: 3000, monthsTenths: 120 },
			yearEndTenths: 14_000
		});
	});

	it('projects flights from its January 1 past a smaller one booked', () => {
		const flights = [...rows.flights, flight('2100-05-26', 300)];
		expect(estimate({ ...rows, year: 2100, currentTenths: 3000, flights })).toEqual({
			// The 1,000 of a whole year, less the 300 booked.
			flights: { pqpTenths: 7000, monthsTenths: 120 },
			activity: { pqpTenths: 3000, monthsTenths: 120 },
			yearEndTenths: 13_000
		});
	});

	it('takes no notice of a flight booked in another year', () => {
		const flights = [...rows.flights, flight('2099-12-01', 5000), flight('2101-02-01', 5000)];
		expect(estimate({ ...rows, year: 2100, flights })).toEqual(estimate({ ...rows, year: 2100 }));
	});
});

describe('yearEstimate: a booking never lowers it', () => {
	/** 2099's flight line and estimate with these flights booked, their PQP in the current total too. */
	function booking(flown: EstimateFlight[], booked: EstimateFlight[], today = OCTOBER_19) {
		const flights = [...flown, ...booked];
		const currentTenths = flights.reduce((sum, { pqp }) => sum + pqp * 10, 0);
		const { flights: line, yearEndTenths } = estimate({ today, currentTenths, flights });
		return { line, yearEndTenths };
	}

	// One PQP for each day of the year, so that a candidate projects as many PQP as it has days left.
	const ONE_A_DAY = [flight('2099-05-01', 365)];

	it('keeps the months before a small flight booked late in the year', () => {
		// 6,000 PQP in the last 12 months, and 184 of 365 days left, is 3,024.6 PQP.
		const flown = [flight('2099-03-01', 6000)];
		expect(booking(flown, [], '2099-06-30')).toEqual({
			line: { pqpTenths: 30_240, monthsTenths: 60 },
			yearEndTenths: 90_240
		});
		expect(booking(flown, [flight('2099-12-01', 200)], '2099-06-30')).toEqual({
			line: { pqpTenths: 28_240, monthsTenths: 60 },
			yearEndTenths: 90_240
		});
	});

	it('raises the estimate for a flight larger than the rate gives by its date', () => {
		// 2099-10-29 leaves 63 days, ten fewer than today.
		expect(booking(ONE_A_DAY, [flight('2099-10-29', 40)])).toEqual({
			line: { pqpTenths: 630, monthsTenths: 20 },
			yearEndTenths: 3650 + 400 + 630
		});
	});

	it('chooses between two bookings, today and all the flights, whichever is highest', () => {
		// 2099-10-29 leaves 63 days and 2099-12-11 leaves 20.
		const first = (pqp: number) => flight('2099-10-29', pqp);
		const second = (pqp: number) => flight('2099-12-11', pqp);
		// Today gives 73, the first 5 + 63, and the second 10 + 20.
		expect(booking(ONE_A_DAY, [first(5), second(5)])).toEqual({
			line: { pqpTenths: 630, monthsTenths: 24 },
			yearEndTenths: 3650 + 730
		});
		// Today gives 73, the first 30 + 63, and the second 35 + 20.
		expect(booking(ONE_A_DAY, [first(30), second(5)])).toEqual({
			line: { pqpTenths: 580, monthsTenths: 20 },
			yearEndTenths: 3650 + 930
		});
		// Today gives 73, the first 5 + 63, and the second 65 + 20.
		expect(booking(ONE_A_DAY, [first(5), second(60)])).toEqual({
			line: { pqpTenths: 200, monthsTenths: 6 },
			yearEndTenths: 3650 + 850
		});
		// In any order, and with two flights on one date.
		expect(booking([], [second(5), first(10), ...ONE_A_DAY, first(20)])).toEqual(
			booking(ONE_A_DAY, [first(30), second(5)])
		);
	});

	it('counts the months from the latest of two dates that are level', () => {
		// Today gives 73, and the booked flight 10 + 63.
		expect(booking(ONE_A_DAY, [flight('2099-10-29', 10)])).toEqual({
			line: { pqpTenths: 630, monthsTenths: 20 },
			yearEndTenths: 3650 + 730
		});
		// The first gives 20 + 63, and the second 63 + 20, in whichever order they were booked.
		const level = [flight('2099-10-29', 20), flight('2099-12-11', 43)];
		for (const booked of [level, level.toReversed()]) {
			expect(booking(ONE_A_DAY, booked)).toEqual({
				line: { pqpTenths: 200, monthsTenths: 6 },
				yearEndTenths: 3650 + 830
			});
		}
	});

	it('projects past a flight booked on December 31, up to what it earns', () => {
		const december31 = (pqp: number) => booking(ONE_A_DAY, [flight('2099-12-31', pqp)]);
		expect(december31(0)).toEqual(booking(ONE_A_DAY, []));
		expect(december31(72)).toEqual({
			line: { pqpTenths: 10, monthsTenths: 24 },
			yearEndTenths: 3650 + 730
		});
		expect(december31(73)).toEqual({ line: null, yearEndTenths: 3650 + 730 });
		expect(december31(74)).toEqual({ line: null, yearEndTenths: 3650 + 740 });
	});

	/** A projected amount in tenths, worked out apart from the code under test. */
	function projectedTenths(sumPqp: number, left: number, days: number): number {
		const pqp = (BigInt(sumPqp) * BigInt(left)) / BigInt(days);
		return Math.floor((left * 120) / days) === 0 ? 0 : Number(pqp) * 10;
	}

	it('holds for a flight of any date and PQP added to any year', () => {
		// A fixed sequence, so that a failure repeats.
		let seed = 20_991_217;
		const whole = (below: number) => {
			seed = (seed * 48_271) % 2_147_483_647;
			return seed % below;
		};
		const seen = {
			inProgress: 0,
			notBegun: 0,
			over: 0,
			december31: 0,
			leap: 0,
			higher: 0,
			raised: 0
		};

		for (let round = 0; round < 1500; round += 1) {
			const year = 2096 + whole(9);
			const days = daysInYear(year);
			// Today is in the year, the one before it or, seldom, the one after, and often on December 31.
			const todayYear = year + [0, 0, 0, 0, 0, -1, -1, -1, -2, 1][whole(10)];
			const lastDay = daysInYear(todayYear);
			const today = dateOfDay(todayYear, whole(8) === 0 ? lastDay : 1 + whole(lastDay));
			const { after, through } = lastTwelveMonths(today);
			const left = (date: string) =>
				date < `${year}-01-01` ? days : date > `${year}-12-31` ? 0 : days - dayOfYear(date);
			// Some years fly little, so that a booking is large beside the rate, and some much.
			const largest = [5, 50, 500, 5000][whole(4)];
			const activityTenths = whole(50_000) - 10_000;

			const flights: EstimateFlight[] = [];
			const result = () => {
				const own = flights.filter((each) => each.departureDate.startsWith(String(year)));
				const sum = (some: EstimateFlight[]) => some.reduce((total, { pqp }) => total + pqp, 0);
				const ownTenths = sum(own) * 10;
				const given = yearEstimate({
					today,
					year,
					currentTenths: ownTenths + activityTenths,
					flights,
					activity: []
				});
				expect(given.yearEndTenths).toBe(
					ownTenths + activityTenths + (given.flights?.pqpTenths ?? 0)
				);

				const rate = sum(
					flights.filter(({ departureDate }) => departureDate > after && departureDate <= through)
				);
				// The rule of v1.04: from the later of today and the year's latest flight alone.
				const latest = own.reduce((date, each) => {
					return each.departureDate > date ? each.departureDate : date;
				}, today);
				const before = ownTenths + activityTenths + projectedTenths(rate, left(latest), days);
				expect(given.yearEndTenths).toBeGreaterThanOrEqual(before);
				if (given.yearEndTenths > before) seen.higher += 1;

				// The rule itself, as the card words it: the highest value of the candidates.
				const values = [today, ...own.map((each) => each.departureDate)]
					.filter((date) => date >= today)
					.map((date) => {
						const byThen = own.filter((each) => each.departureDate <= date);
						return sum(byThen) * 10 + projectedTenths(rate, left(date), days);
					});
				expect(given.yearEndTenths).toBe(activityTenths + Math.max(ownTenths, ...values));
				return given.yearEndTenths;
			};

			let was = result();
			for (let added = 0; added < 8; added += 1) {
				// Mostly in the year, and else in one beside it, on any day, before and after today.
				const flightYear = year + [0, 0, 0, 0, -1, -1, -2, 1][whole(8)];
				const lastOfYear = daysInYear(flightYear);
				const day = whole(12) === 0 ? lastOfYear : 1 + whole(lastOfYear);
				const pqp = whole(6) === 0 ? 0 : whole(largest);
				flights.push(flight(dateOfDay(flightYear, day), pqp));
				const is = result();
				expect(is, JSON.stringify({ year, today, flights })).toBeGreaterThanOrEqual(was);
				if (is > was) seen.raised += 1;
				was = is;
			}

			if (todayYear === year) seen.inProgress += 1;
			if (todayYear < year) seen.notBegun += 1;
			if (todayYear > year) seen.over += 1;
			if (today.endsWith('-12-31')) seen.december31 += 1;
			if (days === 366) seen.leap += 1;
		}
		// Every kind of year was tried many times, and so were bookings that the rule of v1.04 lowered.
		for (const [kind, count] of Object.entries(seen)) expect(count, kind).toBeGreaterThan(100);
	});
});

describe('yearEstimate: the last 12 months', () => {
	/** The dates of `dates` that count, each tried alone as a flight and as an activity row. */
	function counted(today: string, dates: string[]): string[] {
		const year = Number(today.slice(0, 4)) + 1;
		return dates.filter((date) => {
			const flights = estimate({ today, year, flights: [flight(date, 100)] }).flights;
			const rows = estimate({ today, year, activity: [activity(date, 1000)] }).activity;
			expect(flights).toEqual(rows);
			return flights !== null;
		});
	}

	it('begin after the same day one year before, and end today', () => {
		expect(
			counted(OCTOBER_19, ['2098-10-18', '2098-10-19', '2098-10-20', OCTOBER_19, '2099-10-20'])
		).toEqual(['2098-10-20', OCTOBER_19]);
	});

	it('begin after February 28 when today is February 29', () => {
		expect(
			counted('2096-02-29', ['2095-02-27', '2095-02-28', '2095-03-01', '2096-02-29', '2096-03-01'])
		).toEqual(['2095-03-01', '2096-02-29']);
	});

	it('hold the February 29 of a leap year just gone', () => {
		expect(counted('2097-02-28', ['2096-02-28', '2096-02-29'])).toEqual(['2096-02-29']);
		expect(counted('2097-03-01', ['2096-02-29', '2096-03-01', '2096-03-02'])).toEqual([
			'2096-03-02'
		]);
	});

	it('give the whole rate however short the history is', () => {
		// One flight a month ago counts as a year's worth, not as a month's.
		expect(estimate({ flights: [flight('2099-09-19', 1000)] }).flights).toEqual({
			pqpTenths: 2000,
			monthsTenths: 24
		});
	});

	it('leave out annual recurring activity', () => {
		const recurring = activity('2099-01-01', 90_000, true);
		expect(
			estimate({ currentTenths: 95_000, activity: [recurring, activity('2099-04-01', 5000)] })
		).toEqual({
			flights: null,
			activity: { pqpTenths: 1000, monthsTenths: 24 },
			yearEndTenths: 96_000
		});
		expect(estimate({ activity: [recurring] }).activity).toBeNull();
	});
});

describe('yearEstimate: Economy Plus', () => {
	const SEAT = 'Economy Plus';
	const SUBSCRIPTION = 'Fictional words, Economy Plus Subscription, and more';
	const described = (description: string, date: string, pqpTenths: number, annual = false) =>
		activity(date, pqpTenths, annual, description);

	// 50 PQP of seats, and 100 of other activity. A fifth of the year is left, so they project 10 and 20.
	const seats = [described(SEAT, '2098-12-01', 200), described(SEAT, '2099-04-01', 300)];
	const other = activity('2099-04-01', 1000);
	const WITH_SEATS = { pqpTenths: 300, monthsTenths: 24 };
	const WITHOUT_SEATS = { pqpTenths: 200, monthsTenths: 24 };

	/** 2099's activity line, unless `input` names another year, with `rows` beside the seats. */
	const lineWith = (rows: EstimateActivity[], input: Partial<EstimateInput> = {}) =>
		estimate({ ...input, activity: [...seats, other, ...rows] }).activity;

	it('keeps seat purchases in the rate of a year without the subscription', () => {
		expect(lineWith([])).toEqual(WITH_SEATS);
	});

	it('leaves them out of a year with it, and changes nothing else of the estimate', () => {
		const input = { currentTenths: 70_000, flights: [flight('2099-02-01', 1000)] };
		const subscription = described(SUBSCRIPTION, '2099-01-05', 700, true);
		expect(estimate({ ...input, activity: [...seats, other, subscription] })).toEqual({
			flights: { pqpTenths: 2000, monthsTenths: 24 },
			activity: WITHOUT_SEATS,
			yearEndTenths: 72_200
		});
	});

	it('counts a subscription on any date of the year, after today included', () => {
		for (const date of ['2099-01-01', OCTOBER_19, '2099-10-20', '2099-12-31']) {
			expect(lineWith([described(SUBSCRIPTION, date, 700, true)]), date).toEqual(WITHOUT_SEATS);
		}
	});

	it('takes no notice of a subscription in another year, the last 12 months among them', () => {
		for (const date of ['2098-10-01', '2098-12-31', '2100-01-01']) {
			expect(lineWith([described(SUBSCRIPTION, date, 700, true)]), date).toEqual(WITH_SEATS);
		}
	});

	it('tells years apart on the same day and the same 12 months', () => {
		// 2100 has all its months left, so each line is the whole sum of the 12 months.
		const rows = [described(SUBSCRIPTION, '2100-01-01', 700, true)];
		expect(lineWith(rows, { year: 2099 })).toEqual(WITH_SEATS);
		expect(lineWith(rows, { year: 2100 })).toEqual({ pqpTenths: 1000, monthsTenths: 120 });
		expect(lineWith(rows, { year: 2101 })).toEqual({ pqpTenths: 1500, monthsTenths: 120 });
	});

	it('needs no annual recurring mark on the subscription, which then stays in the rate itself', () => {
		// A fifth of 100 and of the subscription’s 70 PQP.
		expect(lineWith([described(SUBSCRIPTION, '2099-01-05', 700)])).toEqual({
			pqpTenths: 340,
			monthsTenths: 24
		});
	});

	it.each([
		'Economy Plus Subscription',
		'ECONOMY PLUS SUBSCRIPTION',
		'  economy   plus\tsubscription ',
		'Fictional words: Economy  Plus  Subscription 2099'
	])('reads %j as the subscription', (description) => {
		expect(lineWith([described(description, '2099-01-05', 700, true)])).toEqual(WITHOUT_SEATS);
	});

	it.each(['Economy Plus', 'Subscription', 'Economy Plus yearly subscription', 'EconomyPlus'])(
		'does not read %j as the subscription',
		(description) => {
			expect(lineWith([described(description, '2099-01-05', 700, true)])).toEqual(WITH_SEATS);
		}
	);

	/** The activity line of 2099, with its subscription, from 100 PQP of one description. */
	const lineOf = (description: string) =>
		estimate({
			activity: [
				described(SUBSCRIPTION, '2099-01-05', 700, true),
				described(description, '2099-04-01', 1000)
			]
		}).activity;

	it.each(['Economy Plus', 'economy plus', 'ECONOMY PLUS', '  Economy Plus ', 'Economy \t Plus'])(
		'reads %j as a seat purchase, and gives no line when nothing else is left',
		(description) => {
			expect(lineOf(description)).toBeNull();
		}
	);

	it.each([
		'Day of departure upgrade',
		'Economy Plus refund of a fictional kind',
		'Fictional Economy Plus',
		'EconomyPlus'
	])('keeps %j in the rate', (description) => {
		expect(lineOf(description)).toEqual(WITHOUT_SEATS);
	});
});

describe('lastTwelveMonths', () => {
	it.each([
		// Today, the last day out, the first day in, and the day after today.
		['2099-06-15', '2098-06-15', '2098-06-16', '2099-06-16'],
		['2099-01-01', '2098-01-01', '2098-01-02', '2099-01-02'],
		['2099-12-31', '2098-12-31', '2099-01-01', '2100-01-01'],
		['2096-02-29', '2095-02-28', '2095-03-01', '2096-03-01'],
		['2097-02-28', '2096-02-28', '2096-02-29', '2097-03-01'],
		['2097-03-01', '2096-03-01', '2096-03-02', '2097-03-02']
	])('runs through %s, with %s out, %s in and %s out', (today, out, first, next) => {
		const { after, through } = lastTwelveMonths(today);
		const within = [out, first, today, next].map((date) => date > after && date <= through);
		expect(within).toEqual([false, true, true, false]);
	});
});

describe('yearEstimate: a leap year', () => {
	it('is 366 days long', () => {
		// 2096-02-29 is day 60, so 306 days are left: 366 x 306 / 366, and 10.03 months.
		expect(
			estimate({ today: '2096-02-29', year: 2096, flights: [flight('2096-02-29', 366)] })
		).toEqual({
			flights: { pqpTenths: 3060, monthsTenths: 100 },
			activity: null,
			yearEndTenths: 3060
		});
		expect(estimate({ year: 2104, flights: [flight('2099-05-01', 366)] }).flights).toEqual({
			pqpTenths: 3660,
			monthsTenths: 120
		});
	});
});

describe('yearEstimate: a line with nothing to project', () => {
	it('is null with no history at all, and the estimate is the current total', () => {
		expect(estimate({ currentTenths: 1235 })).toEqual({
			flights: null,
			activity: null,
			yearEndTenths: 1235
		});
	});

	it('is null when a refund makes its sum negative or zero', () => {
		for (const refund of [-900, -500]) {
			const result = estimate({
				currentTenths: -125,
				flights: [flight('2099-05-01', 100)],
				activity: [activity('2099-05-01', 500), activity('2099-06-01', refund)]
			});
			expect(result).toEqual({
				flights: { pqpTenths: 200, monthsTenths: 24 },
				activity: null,
				yearEndTenths: 75
			});
		}
	});

	it('is null when its amount rounds to 0 PQP', () => {
		// A fifth of 4.9 PQP is 0.98, and a fifth of 5 is 1.
		expect(estimate({ activity: [activity('2099-05-01', 49)] }).activity).toBeNull();
		expect(estimate({ activity: [activity('2099-05-01', 50)] }).activity).toEqual({
			pqpTenths: 10,
			monthsTenths: 24
		});
	});

	it('is null when its months round to 0.0, however large its sum', () => {
		const flights = [flight('2099-05-01', 36_500)];
		expect(estimate({ today: '2099-12-28', currentTenths: 5, flights })).toEqual({
			flights: null,
			activity: null,
			yearEndTenths: 5
		});
		expect(estimate({ today: '2099-12-27', flights }).flights).toEqual({
			pqpTenths: 4000,
			monthsTenths: 1
		});
	});
});

describe('yearEstimate: exact arithmetic', () => {
	it('rounds the amount down once, and neither the rate nor the months before it', () => {
		// 100 days are left after 2099-09-22: 1,000 x 100 / 365 = 273.97. A rate rounded to 83 a month
		// would give 272, and months rounded to 3.2 would give 266.
		expect(
			estimate({ today: '2099-09-22', flights: [flight('2099-05-01', 1000)] }).flights
		).toEqual({ pqpTenths: 2730, monthsTenths: 32 });
	});

	it('keeps the tenth of the current total and of the activity sum', () => {
		// 0.6 + 4.4 PQP is 5, a fifth of which is 1.
		const rows = [activity('2099-05-01', 6), activity('2099-06-01', 44)];
		expect(estimate({ currentTenths: 1237, activity: rows }).yearEndTenths).toBe(1247);
	});

	it('is the whole number that unlimited integers give, for any day and sum', () => {
		// A fixed sequence, so that a failure repeats.
		let seed = 20_991_019;
		const whole = (below: number) => {
			seed = (seed * 48_271) % 2_147_483_647;
			return seed % below;
		};
		const largest = Math.floor(Number.MAX_SAFE_INTEGER / 10);
		for (let round = 0; round < 3000; round += 1) {
			const year = 2096 + whole(6);
			const days = daysInYear(year);
			const day = 1 + whole(days);
			const today = dateOfDay(year, day);
			const pqp = round % 3 === 0 ? largest - whole(1000) : whole(20_000);
			const result = estimate({ today, year, flights: [flight(today, pqp)] }).flights;

			const left = BigInt(days - day);
			const amount = (BigInt(pqp) * left) / BigInt(days);
			const months = (left * 120n) / BigInt(days);
			expect(result && [BigInt(result.pqpTenths), BigInt(result.monthsTenths)]).toEqual(
				amount === 0n || months === 0n ? null : [amount * 10n, months]
			);
		}
	});
});

describe('yearEstimate: what it refuses', () => {
	it('refuses a today that is not a real date', () => {
		expect(() => estimate({ today: '2099-02-29', year: 2101 })).toThrow(RangeError);
		expect(() => estimate({ today: '2099-3-14', year: 2101 })).toThrow(RangeError);
	});

	it('refuses a PQP that is not a whole number', () => {
		expect(() => estimate({ flights: [flight('2099-05-01', 100.5)] })).toThrow(RangeError);
		const booked = [flight('2099-05-01', 100), flight('2099-12-01', 0.5)];
		expect(() => estimate({ flights: booked })).toThrow(RangeError);
		expect(() => estimate({ activity: [activity('2099-05-01', 12.5)] })).toThrow(RangeError);
	});
});
