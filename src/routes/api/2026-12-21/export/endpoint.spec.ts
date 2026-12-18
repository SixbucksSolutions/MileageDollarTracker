import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setWorkerEnv } from '#lib/server/test-support/platform.ts';
import {
	API_VERSION,
	exportPath,
	flightsCsvExportPath,
	flightsPath,
	importsPath,
	pqpActivityCsvExportPath,
	pqpActivityPath
} from '#lib/api.ts';
import { FLIGHT_CSV_FIELDS, PQP_ACTIVITY_CSV_FIELDS } from '#lib/export-csv.ts';
import { flownMiles } from '#lib/flown-miles.ts';
import { createFlight, type FlightInput } from '#lib/server/flights.ts';
import { createPqpActivity, type PqpActivityInput } from '#lib/server/pqp-activity.ts';
import { readSchemaVersion } from '#lib/server/schema-version.ts';
import {
	apiEvent,
	corsHeaders,
	expectProblem,
	omit
} from '#lib/server/test-support/api-request.ts';
import { startTestDb, type TestDb } from '#lib/server/test-support/miniflare-d1.ts';

// The routes are imported after the platform module, which puts the adapter's platform in place.
const json = await import('./+server.ts');
const flightsCsv = await import('./flights.csv/+server.ts');
const activityCsv = await import('./pqp-activity.csv/+server.ts');
const flightsList = await import('../flights/+server.ts');
const activityList = await import('../pqp-activity/+server.ts');
const imports = await import('../flights/imports/+server.ts');

// Every row is fictional: airports from the table on dates far in the future, made-up flight
// numbers and made-up descriptions.
const flight: FlightInput = {
	departureDate: '2099-01-01',
	origin: 'SFO',
	destination: 'ORD',
	flightNumber: 9999,
	cabin: 'business',
	fareClass: 'J',
	priceCents: 12345,
	pqp: 678,
	pqf: true,
	flownMiles: 1846
};

/** A flight with every optional field null. */
const bare: FlightInput = {
	departureDate: '2099-01-02',
	origin: 'NRT',
	destination: 'CDG',
	flightNumber: 9998,
	cabin: null,
	fareClass: null,
	priceCents: null,
	pqp: 0,
	pqf: false,
	flownMiles: null
};

const purchase: PqpActivityInput = {
	activityDate: '2099-01-03',
	description: 'Fictional seat purchase, "extra" legroom',
	pqpTenths: 605,
	pqf: false,
	annualRecurring: false
};

/** A negative row, such as a refund. */
const refund: PqpActivityInput = {
	activityDate: '2099-01-04',
	description: 'Fictional refund',
	pqpTenths: -605,
	pqf: false,
	annualRecurring: false
};

const partner: PqpActivityInput = {
	activityDate: '2099-01-05',
	description: 'ZZ 9990 SYD - GRU',
	pqpTenths: 2500,
	pqf: true,
	annualRecurring: false
};

/** The one row of the seed that is annual recurring. */
const marked: PqpActivityInput = {
	activityDate: '2099-01-01',
	description: 'Fictional yearly bonus',
	pqpTenths: 400,
	pqf: false,
	annualRecurring: true
};

const NOW = '2099-01-01T23:59:58.123Z';

let testDb: TestDb | undefined;
let db: D1Database;

beforeAll(async () => {
	testDb = await startTestDb();
	db = testDb.db;
	setWorkerEnv({ DB: db });
});

beforeEach(async () => {
	await testDb?.reset();
	vi.useFakeTimers({ toFake: ['Date'] });
	vi.setSystemTime(new Date(NOW));
});

afterEach(() => {
	vi.useRealTimers();
});

afterAll(async () => {
	setWorkerEnv({});
	await testDb?.dispose();
});

type Handler = (event: never) => Promise<Response>;

function call(handler: unknown, path: string, method = 'GET') {
	return (handler as Handler)(apiEvent(path, { method }) as never);
}

const getJson = () => call(json.GET, exportPath());
const getFlightsCsv = () => call(flightsCsv.GET, flightsCsvExportPath());
const getActivityCsv = () => call(activityCsv.GET, pqpActivityCsvExportPath());

/** A flight or a PQP activity row of the export. */
type Item = { id: string } & Record<string, unknown>;

