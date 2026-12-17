import { describe, expect, it } from 'vitest';
import { CABINS, type Cabin } from './flight-format.ts';
import { flightTrips, typicalTrips, type TripFlight } from './trips.ts';

// Every row here is fictional: dates far in the future, made-up routes and made-up values. Home is
// `NRT` unless a test says otherwise.

const TODAY = '2099-10-19';

/** A flight from its route, such as `NRT-CDG`. */
function flight(
	departureDate: string,
	route: string,
	pqp = 100,
	cabin: Cabin | null = 'first'
): TripFlight {
	const [origin, destination] = route.split('-');
	return { departureDate, origin, destination, cabin, pqp };
}

/** The flights of one date, in the order of the routes. */
function day(departureDate: string, ...routes: string[]): TripFlight[] {
	return routes.map((route) => flight(departureDate, route));
}

const routeOf = ({ origin, destination }: TripFlight) => `${origin}-${destination}`;

/** The routes of each trip, such as `NRT-CDG CDG-NRT`. */
function routes(flights: readonly TripFlight[]): string[] {
	return flightTrips(flights).map((trip) => trip.map(routeOf).join(' '));
}

/**
 * Four trips long before the rest, which make NRT home whatever a test adds, and end there. They have
 * no PQP and no cabin, so that they take no part in a typical PQP.
 */
const HOME_IS_NRT = ['MEL', 'SYD', 'GRU', 'JNB'].flatMap((airport, index) => [
	flight(`2090-0${index + 1}-01`, `NRT-${airport}`, 0, null),
	flight(`2090-0${index + 1}-05`, `${airport}-NRT`, 0, null)
]);

/** The typical trips as of `TODAY`, with NRT as home. */
function typicalFromHome(...flights: TripFlight[]) {
	return typicalTrips(TODAY, [...HOME_IS_NRT, ...flights]);
}

/** The routes of the trips of `flights`, after the trips that make NRT home. */
function routesFromHome(...flights: TripFlight[]): string[] {
	return routes([...HOME_IS_NRT, ...flights]).slice(4);
}

/** As `routesFromHome`, after a trip that reached JNB and came back on another airline. */
function routesAfterAbroad(...flights: TripFlight[]): string[] {
	const [first, ...others] = routesFromHome(flight('2099-01-01', 'NRT-JNB'), ...flights);
	expect(first.startsWith('NRT-JNB')).toBe(true);
	return [first, ...others];
}

/** A small deterministic random number generator, so that a failure can be repeated. */
function generator(seed: number): (below: number) => number {
	let state = seed;
	return (below) => {
		state = (state * 48_271) % 2_147_483_647;
		return state % below;
	};
}

function shuffled<T>(whole: (below: number) => number, values: readonly T[]): T[] {
	const result = [...values];
	for (let index = result.length - 1; index > 0; index -= 1) {
		const other = whole(index + 1);
		[result[index], result[other]] = [result[other], result[index]];
	}
	return result;
}

function permutations<T>(values: readonly T[]): T[][] {
	if (values.length === 0) return [[]];
	return values.flatMap((value, index) =>
		permutations(values.toSpliced(index, 1)).map((rest) => [value, ...rest])
	);
}

