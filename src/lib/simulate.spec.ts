import { describe, expect, it } from 'vitest';
import { dateOfDay } from './calendar-date.ts';
import type { EstimateActivity } from './estimate.ts';
import type { Cabin } from './flight-format.ts';
import type { TierId } from './qualification-years.ts';
import { validateQualificationYears } from './qualification-years.ts';
import {
	chancePercent,
	likelyRange,
	seededRandom,
	simulatedPace,
	simulatedReport,
	simulateYear,
	SIMULATION_RUNS,
	type SimulationInput
} from './simulate.ts';
import { typicalTrips, type TripFlight, type TypicalTrip } from './trips.ts';
import { yearReport, type YearReport } from './year-standing.ts';

// Every row here is fictional: dates far in the future, made-up airport codes and made-up values. Home
// is `ZHM`. 2096 and 2104 are leap years, and 2097 to 2101 are common years.

/** 2099-11-30 is the last day of its month, so December alone remains of 2099. */
const NOVEMBER_30 = '2099-11-30';

/** One flight, in Polaris unless a test says otherwise. */
function flight(
	departureDate: string,
	route: string,
	pqp: number,
	cabin: Cabin | null = 'business'
): TripFlight {
	const [origin, destination] = route.split('-');
	return { departureDate, origin, destination, cabin, pqp };
}

/** A trip from home and back, its PQP split over the way out and the way back four days later. */
function trip(departureDate: string, pqp: number, cabin: Cabin | null = 'business'): TripFlight[] {
	const [year, month, day] = departureDate.split('-').map(Number);
	const back = `${year}-${String(month).padStart(2, '0')}-${String(day + 4).padStart(2, '0')}`;
	return [
		flight(departureDate, 'ZHM-ZQA', pqp - Math.floor(pqp / 2), cabin),
		flight(back, 'ZQA-ZHM', Math.floor(pqp / 2), cabin)
	];
}

function activity(
	date: string,
	pqpTenths: number,
	annualRecurring = false,
	description = 'Fictional activity'
): EstimateActivity {
	return { date, description, pqpTenths, annualRecurring };
}

/** A tier not met, with its PQP-only threshold in whole PQP. */
function tier(id: TierId, thresholdPqp: number) {
	return {
		tier: id,
		met: false,
		pqp: { requiredTenths: thresholdPqp * 10, differenceTenths: 0, met: false },
		combined: null
	};
}

function simulate(input: Partial<SimulationInput>, runs?: number) {
	return simulateYear(
		{
			today: NOVEMBER_30,
			year: 2099,
			currentTenths: 10_000,
			flights: [],
			activity: [],
			tiers: [],
			typical: [],
			...input
		},
		runs
	);
}

/** The chance of each tier, by tier. */
function chanceOf(result: ReturnType<typeof simulate>): Record<string, number | null> {
	return Object.fromEntries((result?.tiers ?? []).map((t) => [t.tier, t.chancePercent]));
}

describe('simulateYear: the seed', () => {
	const input = {
		flights: [...trip('2098-12-05', 100), ...trip('2097-12-05', 300)],
		tiers: [tier('silver', 1050), tier('gold', 1200)],
		typical: [{ cabin: 'business', typicalPqp: 150 }] satisfies TypicalTrip[]
	};

	it('gives the same answer twice on the same day', () => {
		expect(simulate(input)).toEqual(simulate(input));
	});

	it('draws the same numbers from the same date, and other numbers from another date', () => {
		const draw = (date: string) => {
			const random = seededRandom(date);
			return Array.from({ length: 8 }, () => random());
		};
		expect(draw('2099-11-30')).toEqual(draw('2099-11-30'));
		expect(draw('2099-11-29')).not.toEqual(draw('2099-11-30'));
		for (const value of draw('2099-11-30')) {
			expect(value).toBeGreaterThanOrEqual(0);
			expect(value).toBeLessThan(1);
		}
	});

	it('gives other figures on another day with the same past to draw from', () => {
		// The 29th leaves one day of November, which has no row in any window, so only the seed differs.
		// A hundred runs make each run a whole percent of the chance.
		const on29 = simulate({ ...input, today: '2099-11-29' }, 100);
		const on30 = simulate(input, 100);
		expect(on29?.tiers).not.toEqual(on30?.tiers);
	});
});