/** A ticket of the export. */
interface Ticket {
	id: string;
	airfareCents: number;
}

/** The export's JSON body. */
interface ExportBody {
	apiVersion: string;
	schemaVersion: number;
	exportedAt: string;
	flights: Item[];
	activity: Item[];
	tickets: Ticket[];
}

// Fictional tickets: made-up ids and airfares.
const TICKET_A = '00000000-0000-4000-8000-0000000000a1';
const TICKET_B = '00000000-0000-4000-8000-0000000000b2';
const NO_TICKET = '00000000-0000-4000-8000-0000000000c3';

/** Saves a ticket with its airfare, `at` apart from the others so that the order is certain. */
async function saveTicket(id: string, airfareCents: number, createdAt: string) {
	await db
		.prepare(
			'INSERT INTO tickets (uuid, airfare_cents, created_at, updated_at) VALUES (?1, ?2, ?3, ?3)'
		)
		.bind(id, airfareCents, createdAt)
		.run();
}

/** Puts the flight with this flight number on a ticket, as the code that writes links will. */
async function putOnTicket(flightNumber: number, ticketId: string) {
	await db
		.prepare('UPDATE flights SET ticket_id = ?1 WHERE flight_number = ?2')
		.bind(ticketId, flightNumber)
		.run();
}

async function seed() {
	await createFlight(db, flight);
	await createFlight(db, bare);
	await createPqpActivity(db, purchase);
	await createPqpActivity(db, refund);
	await createPqpActivity(db, partner);
	await createPqpActivity(db, marked);
}

const routes = [
	['the JSON', exportPath(), json, 'mileage-dollar-tracker-2099-01-01.json', 'application/json'],
	[
		'the flights’ CSV',
		flightsCsvExportPath(),
		flightsCsv,
		'mileage-dollar-tracker-flights-2099-01-01.csv',
		'text/csv; charset=utf-8'
	],
	[
		'the PQP activity’s CSV',
		pqpActivityCsvExportPath(),
		activityCsv,
		'mileage-dollar-tracker-pqp-activity-2099-01-01.csv',
		'text/csv; charset=utf-8'
	]
] as const;

describe.each(routes)('GET of %s', (_, path, mod, fileName, contentType) => {
	it('answers 200 as an attachment named for the date in UTC, with no-store', async () => {
		await seed();
		const response = await call(mod.GET, path);
		expect(response.status).toBe(200);
		expect(response.headers.get('content-type')).toBe(contentType);
		expect(response.headers.get('content-disposition')).toBe(`attachment; filename="${fileName}"`);
		expect(response.headers.get('cache-control')).toBe('no-store');
		expect(response.headers.get('x-content-type-options')).toBe('nosniff');
		expect(corsHeaders(response)).toEqual([]);
	});

	it('names the file for the date in UTC, not the local date', async () => {
		vi.setSystemTime(new Date('2099-01-02T00:00:00.000Z'));
		const response = await call(mod.GET, path);
		expect(response.headers.get('content-disposition')).toBe(
			`attachment; filename="${fileName.replace('2099-01-01', '2099-01-02')}"`
		);
	});

	it('answers an empty database with 200', async () => {
		const response = await call(mod.GET, path);
		expect(response.status).toBe(200);
	});

	it.each(['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'])(
		'answers %s with 405 and Allow: GET, HEAD',
		async (method) => {
			const response = await call(mod.fallback, path, method);
			await expectProblem(response, 405);
			expect(response.headers.get('allow')).toBe('GET, HEAD');
		}
	);

	// SvelteKit answers HEAD with the GET handler and the runtime drops the body; neither runs
	// here, because these tests call the handlers directly. This checks the GET handler answers a
	// HEAD request with the same status and headers, and npm run preview checked the rest.
	it('answers a HEAD request through GET with the same status and headers', async () => {
		await seed();
		const get = await call(mod.GET, path);
		const head = await call(mod.GET, path, 'HEAD');
		expect(head.status).toBe(200);
		expect([...head.headers]).toEqual([...get.headers]);
	});

	it('is not prerendered, and has only GET and the fallback', () => {
		expect(mod.prerender).toBe(false);
		expect(Object.keys(mod).sort()).toEqual(['GET', 'fallback', 'prerender']);
	});

	it('answers 500 as problem JSON, with nothing of the cause, when the database fails', async () => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		setWorkerEnv({ DB: undefined });
		try {
			const response = await call(mod.GET, path);
			const problem = await expectProblem(response, 500);
			expect(problem.detail).toBe('The server could not complete the request.');
			expect(response.headers.get('content-disposition')).toBeNull();
		} finally {
			setWorkerEnv({ DB: db });
			error.mockRestore();
		}
	});
});