describe('flightTrips: home to home', () => {
	it('is empty for no flights', () => {
		expect(flightTrips([])).toEqual([]);
	});

	it('keeps connections in one trip, over several dates and on one', () => {
		expect(
			routesFromHome(
				...day('2099-03-01', 'CDG-GRU', 'NRT-CDG'),
				flight('2099-03-09', 'GRU-SYD'),
				...day('2099-03-12', 'SYD-CDG', 'CDG-NRT')
			)
		).toEqual(['NRT-CDG CDG-GRU GRU-SYD SYD-CDG CDG-NRT']);
	});

	it('tells two trips to one place apart', () => {
		expect(
			routesFromHome(
				flight('2099-03-01', 'NRT-CDG'),
				flight('2099-03-05', 'CDG-NRT'),
				flight('2099-03-06', 'NRT-CDG'),
				flight('2099-03-10', 'CDG-NRT')
			)
		).toEqual(['NRT-CDG CDG-NRT', 'NRT-CDG CDG-NRT']);
	});

	it('ends a trip with no way back when the next flight leaves home, however soon', () => {
		expect(
			routesFromHome(
				flight('2099-03-01', 'NRT-CDG'),
				flight('2099-03-04', 'NRT-SYD'),
				flight('2099-03-08', 'SYD-NRT')
			)
		).toEqual(['NRT-CDG', 'NRT-SYD SYD-NRT']);
	});

	it('starts a trip with no way out after a flight that reached home', () => {
		expect(
			routesFromHome(
				flight('2099-03-01', 'NRT-CDG'),
				flight('2099-03-04', 'CDG-NRT'),
				flight('2099-03-08', 'SYD-GRU'),
				flight('2099-03-09', 'GRU-NRT')
			)
		).toEqual(['NRT-CDG CDG-NRT', 'SYD-GRU GRU-NRT']);
	});

	it('starts with a trip with no way out when the history does', () => {
		expect(routes([flight('2089-12-30', 'GRU-NRT'), ...HOME_IS_NRT])[0]).toBe('GRU-NRT');
	});

	it('keeps a same-day return from home whole', () => {
		expect(routesFromHome(...day('2099-03-01', 'CDG-NRT', 'NRT-CDG'))).toEqual(['NRT-CDG CDG-NRT']);
		// Also after a trip that did not come back, where the loop could start at either end.
		expect(routesAfterAbroad(...day('2099-01-05', 'CDG-NRT', 'NRT-CDG'))).toEqual([
			'NRT-JNB',
			'NRT-CDG CDG-NRT'
		]);
	});
});

describe('flightTrips: a gap', () => {
	it('starts a trip at another airport after more than 21 days, and not after 21', () => {
		const from = (date: string) =>
			routesFromHome(flight('2099-03-01', 'NRT-CDG'), flight(date, 'SYD-GRU'));
		expect(from('2099-03-22')).toEqual(['NRT-CDG SYD-GRU']);
		expect(from('2099-03-23')).toEqual(['NRT-CDG', 'SYD-GRU']);
	});

	it('counts the days over a leap day and over the end of a year', () => {
		const between = (first: string, second: string) =>
			routesFromHome(flight(first, 'NRT-CDG'), flight(second, 'SYD-GRU')).length;
		expect(between('2096-02-20', '2096-03-12')).toBe(1);
		expect(between('2096-02-20', '2096-03-13')).toBe(2);
		expect(between('2097-02-20', '2097-03-13')).toBe(1);
		expect(between('2097-02-20', '2097-03-14')).toBe(2);
		expect(between('2096-12-20', '2097-01-10')).toBe(1);
		expect(between('2096-12-20', '2097-01-11')).toBe(2);
		expect(between('2096-12-20', '2098-12-21')).toBe(2);
	});

	it('starts none at the airport that the last flight reached, however long after', () => {
		expect(
			routesFromHome(flight('2099-03-01', 'NRT-CDG'), flight('2099-08-01', 'CDG-NRT'))
		).toEqual(['NRT-CDG CDG-NRT']);
	});

	it('is counted from the last flight, and not from the first of the trip', () => {
		expect(
			routesFromHome(
				flight('2099-03-01', 'NRT-CDG'),
				flight('2099-03-20', 'CDG-GRU'),
				flight('2099-04-05', 'SYD-NRT')
			)
		).toEqual(['NRT-CDG CDG-GRU SYD-NRT']);
	});
});