describe('simulateYear: the weighting of the windows', () => {
	it('weighs the last 12 months twice the 12 before them', () => {
		const result = simulate({
			flights: [...trip('2098-12-05', 100), ...trip('2097-12-05', 300)],
			tiers: [tier('silver', 1100), tier('gold', 1300)]
		});
		// Every run adds 100 or 300 PQP to 1,000, and 300 in a third of them.
		const { silver, gold } = chanceOf(result);
		expect(silver).toBe(100);
		expect(gold).toBeGreaterThanOrEqual(30);
		expect(gold).toBeLessThanOrEqual(37);
		expect(result?.range).toEqual({ lowTenths: 11_000, highTenths: 13_000 });
	});

	it('halves the weight with each window further back', () => {
		const result = simulate({
			flights: [...trip('2098-12-05', 100), ...trip('2097-12-05', 200), ...trip('2096-12-05', 400)],
			tiers: [tier('silver', 1200), tier('gold', 1400)]
		});
		// Weights of 4, 2 and 1: 200 or more in three sevenths, 400 in one seventh.
		const { silver, gold } = chanceOf(result);
		expect(silver).toBeGreaterThanOrEqual(39);
		expect(silver).toBeLessThanOrEqual(46);
		expect(gold).toBeGreaterThanOrEqual(11);
		expect(gold).toBeLessThanOrEqual(17);
	});

	it('never picks a window with no data, and picks one with data in other months', () => {
		const skipped = simulate({
			flights: [...trip('2098-12-05', 100), ...trip('2096-12-05', 400)],
			tiers: [tier('gold', 1400)]
		});
		// Window 1 has nothing, so the weights are 1 and 1/4: 400 in a fifth of the runs.
		expect(chanceOf(skipped).gold).toBeGreaterThanOrEqual(17);
		expect(chanceOf(skipped).gold).toBeLessThanOrEqual(23);

		const picked = simulate({
			flights: [...trip('2098-12-05', 100), ...trip('2098-06-05', 400)],
			tiers: [tier('silver', 1100)]
		});
		// Window 1 flew in June alone, so its December adds nothing in a third of the runs.
		expect(chanceOf(picked).silver).toBeGreaterThanOrEqual(63);
		expect(chanceOf(picked).silver).toBeLessThanOrEqual(70);
	});
});

describe('simulateYear: what is drawn', () => {
	it('draws only the days after today in the month of today', () => {
		const today = '2099-10-19';
		const tiers = [tier('silver', 1500)];
		// The 10th is before today's day, in the 12 months before the last.
		const before = simulate({ today, flights: trip('2098-10-10', 500), tiers });
		expect(chanceOf(before).silver).toBe(0);
		expect(before?.range).toEqual({ lowTenths: 10_000, highTenths: 10_000 });

		const after = simulate({ today, flights: trip('2098-10-25', 500), tiers });
		expect(chanceOf(after).silver).toBe(100);
		expect(after?.range).toEqual({ lowTenths: 15_000, highTenths: 15_000 });
	});

	it('draws the whole of the month of today in a year that has not begun', () => {
		// The last 12 months' October is the 1st to the 19th of 2099 and the 20th to the 31st of 2098.
		const result = simulate({
			today: '2099-10-19',
			year: 2100,
			currentTenths: 0,
			flights: [...trip('2099-10-02', 300), ...trip('2098-10-22', 200)]
		});
		expect(result?.range).toEqual({ lowTenths: 5000, highTenths: 5000 });
	});

	it('counts a trip whole in the month it departs', () => {
		const flights = [flight('2098-11-28', 'ZHM-ZQA', 300), flight('2098-12-02', 'ZQA-ZHM', 300)];
		expect(simulate({ flights })?.range).toEqual({ lowTenths: 10_000, highTenths: 10_000 });

		const december = [flight('2098-12-01', 'ZHM-ZQA', 300), flight('2098-12-29', 'ZQA-ZHM', 300)];
		expect(simulate({ flights: december })?.range).toEqual({
			lowTenths: 16_000,
			highTenths: 16_000
		});
	});

	it('counts activity by its own date, and never draws an annual recurring row', () => {
		const result = simulate({
			activity: [
				activity('2098-12-10', 2000),
				activity('2098-12-01', 9000, true),
				activity('2099-11-15', 9000)
			]
		});
		expect(result?.range).toEqual({ lowTenths: 12_000, highTenths: 12_000 });
	});

	it('draws no Economy Plus seat in a year with the subscription', () => {
		const seats = [activity('2098-12-10', 3000, false, 'Economy Plus')];
		expect(simulate({ activity: seats })?.range.lowTenths).toBe(13_000);
		const subscribed = [...seats, activity('2099-02-01', 0, true, 'Economy Plus Subscription')];
		expect(simulate({ activity: subscribed })?.range.lowTenths).toBe(10_000);
	});

	it('draws nothing from a booked flight', () => {
		const result = simulate({
			today: '2099-10-19',
			year: 2100,
			flights: [...trip('2098-12-05', 100), ...trip('2099-12-05', 900)]
		});
		// 2099's December is after today, so the window's December is 2098's.
		expect(result?.range).toEqual({ lowTenths: 11_000, highTenths: 11_000 });
	});
});