describe(`GET ${exportPath()}`, () => {
	it('answers the API version, the schema version, the time and every flight and row', async () => {
		await seed();
		const body = await (await getJson()).json<ExportBody>();
		expect(Object.keys(body)).toEqual([
			'apiVersion',
			'schemaVersion',
			'exportedAt',
			'flights',
			'activity',
			'tickets'
		]);
		const schema = await readSchemaVersion(db);
		expect(schema.ok).toBe(true);
		expect(body).toMatchObject({
			apiVersion: API_VERSION,
			schemaVersion: schema.ok ? schema.version : -1,
			exportedAt: NOW
		});
		expect(body.flights).toHaveLength(2);
		expect(body.activity).toHaveLength(4);
		expect(body.tickets).toEqual([]);
	});

	it('gives flights and activity exactly as GET of the flights and the PQP activity give them', async () => {
		await seed();
		await saveTicket(TICKET_A, 45600, '2099-01-01 08:00:00');
		await putOnTicket(9999, TICKET_A);
		const body = await (await getJson()).json<ExportBody>();
		const flights = await (await call(flightsList.GET, flightsPath())).json<Item[]>();
		const activity = await (await call(activityList.GET, pqpActivityPath())).json();
		// Every field, the ticket, the share, the estimate and the worked-out miles included.
		expect(body.flights).toEqual(flights);
		expect(JSON.stringify(body.flights)).toBe(JSON.stringify(flights));
		expect(body.activity).toEqual(activity);
		expect(JSON.stringify(body.activity)).toBe(JSON.stringify(activity));
		expect(body.flights.map((item) => item.id)).toEqual(flights.map((item) => item.id));
	});

	it('gives each flight its ticketId and its flown miles worked out from its airports (card #182)', async () => {
		await seed();
		await saveTicket(TICKET_A, 45600, '2099-01-01 08:00:00');
		await putOnTicket(9999, TICKET_A);
		const { flights } = await (await getJson()).json<ExportBody>();
		expect(flights.map(({ flightNumber, ticketId }) => [flightNumber, ticketId])).toEqual([
			[9998, null],
			[9999, TICKET_A]
		]);
		// The distance between the airports, not the typed 1846 and not the null of a flight with none.
		expect(flights.map(({ flownMiles }) => flownMiles)).toEqual([
			flownMiles('NRT', 'CDG'),
			flownMiles('SFO', 'ORD')
		]);
		expect(flownMiles('SFO', 'ORD')).not.toBe(flight.flownMiles);
		expect(flights[0].flownMiles).not.toBeNull();
	});

	it('gives every ticket with its id and its whole airfare, oldest first, a ticket with no flight too (card #182)', async () => {
		await seed();
		await saveTicket(TICKET_B, 78900, '2099-01-02 08:00:00');
		await saveTicket(TICKET_A, 45600, '2099-01-01 08:00:00');
		await putOnTicket(9999, TICKET_A);
		await putOnTicket(9998, TICKET_A);
		const { tickets, flights } = await (await getJson()).json<ExportBody>();
		expect(tickets).toEqual([
			{ id: TICKET_A, airfareCents: 45600 },
			{ id: TICKET_B, airfareCents: 78900 }
		]);
		expect(flights.map(({ ticketId }) => ticketId)).toEqual([TICKET_A, TICKET_A]);
	});

	it('gives a null ticketId for a flight whose ticket is not saved, as every read does (card #182)', async () => {
		await seed();
		await putOnTicket(9999, NO_TICKET);
		const { flights, tickets } = await (await getJson()).json<ExportBody>();
		expect(flights.map(({ ticketId }) => ticketId)).toEqual([null, null]);
		expect(tickets).toEqual([]);
	});

	it('keeps nulls, a negative PQP and a one-decimal PQP as the API gives them', async () => {
		await seed();
		const body = await (await getJson()).json<ExportBody>();
		const saved = body.flights.find((item) => item.flightNumber === 9998);
		// The flown miles are worked out from the airports, and zero PQP gives no estimate (card #181).
		expect(saved).toMatchObject({
			cabin: null,
			fareClass: null,
			priceCents: null,
			// Worked out from its airports, where the typed value is null.
			flownMiles: flownMiles('NRT', 'CDG'),
			estimatedPriceCents: null,
			ticketId: null
		});
		expect(body.activity.map((row) => row.pqp)).toEqual([250, -60.5, 60.5, 40]);
	});

	it('gives the annual recurring mark as a boolean', async () => {
		await seed();
		const body = await (await getJson()).json<ExportBody>();
		expect(body.activity.map((row) => row.annualRecurring)).toEqual([false, false, false, true]);
	});

	it('has the CSV fields as each item’s keys, in the same order', async () => {
		await seed();
		const body = await (await getJson()).json<ExportBody>();
		// A flight's JSON is the CSV's fields but for the two ticket columns, which the JSON gives as
		// `ticketId`, and the ticket's airfare is in the JSON's `tickets`. `estimatedPriceCents` is
		// in both, before them (card #181).
		const jsonFields = [...FLIGHT_CSV_FIELDS.slice(0, -2), 'ticketId'];
		for (const item of body.flights) expect(Object.keys(item)).toEqual(jsonFields);
		for (const row of body.activity) expect(Object.keys(row)).toEqual(PQP_ACTIVITY_CSV_FIELDS);
	});

	it('gives a cabin by its stored value, in the JSON and in the CSV (card #167)', async () => {
		await createFlight(db, { ...flight, cabin: 'premium_economy' });
		await createFlight(db, { ...flight, departureDate: '2099-01-02', cabin: 'business' });
		const { flights } = await (await getJson()).json<ExportBody>();
		expect(flights.map(({ cabin }) => cabin)).toEqual(['business', 'premium_economy']);
		const csv = await (await getFlightsCsv()).text();
		const at = FLIGHT_CSV_FIELDS.indexOf('cabin');
		expect(
			csv
				.split('\r\n')
				.slice(1, -1)
				.map((line) => line.split(',')[at])
		).toEqual(['business', 'premium_economy']);
	});

	it('gives a Premium Plus flight as premium_plus, beside Economy Plus, in the JSON and the CSV (card #168)', async () => {
		await createFlight(db, { ...flight, cabin: 'premium_economy' });
		await createFlight(db, { ...flight, departureDate: '2099-01-02', cabin: 'premium_plus' });
		const { flights } = await (await getJson()).json<ExportBody>();
		expect(flights.map(({ cabin }) => cabin)).toEqual(['premium_plus', 'premium_economy']);
		const csv = await (await getFlightsCsv()).text();
		const at = FLIGHT_CSV_FIELDS.indexOf('cabin');
		expect(
			csv
				.split('\r\n')
				.slice(1, -1)
				.map((line) => line.split(',')[at])
		).toEqual(['premium_plus', 'premium_economy']);
	});

	it('answers empty lists from an empty database', async () => {
		const body = await (await getJson()).json<ExportBody>();
		expect(body.flights).toEqual([]);
		expect(body.activity).toEqual([]);
		expect(typeof body.schemaVersion).toBe('number');
	});

	it('reads the tables in one D1 batch, so that a write cannot land between them', async () => {
		await seed();
		await saveTicket(TICKET_A, 45600, '2099-01-01 08:00:00');
		// A database that records what is asked of it and passes each call on.
		const calls: string[] = [];
		const recording = {
			prepare(sql: string) {
				calls.push('prepare');
				return db.prepare(sql);
			},
			batch(statements: D1PreparedStatement[]) {
				calls.push(`batch of ${statements.length}`);
				return db.batch(statements);
			}
		};
		setWorkerEnv({ DB: recording });
		try {
			const body = await (await getJson()).json<ExportBody>();
			expect(body.flights).toHaveLength(2);
			expect(body.activity).toHaveLength(4);
			expect(body.tickets).toHaveLength(1);
		} finally {
			setWorkerEnv({ DB: db });
		}
		// Every statement it prepares goes into the one batch, so none is run on its own.
		expect(calls).toEqual(['prepare', 'prepare', 'prepare', 'prepare', 'batch of 4']);
	});

	it('gives lists that the bulk import accepts as they are, into an empty database', async () => {
		await seed();
		const exported = await (await getJson()).json<ExportBody>();
		await testDb?.reset();

		const response = await imports.POST(
			apiEvent(importsPath(), {
				method: 'POST',
				json: { flights: exported.flights, activity: exported.activity }
			}) as never
		);
		expect(response.status).toBe(201);

		// The ids are new, because the import writes its own, and everything else is the same.
		const again = await (await getJson()).json<ExportBody>();
		const withoutIds = (items: Item[]) => items.map((item) => omit(item, 'id'));
		expect(withoutIds(again.flights)).toEqual(withoutIds(exported.flights));
		expect(withoutIds(again.activity)).toEqual(withoutIds(exported.activity));
	});

	it('gives flights on a ticket that the bulk import accepts as they are, ignoring their ticketId (card #182)', async () => {
		await seed();
		await saveTicket(TICKET_A, 45600, '2099-01-01 08:00:00');
		await putOnTicket(9999, TICKET_A);
		const exported = await (await getJson()).json<ExportBody>();
		expect(exported.flights.some(({ ticketId }) => ticketId === TICKET_A)).toBe(true);
		await testDb?.reset();

		const response = await importLists(exported);
		expect(response.status).toBe(201);
		// The import does not read `tickets`, so no flight comes back on a ticket.
		const again = await (await getJson()).json<ExportBody>();
		expect(again.tickets).toEqual([]);
		expect(again.flights.map(({ ticketId }) => ticketId)).toEqual([null, null]);
	});
});