describe('flightTrips: home', () => {
	/**
	 * Home shows as the airport that the last trip leaves from when the history ends with a loop over
	 * every airport that could be home: in whatever order the loop is flown, one flight of it leaves home.
	 */
	const homeOf = (...flights: TripFlight[]) =>
		flightTrips([...flights, ...day('2100-01-01', 'CDG-NRT', 'NRT-SYD', 'SYD-CDG')]).at(-1)?.[0]
			.origin;

	it('is the airport that the most flights leave from, though more reach another', () => {
		expect(
			homeOf(
				...day('2099-01-01', 'SYD-NRT'),
				...day('2099-02-01', 'SYD-NRT'),
				...day('2099-03-01', 'NRT-CDG')
			)
		).toBe('SYD');
	});

	it('is on a tie the one that the most flights reach', () => {
		// NRT and SYD are each left twice. NRT is reached once, and SYD twice.
		expect(homeOf(...day('2099-01-01', 'NRT-SYD'), ...day('2099-02-01', 'SYD-GRU'))).toBe('SYD');
	});

	it('is on a second tie the first in the alphabet', () => {
		expect(homeOf()).toBe('CDG');
	});

	it('counts booked flights', () => {
		const flights = [
			flight('2099-10-01', 'CDG-SYD', 500),
			flight('2099-10-05', 'SYD-CDG', 500),
			flight('2099-12-01', 'SYD-GRU', 900),
			flight('2099-12-05', 'GRU-SYD', 900),
			flight('2099-12-08', 'SYD-GRU', 900)
		];
		// With SYD home, the past trips are CDG-SYD, and SYD-CDG, which has no way back.
		expect(routes(flights)).toEqual(['CDG-SYD', 'SYD-CDG', 'SYD-GRU GRU-SYD', 'SYD-GRU']);
		expect(typicalTrips(TODAY, flights)).toEqual([{ cabin: 'first', typicalPqp: 500 }]);
	});
});