describe('simulateYear: a booking', () => {
	const today = '2099-10-19';
	const past = [
		...trip('2098-10-25', 120),
		...trip('2098-11-10', 400),
		...trip('2098-12-05', 250),
		...trip('2097-11-03', 800),
		...trip('2097-12-12', 90),
		...trip('2096-10-27', 600),
		...trip('2096-12-20', 1000)
	];
	const tiers = [500, 1000, 1500, 2000, 2500, 3000].map((pqp, index) =>
		tier(index % 2 === 0 ? 'silver' : 'gold', pqp)
	);
	const typical: TypicalTrip[] = [{ cabin: 'business', typicalPqp: 300 }];

	/** The simulation with these flights booked, their PQP in the current total too. */
	function withBooked(booked: TripFlight[]) {
		const currentTenths = 3000 + booked.reduce((sum, { pqp }) => sum + pqp * 10, 0);
		return simulate({ today, currentTenths, flights: [...past, ...booked], tiers, typical });
	}

	it('never lowers the chance of any tier, nor the low end of the range', () => {
		const bookings: TripFlight[][] = [
			[flight('2099-10-25', 'ZHM-ZQA', 50)],
			[flight('2099-11-12', 'ZHM-ZQA', 1500)],
			[flight('2099-12-30', 'ZHM-ZQA', 10)],
			[flight('2099-11-01', 'ZHM-ZQA', 200), flight('2099-12-01', 'ZQA-ZHM', 700)],
			trip('2099-10-20', 400)
		];
		const none = withBooked([]);
		for (const booked of bookings) {
			const some = withBooked(booked);
			for (const [index, { chancePercent: chance }] of (some?.tiers ?? []).entries()) {
				expect(chance).toBeGreaterThanOrEqual(none?.tiers[index].chancePercent ?? Infinity);
			}
			for (const [index, whatIf] of (some?.whatIfs ?? []).entries()) {
				for (const [at, { chancePercent: chance }] of whatIf.tiers.entries()) {
					const before = none?.whatIfs[index].tiers[at].chancePercent ?? Infinity;
					expect(chance).toBeGreaterThanOrEqual(before);
				}
			}
			expect(some?.range.lowTenths).toBeGreaterThanOrEqual(none?.range.lowTenths ?? Infinity);
		}
	});

	it('never lowers them for any of many bookings, one after another', () => {
		const random = seededRandom('2099-01-01');
		const booked: TripFlight[] = [];
		let before = withBooked(booked);
		for (let count = 0; count < 40; count += 1) {
			// A date from October 20 to December 31, which is day 293 to day 365 of 2099.
			const day = 293 + Math.floor(random() * 73);
			const date = dateOfDay(2099, day);
			booked.push(flight(date, 'ZHM-ZQA', Math.floor(random() * 600)));
			const after = withBooked(booked);
			for (const [index, { chancePercent: chance }] of (after?.tiers ?? []).entries()) {
				expect(chance).toBeGreaterThanOrEqual(before?.tiers[index].chancePercent ?? Infinity);
			}
			expect(after?.range.lowTenths).toBeGreaterThanOrEqual(before?.range.lowTenths ?? Infinity);
			before = after;
		}
	});

	it('stands in for the drawn flying of its month, and is not counted twice', () => {
		const flights = trip('2098-12-05', 500);
		const without = simulate({ flights });
		expect(without?.range).toEqual({ lowTenths: 15_000, highTenths: 15_000 });
		// A booking of 300 in December leaves 200 of the drawn 500 to add.
		const smaller = simulate({
			flights: [...flights, flight('2099-12-20', 'ZHM-ZQA', 300)],
			currentTenths: 13_000
		});
		expect(smaller?.range).toEqual(without?.range);
		// A booking of 800 adds nothing drawn to the month.
		const larger = simulate({
			flights: [...flights, flight('2099-12-20', 'ZHM-ZQA', 800)],
			currentTenths: 18_000
		});
		expect(larger?.range).toEqual({ lowTenths: 18_000, highTenths: 18_000 });
	});
});