/** Posts the export's lists to the bulk import, as they are. */
function importLists(exported: ExportBody) {
	return imports.POST(
		apiEvent(importsPath(), {
			method: 'POST',
			json: { flights: exported.flights, activity: exported.activity }
		}) as never
	);
}

// The limits of the import that stop an export from going back in as it is, pinned so that a
// change to either is seen here and in the README.
describe('the limits of a round trip through the import', () => {
	it('refuses an export with two flights a POST saved alike, and saves nothing', async () => {
		await createFlight(db, flight);
		await createFlight(db, flight);
		const exported = await (await getJson()).json<ExportBody>();
		expect(exported.flights).toHaveLength(2);
		await testDb?.reset();

		const response = await importLists(exported);
		const problem = await expectProblem(response, 409);
		expect(problem).toMatchObject({ duplicates: [{ index: 1, duplicateOf: 0 }] });
		const after = await (await getJson()).json<ExportBody>();
		expect(after.flights).toEqual([]);
		expect(after.activity).toEqual([]);
	});

	it('saves each copy of repeated activity rows', async () => {
		await createPqpActivity(db, purchase);
		await createPqpActivity(db, purchase);
		const exported = await (await getJson()).json<ExportBody>();
		await testDb?.reset();

		const response = await importLists(exported);
		expect(response.status).toBe(201);
		const after = await (await getJson()).json<ExportBody>();
		expect(after.activity.map((row) => omit(row, 'id'))).toEqual(
			exported.activity.map((row) => omit(row, 'id'))
		);
	});

	it('refuses a flight saved with no flight number, as a POST does', async () => {
		await createFlight(db, { ...flight, flightNumber: null });
		const exported = await (await getJson()).json<ExportBody>();
		expect(exported.flights[0].flightNumber).toBeNull();
		await testDb?.reset();

		const response = await importLists(exported);
		const problem = (await expectProblem(response, 400)) as {
			invalid?: { index: number; errors: Record<string, string> }[];
		};
		expect(problem.invalid?.map((item) => item.index)).toEqual([0]);
		expect(Object.keys(problem.invalid?.[0].errors ?? {})).toEqual(['flightNumber']);
	});
});

