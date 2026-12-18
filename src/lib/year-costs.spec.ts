import { describe, expect, it } from 'vitest';
import { flightAverages, flightTotals, tripsCost } from './flight-costs.ts';
import { cabinHistoryTotals, costedReport, yearFlightCosts } from './year-costs.ts';
import { yearReport } from './year-standing.ts';
import { booked, costFlight, history, over, thresholds } from './years-reads.fixtures.ts';

// Every figure here is made up.

describe('yearFlightCosts', () => {
	it('gives the averages of flight-costs.ts for all flights and for each cabin with a price', () => {
		const flights = [
			costFlight(1000, 'first', 64_000, 2500),
			costFlight(3000, 'business', 'estimate', 6000),
			costFlight(500, 'premium_plus', null),
			costFlight(90, 'economy', 15_000),
			costFlight(10, null, 2000)
		];
		const all = flightAverages(flights);
		const costs = yearFlightCosts(flights);
		expect(costs.all).toEqual({
			pqpPerDollarHundredths: all.pqpPerDollar.value,
			centsPerMile: all.dollarsPerMile.value,
			pqpPerFlight: all.pqpPerFlight.value,
			flights: 5,
			priced: 3,
			estimated: 1
		});
		// Premium Plus has no price, economy is never listed, and a flight with no cabin is in no row.
		expect(costs.cabins.map(({ cabin }) => cabin)).toEqual(['first', 'business']);
	});

	it('gives null for every figure and zero for every count with no flight', () => {
		expect(yearFlightCosts([])).toEqual({
			all: {
				pqpPerDollarHundredths: null,
				centsPerMile: null,
				pqpPerFlight: null,
				flights: 0,
				priced: 0,
				estimated: 0
			},
			cabins: []
		});
	});
});

describe('cabinHistoryTotals', () => {
	it('gives each cabin of the trips the totals of its flights, and economy none', () => {
		const flights = [
			costFlight(400, 'first', 31_000),
			costFlight(250, 'first', 'estimate'),
			costFlight(90, 'economy', 15_000)
		];
		const totals = cabinHistoryTotals(flights);
		expect([...totals.keys()]).toEqual(['premium_economy', 'premium_plus', 'first', 'business']);
		expect(totals.get('first')).toEqual(flightTotals(flights.slice(0, 2)));
		expect(totals.get('premium_plus')).toEqual(flightTotals([]));
	});
});

describe('costedReport', () => {
	it('costs each cabin of the trips to book from the history’s totals, and nothing else of the pace', () => {
		const flights = [costFlight(1000, 'first', 64_000), costFlight(3000, 'business', 'estimate')];
		const sent = booked;
		const report = costedReport(sent, flights, history);
		expect(report.flightCosts).toEqual(yearFlightCosts(flights));
		for (const [index, tier] of (report.pace?.tiers ?? []).entries()) {
			const before = sent.pace?.tiers[index];
			expect({ ...tier, toBook: null }).toEqual({ ...before, toBook: null });
			for (const [place, each] of (tier.toBook?.cabins ?? []).entries()) {
				const totals = history.get(each.cabin) ?? flightTotals([]);
				expect(each).toEqual({
					...before?.toBook?.cabins[place],
					cost: tripsCost(each.trips, each.typicalPqp, totals)
				});
			}
		}
		expect(report.pace?.whatIfs).toEqual(sent.pace?.whatIfs);
	});

	it('gives a report with no pace its flight costs alone', () => {
		const report = costedReport(over, [costFlight(100, 'business', 52_000, 700)], history);
		expect(report.pace).toBeNull();
		expect(report.flightCosts?.cabins.map(({ cabin }) => cabin)).toEqual(['business']);
	});

	it('replaces the costs that yearReport gives, of the year’s flights with no price', () => {
		const report = yearReport(
			2099,
			[
				{ departureDate: '2098-12-20', pqp: 900, pqf: false },
				{ departureDate: '2099-01-20', pqp: 2000, pqf: false },
				{ departureDate: '2099-02-20', pqp: 1001, pqf: false }
			],
			[],
			thresholds(2099),
			'2099-03-03'
		);
		expect(report.flightCosts).toEqual({
			all: {
				pqpPerDollarHundredths: null,
				centsPerMile: null,
				pqpPerFlight: 1500,
				flights: 2,
				priced: 0,
				estimated: 0
			},
			cabins: []
		});
		const flights = [costFlight(2000, 'first', 150_000), costFlight(1001, 'first', 'estimate')];
		expect(costedReport(report, flights, history).flightCosts).toEqual(yearFlightCosts(flights));
	});

	it('throws when the flights given are not as many as the year’s', () => {
		const report = yearReport(
			2099,
			[{ departureDate: '2099-01-20', pqp: 2000, pqf: false }],
			[],
			thresholds(2099),
			'2099-03-03'
		);
		expect(() => costedReport(report, [], history)).toThrow(RangeError);
		const two = [costFlight(1000, null, null), costFlight(1000, null, null)];
		expect(() => costedReport(report, two, history)).toThrow(RangeError);
		expect(costedReport(report, two.slice(1), history).flightCosts?.all.flights).toBe(1);
	});
});