describe('flightTrips: the order of one date', () => {
	it('starts from where the date before ended', () => {
		expect(
			routesFromHome(
				flight('2099-03-01', 'NRT-SYD'),
				...day('2099-03-02', 'CDG-GRU', 'GRU-CDG', 'SYD-CDG')
			)
		).toEqual(['NRT-SYD SYD-CDG CDG-GRU GRU-CDG']);
	});

	it('does not strand a flight by taking the first that joins', () => {
		// CDG-GRU comes first in the alphabet, and would leave the loop over SYD behind.
		expect(
			routesFromHome(
				flight('2099-03-01', 'NRT-CDG'),
				...day('2099-03-02', 'CDG-GRU', 'CDG-SYD', 'SYD-CDG')
			)
		).toEqual(['NRT-CDG CDG-SYD SYD-CDG CDG-GRU']);
	});

	it('flies a loop twice over, with flights that are the same in every field', () => {
		expect(
			routesFromHome(
				...day('2099-03-01', 'CDG-NRT', 'NRT-CDG', 'NRT-CDG'),
				...day('2099-03-02', 'CDG-NRT')
			)
		).toEqual(['NRT-CDG CDG-NRT', 'NRT-CDG CDG-NRT']);
	});

	it('flies there, back and there again away from home', () => {
		expect(
			routesFromHome(
				flight('2099-03-01', 'NRT-CDG'),
				...day('2099-03-02', 'GRU-CDG', 'CDG-GRU', 'CDG-GRU'),
				flight('2099-03-04', 'GRU-NRT')
			)
		).toEqual(['NRT-CDG CDG-GRU GRU-CDG CDG-GRU GRU-NRT']);
	});

	it('keeps two chains whole, the one that joins the date before first', () => {
		expect(
			routesFromHome(
				flight('2099-03-01', 'NRT-SYD'),
				...day('2099-03-02', 'CDG-GRU', 'GRU-JNB', 'MEL-CDG', 'SYD-MEL', 'BBB-AAA')
			)
		).toEqual(['NRT-SYD SYD-MEL MEL-CDG CDG-GRU GRU-JNB BBB-AAA']);
	});

	it('puts a flight that joins nothing before the way home', () => {
		// After the way home it would be a trip of its own.
		expect(
			routesFromHome(
				flight('2099-03-01', 'NRT-SYD'),
				...day('2099-03-02', 'CDG-NRT', 'GRU-JNB', 'AAA-CDG')
			)
		).toEqual(['NRT-SYD GRU-JNB AAA-CDG CDG-NRT']);
	});

	it('leaves home before it comes back from an airport near the one it reached', () => {
		expect(routesFromHome(...day('2099-03-01', 'CDG-NRT', 'NRT-SYD'))).toEqual(['NRT-SYD CDG-NRT']);
	});

	it('leaves home first when nothing joins the date before', () => {
		expect(routesAfterAbroad(...day('2099-01-05', 'CDG-GRU', 'NRT-SYD'))).toEqual([
			'NRT-JNB',
			'NRT-SYD CDG-GRU'
		]);
	});

	it('takes the flight that joins before a break that does as well', () => {
		// GRU-JNB then JNB-CDG has one break too, but before its first flight.
		expect(routesAfterAbroad(...day('2099-01-05', 'GRU-JNB', 'JNB-CDG'))).toEqual([
			'NRT-JNB JNB-CDG GRU-JNB'
		]);
	});

	it('reaches home before it leaves when the next date comes back from there', () => {
		expect(
			routesFromHome(...day('2099-01-01', 'CDG-NRT', 'NRT-SYD'), flight('2099-01-05', 'SYD-NRT'))
		).toEqual(['CDG-NRT', 'NRT-SYD SYD-NRT']);
		expect(
			routesFromHome(
				...day('2099-01-01', 'GRU-CDG', 'CDG-NRT', 'NRT-SYD'),
				flight('2099-01-05', 'SYD-NRT')
			)
		).toEqual(['GRU-CDG CDG-NRT', 'NRT-SYD SYD-NRT']);
	});

	it('looks at every flight of the next date, however long after', () => {
		expect(
			routesFromHome(
				...day('2099-01-01', 'CDG-NRT', 'NRT-SYD'),
				...day('2099-06-01', 'GRU-NRT', 'SYD-GRU')
			)
		).toEqual(['CDG-NRT', 'NRT-SYD SYD-GRU GRU-NRT']);
	});

	it('does not take a break more to end where the next date leaves from', () => {
		// The date ends at GRU with no break, and at CDG only with one.
		expect(
			routesFromHome(...day('2099-01-01', 'CDG-GRU', 'NRT-CDG'), flight('2099-01-05', 'CDG-NRT'))
		).toEqual(['NRT-CDG CDG-GRU CDG-NRT']);
	});

	it('orders a date of 8 flights with the fewest breaks', () => {
		// CDG-AAA joins first in the alphabet, and would leave the loop of the other seven behind.
		const loop = ['BBB', 'DDD', 'EEE', 'GRU', 'JNB', 'MEL', 'CDG'].map(
			(airport, index, all) => `${index === 0 ? 'CDG' : all[index - 1]}-${airport}`
		);
		expect(
			routesFromHome(flight('2099-03-01', 'NRT-CDG'), ...day('2099-03-02', 'CDG-AAA', ...loop))
		).toEqual([['NRT-CDG', ...loop, 'CDG-AAA'].join(' ')]);
	});

	it('has the fewest breaks, then an end that goes on, then the fewest after home', () => {
		const whole = generator(162);
		const airports = ['NRT', 'CDG', 'SYD', 'GRU'];
		for (let round = 0; round < 400; round += 1) {
			const flights = Array.from({ length: 2 + whole(4) }, () => {
				const origin = whole(4);
				const destination = (origin + 1 + whole(3)) % 4;
				return flight('2099-03-02', `${airports[origin]}-${airports[destination]}`);
			});
			const from = airports[1 + whole(3)];
			// The next date has no flight, one or two, each from an airport of its own.
			const onward = shuffled(whole, airports).slice(0, whole(3));
			const next = onward.map((airport) => flight('2099-03-03', `${airport}-JNB`));
			const before = [...HOME_IS_NRT, ...HOME_IS_NRT, flight('2099-03-01', `NRT-${from}`)];
			const cost = (order: readonly TripFlight[]) => {
				let [breaks, afterHome, at] = [0, 0, from];
				for (const { origin, destination } of order) {
					if (origin !== at) {
						breaks += 1;
						if (at === 'NRT') afterHome += 1;
					}
					at = destination;
				}
				return breaks * 10_000 + (onward.includes(at) ? 0 : 100) + afterHome;
			};
			const order = flightTrips([...before, ...flights, ...next])
				.flat()
				.slice(before.length, before.length + flights.length);
			expect(order).toHaveLength(flights.length);
			expect(cost(order), order.map(routeOf).join(' ')).toBe(
				Math.min(...permutations(flights).map(cost))
			);
		}
	});

	it('orders more flights than anyone flies in a day, and soon', () => {
		const routesOfDay = Array.from({ length: 3000 }, (_, index) =>
			index % 2 === 0 ? 'CDG-NRT' : 'NRT-CDG'
		);
		expect(routesFromHome(...day('2099-03-01', ...routesOfDay))).toEqual(
			Array.from({ length: 1500 }, () => 'NRT-CDG CDG-NRT')
		);
		// The same rule on each side of the longest exact search.
		for (const length of [8, 9, 10]) {
			const chain = ['NRT-AAA', 'AAA-BBB', 'BBB-CCC', 'CCC-DDD', 'DDD-EEE', 'EEE-FFF', 'FFF-GGG'];
			const all = [...chain, 'GGG-HHH', 'HHH-III', 'III-JJJ'].slice(0, length);
			expect(routesFromHome(...day('2099-03-01', ...all.toReversed()))).toEqual([all.join(' ')]);
		}
	});
});