describe(`GET ${flightsCsvExportPath()}`, () => {
	it('answers a header row and one CRLF row per flight, in the JSON’s order', async () => {
		await seed();
		const { flights } = await (await getJson()).json<ExportBody>();
		const csv = await (await getFlightsCsv()).text();
		const lines = csv.split('\r\n');
		expect(lines.at(-1)).toBe('');
		expect(lines[0]).toBe(FLIGHT_CSV_FIELDS.join(','));
		// The flown miles are worked out, and both ticket columns are empty for a flight on no ticket.
		expect(lines.slice(1, -1)).toEqual([
			`${flights[0].id},2099-01-02,NRT,CDG,UA,9998,,,,USD,0,false,${flownMiles('NRT', 'CDG')},,,`,
			`${flights[1].id},2099-01-01,SFO,ORD,UA,9999,business,J,12345,USD,678,true,${flownMiles('SFO', 'ORD')},,,`
		]);
	});

	it('ends the header with ticket_id and ticket_airfare_cents, so that every older column keeps its place (card #182)', async () => {
		const lines = (await (await getFlightsCsv()).text()).split('\r\n');
		expect(lines[0]).toBe(
			'id,departureDate,origin,destination,airline,flightNumber,cabin,fareClass,priceCents,currency,pqp,pqf,flownMiles,estimatedPriceCents,ticket_id,ticket_airfare_cents'
		);
	});

	it('gives each flight its ticket’s id and its whole airfare, repeated on every flight of the ticket (card #182)', async () => {
		await seed();
		await createFlight(db, { ...bare, departureDate: '2099-01-03', flightNumber: 9997 });
		await saveTicket(TICKET_A, 45600, '2099-01-01 08:00:00');
		await putOnTicket(9999, TICKET_A);
		await putOnTicket(9998, TICKET_A);
		const rows = (await (await getFlightsCsv()).text()).split('\r\n').slice(1, -1);
		const last = (row: string) => row.split(',').slice(-2);
		// Newest departure first: 9997 on no ticket, then 9998 and 9999 on the one ticket.
		expect(rows.map((row) => row.split(',')[5])).toEqual(['9997', '9998', '9999']);
		expect(rows.map(last)).toEqual([
			['', ''],
			[TICKET_A, '45600'],
			[TICKET_A, '45600']
		]);
	});

	it('gives empty ticket columns for a flight whose ticket is not saved (card #182)', async () => {
		await seed();
		await putOnTicket(9999, NO_TICKET);
		const rows = (await (await getFlightsCsv()).text()).split('\r\n').slice(1, -1);
		expect(rows.map((row) => row.split(',').slice(-2))).toEqual([
			['', ''],
			['', '']
		]);
	});

	it('answers only the header row for an empty database', async () => {
		expect(await (await getFlightsCsv()).text()).toBe(FLIGHT_CSV_FIELDS.join(',') + '\r\n');
	});
});