describe('simulateYear: December 31', () => {
	it('narrows to the current total, rounded down to a whole 100 PQP', () => {
		const result = simulate({
			today: '2099-12-31',
			currentTenths: 12_345,
			flights: [...trip('2098-12-05', 500), ...trip('2097-12-05', 900)],
			activity: [activity('2098-12-31', 4000)],
			tiers: [tier('silver', 1234), tier('gold', 1235)],
			typical: [{ cabin: 'first', typicalPqp: 1 }]
		});
		expect(result).toEqual({
			runs: SIMULATION_RUNS,
			tiers: [
				{ tier: 'silver', chancePercent: 100 },
				{ tier: 'gold', chancePercent: 0 }
			],
			range: { lowTenths: 12_000, highTenths: 12_000 },
			whatIfs: [
				{
					cabin: 'first',
					typicalPqp: 1,
					tiers: [
						{ tier: 'silver', chancePercent: 100 },
						{ tier: 'gold', chancePercent: 100 }
					]
				}
			]
		});
	});
});

describe('simulateYear: no history', () => {
	it('gives null for a year with nothing on or before today to draw from', () => {
		const booked = { flights: trip('2099-12-05', 500), currentTenths: 5000 };
		expect(simulate({ ...booked, tiers: [tier('silver', 100)] })).toBeNull();
		expect(simulate({})).toBeNull();
		expect(simulate({ activity: [activity('2100-01-05', 1000)] })).toBeNull();
	});

	it('draws from a window that holds only an annual recurring row, which adds nothing', () => {
		const result = simulate({ activity: [activity('2099-02-01', 5000, true)] });
		expect(result?.range).toEqual({ lowTenths: 10_000, highTenths: 10_000 });
	});
});

describe('simulateYear: the tiers and the what-ifs', () => {
	const flights = [...trip('2098-12-05', 100), ...trip('2097-12-05', 300)];

	it('gives no chance for a tier that is met, has its PQP reached or has a threshold of zero', () => {
		const result = simulate({
			flights,
			tiers: [
				{ ...tier('silver', 500), met: true },
				{ ...tier('gold', 500), pqp: { requiredTenths: 5000, differenceTenths: 0, met: true } },
				tier('silver', 0)
			]
		});
		expect(result?.tiers.map((t) => t.chancePercent)).toEqual([null, null, null]);
	});

	it('adds one typical trip of each cabin to every run, in the order given', () => {
		const typical: TypicalTrip[] = [
			{ cabin: 'premium_economy', typicalPqp: 100 },
			{ cabin: 'business', typicalPqp: 300 }
		];
		const result = simulate({ flights, tiers: [tier('gold', 1400)], typical });
		const base = chanceOf(result).gold ?? 0;
		expect(base).toBe(0);
		const [economyPlus, polaris] = result?.whatIfs ?? [];
		expect(economyPlus.cabin).toBe('premium_economy');
		// 1,000 and 300 and 100 reach 1,400 in a third of the runs.
		expect(economyPlus.tiers[0].chancePercent).toBeGreaterThanOrEqual(30);
		expect(economyPlus.tiers[0].chancePercent).toBeLessThanOrEqual(37);
		expect(polaris).toEqual({
			cabin: 'business',
			typicalPqp: 300,
			tiers: [{ tier: 'gold', chancePercent: 100 }]
		});
	});

	it('gives a what-if only for a cabin that typicalTrips gives, never economy', () => {
		const all = [
			...flights,
			...trip('2097-06-05', 200, 'economy'),
			...trip('2097-07-05', 200, 'first')
		];
		const typical = typicalTrips(NOVEMBER_30, all);
		const result = simulate({ flights: all, tiers: [tier('gold', 2000)], typical });
		expect(result?.whatIfs.map((whatIf) => whatIf.cabin)).toEqual(['first', 'business']);
		expect(simulate({ flights })?.whatIfs).toEqual([]);
	});

	it('throws on a number of runs that is not a whole number above zero', () => {
		for (const runs of [0, -1, 1.5, Number.NaN]) {
			expect(() => simulate({ flights }, runs)).toThrow(RangeError);
		}
	});
});