describe('flightTrips: the order of the input', () => {
	it('changes nothing', () => {
		const whole = generator(20_991_019);
		const airports = ['NRT', 'CDG', 'SYD'];
		const cabins = [null, ...CABINS.map(({ value }) => value)];
		for (let round = 0; round < 200; round += 1) {
			// Few dates, airports and values, so that many flights share a date and some are identical.
			const flights = Array.from({ length: 3 + whole(25) }, () => {
				const origin = whole(3);
				const destination = (origin + 1 + whole(2)) % 3;
				return flight(
					`2099-0${1 + whole(3)}-0${1 + whole(2)}`,
					`${airports[origin]}-${airports[destination]}`,
					whole(3) * 100,
					cabins[whole(cabins.length)]
				);
			});
			const trips = flightTrips(flights);
			const typical = typicalTrips(TODAY, flights);
			for (let other = 0; other < 4; other += 1) {
				const input = shuffled(whole, flights);
				expect(flightTrips(input)).toEqual(trips);
				expect(typicalTrips(TODAY, input)).toEqual(typical);
			}
			// Every flight is in one trip, and the dates run forward.
			const inTrips = trips.flat();
			expect(new Set(inTrips)).toEqual(new Set(flights));
			expect(inTrips).toHaveLength(flights.length);
			const dates = inTrips.map((row) => row.departureDate);
			expect(dates).toEqual(dates.toSorted());
		}
	});

	it('is left as it was', () => {
		const flights = Object.freeze(day('2099-03-01', 'CDG-NRT', 'NRT-CDG'));
		expect(typicalTrips(TODAY, flights)).toEqual([{ cabin: 'first', typicalPqp: 200 }]);
		expect(flights.map(routeOf)).toEqual(['CDG-NRT', 'NRT-CDG']);
	});
});

