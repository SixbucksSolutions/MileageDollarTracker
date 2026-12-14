// Test support: a D1 database whose batches wait for each other, so that a test can make two writes
// race for real. Every batch is held until `parties` batches have arrived, and then all of them go
// to D1 at once, so each request has made every read it makes before its batch before any batch
// runs.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// This file MUST NOT be imported by code that ships in the Worker.

/** A database that holds its batches, with counts of the batches that ran and that failed. */
export interface RacingDb {
	/** The database, to pass where the code under test takes one. */
	db: D1Database;
	/** How many batches have been sent to D1. */
	readonly batches: number;
	/** How many of them D1 refused. */
	readonly failures: number;
}

/** Wraps `db` so that its batches wait until `parties` of them have arrived. */
export function racingDb(db: D1Database, parties: number): RacingDb {
	let arrived = 0;
	let batches = 0;
	let failures = 0;
	let release: () => void = () => {};
	const allArrived = new Promise<void>((resolve) => (release = resolve));
	const batch = async (statements: D1PreparedStatement[]) => {
		arrived += 1;
		if (arrived >= parties) release();
		await allArrived;
		batches += 1;
		try {
			return await db.batch(statements);
		} catch (error) {
			failures += 1;
			throw error;
		}
	};
	const wrapped = new Proxy(db, {
		get(target, name): unknown {
			if (name === 'batch') return batch;
			const value: unknown = Reflect.get(target, name, target);
			return typeof value === 'function' ? (value as () => unknown).bind(target) : value;
		}
	});
	return {
		db: wrapped,
		get batches() {
			return batches;
		},
		get failures() {
			return failures;
		}
	};
}