describe('the rounding', () => {
	it('rounds a chance down to a whole percent', () => {
		expect(chancePercent(996, 1000)).toBe(99);
		expect(chancePercent(1, 1000)).toBe(0);
		expect(chancePercent(1000, 1000)).toBe(100);
		expect(chancePercent(2, 3)).toBe(66);
	});

	it('takes the 10th and 90th percentiles by nearest rank, each rounded down to a whole 100 PQP', () => {
		const tenths = Array.from({ length: 10 }, (_, index) => (10 - index) * 1000 + 999);
		// Ranks 1 and 9 of ten: 1,199.9 and 9,199.9 PQP.
		expect(likelyRange(tenths)).toEqual({ lowTenths: 1000, highTenths: 9000 });
		expect(likelyRange([-5])).toEqual({ lowTenths: -1000, highTenths: -1000 });
		// Ranks 2 and 18 of twenty.
		const twenty = Array.from({ length: 20 }, (_, index) => (index + 1) * 1000);
		expect(likelyRange(twenty)).toEqual({ lowTenths: 2000, highTenths: 18_000 });
	});

	it('rounds the chance down within a simulation', () => {
		// Three runs, of which some reach the tier: the chance is a third or two thirds, rounded down.
		const result = simulate(
			{
				flights: [...trip('2098-12-05', 100), ...trip('2097-12-05', 300)],
				tiers: [tier('gold', 1300)]
			},
			3
		);
		expect([0, 33, 66, 100]).toContain(chanceOf(result).gold);
	});
});