/** One round trip from home for each PQP, a month apart, its PQP split over the two flights. */
function roundTrips(cabin: Cabin | null, ...totals: number[]): TripFlight[] {
	return totals.flatMap((pqp, index) => [
		flight(`2098-${String(index + 1).padStart(2, '0')}-10`, 'NRT-CDG', Math.floor(pqp / 2), cabin),
		flight(`2098-${String(index + 1).padStart(2, '0')}-15`, 'CDG-NRT', Math.ceil(pqp / 2), cabin)
	]);
}

describe('typicalTrips: the median', () => {
	const first = (...totals: number[]) => typicalFromHome(...roundTrips('first', ...totals));

	it('is empty for no flights', () => {
		expect(typicalFromHome()).toEqual([]);
	});

	it('is the only trip', () => {
		expect(first(700)).toEqual([{ cabin: 'first', typicalPqp: 700 }]);
	});

	it('is the middle one of an odd number of trips, by number and not as text', () => {
		expect(first(1000, 200, 300)).toEqual([{ cabin: 'first', typicalPqp: 300 }]);
	});

	it('is halfway between the middle two of an even number, rounded down', () => {
		expect(first(900, 100, 300, 500)).toEqual([{ cabin: 'first', typicalPqp: 400 }]);
		expect(first(301, 500)).toEqual([{ cabin: 'first', typicalPqp: 400 }]);
	});

	it('leaves out a trip with 0 PQP, and the cabin when it has no other', () => {
		expect(first(0, 0, 600)).toEqual([{ cabin: 'first', typicalPqp: 600 }]);
		expect(first(0, 1)).toEqual([{ cabin: 'first', typicalPqp: 1 }]);
		expect(first(0, 0)).toEqual([]);
	});
});

describe('typicalTrips: cabins', () => {
	it('gives Economy Plus, Premium Plus, First and Polaris in that order, and never economy', () => {
		const cabins: Cabin[] = ['business', 'economy', 'first', 'premium_plus', 'premium_economy'];
		const flights = cabins.flatMap((cabin, index) => [
			flight(`2099-0${index + 1}-01`, 'NRT-CDG', 100 * (index + 1), cabin),
			flight(`2099-0${index + 1}-05`, 'CDG-NRT', 0, cabin)
		]);
		expect(cabins.toSorted()).toEqual(CABINS.map(({ value }) => value).toSorted());
		expect(typicalFromHome(...flights)).toEqual([
			{ cabin: 'premium_economy', typicalPqp: 500 },
			{ cabin: 'premium_plus', typicalPqp: 400 },
			{ cabin: 'first', typicalPqp: 300 },
			{ cabin: 'business', typicalPqp: 100 }
		]);
	});

	it('gives Premium Plus only once it has a past trip (card #168)', () => {
		const others = roundTrips('premium_economy', 300, 500);
		expect(typicalFromHome(...others)).toEqual([{ cabin: 'premium_economy', typicalPqp: 400 }]);
		const booked = [
			flight('2099-11-01', 'NRT-SYD', 900, 'premium_plus'),
			flight('2099-11-09', 'SYD-NRT', 900, 'premium_plus')
		];
		expect(typicalFromHome(...others, ...booked)).toEqual([
			{ cabin: 'premium_economy', typicalPqp: 400 }
		]);
		const flown = [
			flight('2097-05-10', 'NRT-SYD', 300, 'premium_plus'),
			flight('2097-05-15', 'SYD-NRT', 400, 'premium_plus')
		];
		expect(typicalFromHome(...others, ...flown, ...booked)).toEqual([
			{ cabin: 'premium_economy', typicalPqp: 400 },
			{ cabin: 'premium_plus', typicalPqp: 700 }
		]);
	});

	it('leaves out a cabin with no trip', () => {
		expect(typicalFromHome(...roundTrips('business', 500))).toEqual([
			{ cabin: 'business', typicalPqp: 500 }
		]);
		expect(typicalFromHome(...roundTrips('economy', 500))).toEqual([]);
	});

	it.each<[Cabin | null, Cabin | null, Cabin | null]>([
		['economy', 'premium_economy', 'premium_economy'],
		['premium_economy', 'premium_plus', 'premium_plus'],
		['premium_plus', 'first', 'first'],
		['premium_plus', 'business', 'business'],
		['economy', 'premium_plus', 'premium_plus'],
		[null, 'premium_plus', 'premium_plus'],
		['premium_economy', 'first', 'first'],
		['first', 'business', 'business'],
		['economy', 'business', 'business'],
		[null, 'first', 'first'],
		[null, 'economy', null],
		[null, null, null]
	])('counts a trip with %s and %s as %s, with the PQP of both', (one, other, best) => {
		for (const [out, back] of [
			[one, other],
			[other, one]
		]) {
			const flights = [
				flight('2099-03-01', 'NRT-CDG', 300, out),
				flight('2099-03-05', 'CDG-NRT', 45, back)
			];
			expect(typicalFromHome(...flights)).toEqual(
				best === null ? [] : [{ cabin: best, typicalPqp: 345 }]
			);
		}
	});
});