describe(`GET ${pqpActivityCsvExportPath()}`, () => {
	it('answers a header row and one row per activity row, quoted, in the JSON’s order', async () => {
		await seed();
		const { activity } = await (await getJson()).json<ExportBody>();
		const csv = await (await getActivityCsv()).text();
		expect(csv).toBe(
			[
				PQP_ACTIVITY_CSV_FIELDS.join(','),
				`${activity[0].id},2099-01-05,ZZ 9990 SYD - GRU,250,1,false`,
				`${activity[1].id},2099-01-04,Fictional refund,-60.5,0,false`,
				`${activity[2].id},2099-01-03,"Fictional seat purchase, ""extra"" legroom",60.5,0,false`,
				`${activity[3].id},2099-01-01,Fictional yearly bonus,40,0,true`,
				''
			].join('\r\n')
		);
	});

	it('quotes a description with a line break, which a row saved past the rules could hold', async () => {
		const id = await createPqpActivity(db, {
			...purchase,
			description: 'Fictional, "quoted"\r\nline'
		});
		expect(await (await getActivityCsv()).text()).toBe(
			`${PQP_ACTIVITY_CSV_FIELDS.join(',')}\r\n` +
				`${id},2099-01-03,"Fictional, ""quoted""\r\nline",60.5,0,false\r\n`
		);
	});

	it('answers only the header row for an empty database', async () => {
		expect(await (await getActivityCsv()).text()).toBe(PQP_ACTIVITY_CSV_FIELDS.join(',') + '\r\n');
	});
});