describe('simulatedReport: a year of the years API (card #172)', () => {
	// Fictional thresholds: Silver at 3,000 PQP and Gold at 6,000, each after 2 United-operated flights.
	const check = validateQualificationYears({
		years: [2098, 2099].map((activityYear) => ({
			activityYear,
			statusYear: activityYear + 1,
			source: 'https://example.com/fictional-thresholds',
			checked: '2097-01-01',
			tiers: {
				silver: { pqp: 3000, unitedFlights: 2 },
				gold: { pqp: 6000, unitedFlights: 2 }
			}
		}))
	});
	if (!check.ok) throw new Error(check.errors.join('\n'));
	const entry = (year: number) => check.years.find((each) => each.activityYear === year) ?? null;

	/** A trip a month through 2098, in First and in Polaris by turns, and one in 2099 so far. */
	const flights = [
		...Array.from({ length: 12 }, (_, index) =>
			trip(`2098-${String(index + 1).padStart(2, '0')}-05`, 400, index % 2 ? 'business' : 'first')
		).flat(),
		...trip('2099-01-10', 600, 'first')
	].map((each) => ({ ...each, pqf: true }));
	const rows = {
		flights,
		activity: [{ ...activity('2098-06-01', 500), pqf: 0 }]
	};

	/** The year's report as of `today`, with no simulation, and its rows' typical trips. */
	function report(year: number, today: string, rowsOf = rows) {
		const typical = typicalTrips(today, rowsOf.flights);
		return {
			plain: yearReport(year, rowsOf.flights, rowsOf.activity, entry(year), today, typical),
			typical
		};
	}

	/** What `simulateYear` gives for the same report, as the rule says to call it. */
	function simulationOf({ plain, typical }: ReturnType<typeof report>, runs = SIMULATION_RUNS) {
		return simulateYear(
			{
				today: plain.asOf,
				year: plain.year,
				currentTenths: plain.totals.all.pqpTenths,
				flights: rows.flights,
				activity: rows.activity,
				tiers: plain.tiers,
				typical
			},
			runs
		);
	}

	/** A report's pace without its simulation's three fields, to compare with the plain one. */
	function unsimulated(year: YearReport) {
		if (year.pace === null) return null;
		return {
			...year.pace,
			tiers: year.pace.tiers.map((tier) => ({ ...tier, chancePercent: null })),
			range: null,
			whatIfs: null
		};
	}

	it('runs 10,000 times by default, the count measured against the Worker’s CPU time', () => {
		expect(SIMULATION_RUNS).toBe(10_000);
		const year = report(2099, '2099-03-03');
		expect(simulationOf(year)?.runs).toBe(10_000);
		expect(simulatedReport(year.plain, rows, year.typical)).toEqual(
			simulatedReport(year.plain, rows, year.typical, 10_000)
		);
		expect(simulatedReport(year.plain, rows, year.typical)).not.toEqual(
			simulatedReport(year.plain, rows, year.typical, 2000)
		);
	});

	it('gives each tier its chance, the range and each cabin’s chances of simulateYear', () => {
		const year = report(2099, '2099-03-03');
		const simulation = simulationOf(year);
		const { pace } = simulatedReport(year.plain, rows, year.typical);
		expect(simulation?.tiers.map(({ chancePercent }) => chancePercent)).toEqual([
			expect.any(Number),
			expect.any(Number)
		]);
		expect(pace?.tiers.map(({ tier, chancePercent }) => ({ tier, chancePercent }))).toEqual(
			simulation?.tiers
		);
		expect(pace?.range).toEqual(simulation?.range);
		expect(pace?.range?.lowTenths).toBeLessThan(pace?.range?.highTenths ?? NaN);
		// The what-ifs give no typical PQP, which `toBook` gives already.
		expect(pace?.whatIfs).toEqual(
			simulation?.whatIfs.map(({ cabin, tiers }) => ({ cabin, tiers }))
		);
		expect(pace?.whatIfs?.map(({ cabin }) => cabin)).toEqual(['first', 'business']);
	});

	it('changes no badge, no bar and no Safe: every other figure is the plain report’s', () => {
		for (const today of ['2099-01-01', '2099-03-03', '2099-07-31', '2099-12-30', '2099-12-31']) {
			for (const year of [2098, 2099]) {
				const plain = report(year, today);
				const simulated = simulatedReport(plain.plain, rows, plain.typical);
				expect({ ...simulated, pace: unsimulated(simulated) }, `${year}, ${today}`).toEqual(
					plain.plain
				);
				for (const tier of simulated.pace?.tiers ?? []) {
					// Safe stays 120% of the threshold, whatever the chance.
					if (tier.bar) expect(tier.bar.safeTenths).toBe((tier.bar.thresholdTenths * 120) / 100);
				}
			}
		}
	});

	it('gives the range alone with nothing to project, as on December 31', () => {
		const year = report(2099, '2099-12-31');
		const { pace } = simulatedReport(year.plain, rows, year.typical);
		expect([pace?.estimate.flights, pace?.estimate.activity]).toEqual([null, null]);
		expect(pace?.tiers.map(({ chancePercent }) => chancePercent)).toEqual([null, null]);
		// The 600 PQP of 2099's one trip, a whole 100 already.
		expect(pace?.range).toEqual({ lowTenths: 6000, highTenths: 6000 });
		expect(pace?.whatIfs).toBeNull();
	});

	it('gives none of the three for a year with no history, and no pace for a year that is over', () => {
		const booked = {
			flights: trip('2099-08-05', 900, 'first').map((each) => ({ ...each, pqf: true })),
			activity: []
		};
		const year = report(2099, '2099-03-03', booked);
		const simulated = simulatedReport(year.plain, booked, year.typical);
		expect(simulated.pace).not.toBeNull();
		expect(simulated).toEqual(year.plain);
		const over = report(2098, '2099-03-03');
		expect(over.plain.pace).toBeNull();
		expect(simulatedReport(over.plain, rows, over.typical)).toBe(over.plain);
	});

	it('gives no chance for a met tier, in the tiers or in a what-if', () => {
		const year = report(2099, '2099-03-03');
		const pace = year.plain.pace;
		if (pace === null) throw new Error('2099 has no pace.');
		const simulation = simulationOf(year);
		const metSilver = simulatedPace(
			pace,
			simulation && {
				...simulation,
				tiers: [{ tier: 'silver', chancePercent: null }, simulation.tiers[1]]
			}
		);
		expect(metSilver.tiers[0].chancePercent).toBeNull();
		expect(simulatedPace(pace, null)).toEqual(unsimulated({ ...year.plain, pace }));
	});

	it('gives the same figures for the same rows and today', () => {
		const year = report(2099, '2099-03-03');
		const again = report(2099, '2099-03-03');
		expect(simulatedReport(year.plain, rows, year.typical)).toEqual(
			simulatedReport(again.plain, rows, again.typical)
		);
	});
});