describe('typicalTrips: past trips', () => {
	const past = roundTrips('first', 600);

	it('counts a trip that ends today, and not one that ends tomorrow', () => {
		const until = (date: string) =>
			typicalFromHome(
				...past,
				flight('2099-10-17', 'NRT-CDG', 1000),
				flight(date, 'CDG-NRT', 1000)
			);
		expect(until(TODAY)).toEqual([{ cabin: 'first', typicalPqp: 1300 }]);
		// The flight already flown is not counted as a short trip of its own.
		expect(until('2099-10-20')).toEqual([{ cabin: 'first', typicalPqp: 600 }]);
	});

	it('does not count a trip under way that began on the date of another way home', () => {
		const flights = [
			...past,
			flight('2099-10-15', 'CDG-NRT', 300),
			flight('2099-10-15', 'NRT-SYD', 5000),
			flight('2099-10-25', 'SYD-NRT', 5000)
		];
		// Today is between the two dates, so the way back is booked. CDG-NRT is a trip of its own.
		expect(typicalFromHome(...flights)).toEqual([{ cabin: 'first', typicalPqp: 450 }]);
		// Once it is flown, the trip counts whole.
		expect(typicalTrips('2099-10-25', [...HOME_IS_NRT, ...flights])).toEqual([
			{ cabin: 'first', typicalPqp: 600 }
		]);
	});

	it('leaves out a trip that is only booked', () => {
		const booked = [
			flight('2099-11-01', 'NRT-SYD', 5000, 'business'),
			flight('2099-11-09', 'SYD-NRT', 5000, 'business')
		];
		expect(typicalFromHome(...past, ...booked)).toEqual([{ cabin: 'first', typicalPqp: 600 }]);
	});

	it('counts a past trip with no way back with the flights it has', () => {
		expect(typicalFromHome(...past, flight('2099-03-01', 'NRT-SYD', 200))).toEqual([
			{ cabin: 'first', typicalPqp: 400 }
		]);
	});
});

describe('typicalTrips: what it refuses', () => {
	it('refuses a today or a flight that is not on a real date', () => {
		expect(() => typicalTrips('2099-02-29', [])).toThrow(RangeError);
		expect(() => typicalTrips('2099-3-14', [])).toThrow(RangeError);
		expect(() => typicalTrips(TODAY, day('2099-02-29', 'NRT-CDG'))).toThrow(RangeError);
	});

	it.each([100.5, -1, Number.NaN, Number.MAX_SAFE_INTEGER + 1])('refuses %d PQP', (pqp) => {
		expect(() => typicalTrips(TODAY, [flight('2099-05-01', 'NRT-CDG', pqp)])).toThrow(RangeError);
	});

	it('refuses a cabin that the app does not have', () => {
		const unknown = flight('2099-05-01', 'NRT-CDG', 100, 'steerage' as Cabin);
		expect(() => typicalTrips(TODAY, [unknown])).toThrow(RangeError);
	});
});
