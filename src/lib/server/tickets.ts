// The only code that writes the `tickets` table and the `ticket_id` of a flight (card #181).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// A ticket is one base airfare in whole US cents, with its flights linked to it, and its airfare is
// split across them by `splitAirfare` in `src/lib/ticket-split.ts` on every read, never stored
// (migration 0010; Terry, 2026-12-10 and 2026-12-18).
//
// - Every query MUST use bound parameters, and a value MUST NOT be interpolated into SQL. A list of
//   ids is bound as one JSON array and read with `json_each`, so that its length does not count
//   against D1's limit of bound parameters.
// - A ticket MUST have at least one flight (`parseTicketJson` refuses an empty list), and each of its
//   flights MUST exist and be on no other ticket. Any flight MAY be picked, past or booked. The check
//   MUST run inside the D1 batch that writes, as a guard that inserts a ticket with a null uuid, which
//   the table's NOT NULL refuses, so that a flight deleted or put on another ticket between a read and
//   the write fails the whole batch and nothing is saved. A flight is on a ticket only when its
//   `ticket_id` names a saved ticket, as `ON_TICKET` in `flights.ts` tests it.
// - Linking a flight to a ticket MUST set its `price_cents` to null in the same batch (architect,
//   2026-12-18, review of #178), because a flight on a ticket takes its price from the ticket.
// - A flight taken off a ticket by a replace, or left by a delete of its ticket, has no price, so it
//   is estimated. Its `ticket_id` MUST be cleared in the same batch as the replace or the delete,
//   because `ticket_id` has no foreign key (migration 0010).
// - A ticket is never left with no flight through this code: a replace MUST name at least one flight,
//   no ticket MAY take a flight that is on another, and `deleteFlight` refuses a flight on a ticket. A
//   ticket that has no flight all the same, which only a restore part way through can leave, is read
//   with an empty list of flights.
// - Linking or unlinking a flight sets its `updated_at`, because its price changes. Every write of a
//   ticket sets the ticket's `updated_at`.
import { splitAirfare } from '#lib/ticket-split.ts';
import type { TicketInput } from '#lib/ticket-json.ts';
import { ON_TICKET } from './flights.ts';
import { addWithKey, bodySha256, type KeyedAddResult } from './idempotency.ts';

/** One flight of a ticket: its id and its share of the airfare in whole US cents. */
export interface TicketFlight {
	id: string;
	shareCents: number;
}

/** A saved ticket, with its flights in the order of the split: by date, then flight number, then id. */
export interface Ticket {
	id: string;
	airfareCents: number;
	flights: TicketFlight[];
}

/** Why a flight of a ticket's body cannot be put on it. */
export type FlightConflictReason = 'not-found' | 'on-another-ticket';

/** A flight of a ticket's body that cannot be put on it: its id, and why. */
export interface FlightConflict {
	id: string;
	reason: FlightConflictReason;
}

type TicketRow = { uuid: string; airfare_cents: number };

type TicketFlightRow = {
	uuid: string;
	departure_date: string;
	flight_number: number | null;
	pqp: number;
	ticket_id: string;
};

const flightColumns = 'uuid, departure_date, flight_number, pqp, ticket_id';

/** The tickets of `rows`, in their order, each with its flights from `flights` and their shares. */
function toTickets(rows: readonly TicketRow[], flights: readonly TicketFlightRow[]): Ticket[] {
	const byTicket = new Map<string, TicketFlightRow[]>();
	for (const flight of flights) {
		const list = byTicket.get(flight.ticket_id) ?? [];
		list.push(flight);
		byTicket.set(flight.ticket_id, list);
	}
	return rows.map((row) => {
		const shares = splitAirfare(
			row.airfare_cents,
			(byTicket.get(row.uuid) ?? []).map((flight) => ({
				id: flight.uuid,
				departureDate: flight.departure_date,
				flightNumber: flight.flight_number,
				pqp: flight.pqp
			}))
		);
		// The map is in the split's order.
		return {
			id: row.uuid,
			airfareCents: row.airfare_cents,
			flights: [...shares].map(([id, shareCents]) => ({ id, shareCents }))
		};
	});
}

/**
 * Lists every ticket, the most recently saved first, and, within a second of `created_at`, the
 * higher rowid first, as the flights are listed. Its tickets and their flights are read in one batch,
 * so that a write cannot land between them. Throws when the database fails.
 */
export async function listTickets(db: D1Database): Promise<Ticket[]> {
	const [tickets, flights] = await db.batch<TicketRow | TicketFlightRow>([
		db.prepare('SELECT uuid, airfare_cents FROM tickets ORDER BY created_at DESC, rowid DESC'),
		db.prepare(`SELECT ${flightColumns} FROM flights WHERE ticket_id IN (SELECT uuid FROM tickets)`)
	]);
	return toTickets(tickets.results as TicketRow[], flights.results as TicketFlightRow[]);
}

/** Reads one ticket, or null when no ticket has that id. Throws when the database fails. */
export async function getTicket(db: D1Database, id: string): Promise<Ticket | null> {
	const [tickets, flights] = await db.batch<TicketRow | TicketFlightRow>([
		db.prepare('SELECT uuid, airfare_cents FROM tickets WHERE uuid = ?').bind(id),
		db.prepare(`SELECT ${flightColumns} FROM flights WHERE ticket_id = ?`).bind(id)
	]);
	return toTickets(tickets.results as TicketRow[], flights.results as TicketFlightRow[])[0] ?? null;
}

/** The ids as one JSON array, to bind as a single parameter. */
function idsJson(ids: readonly string[]): string {
	return JSON.stringify(ids);
}

/**
 * True, in SQL, when no flight with the id `j.value` exists that is free for the ticket bound as
 * `?2`: on no ticket, or on that one.
 */
const notFree =
	'NOT EXISTS (SELECT 1 FROM flights WHERE flights.uuid = j.value ' +
	`AND NOT (${ON_TICKET} AND flights.ticket_id IS NOT ?2))`;

/** The guard that fails the batch when a flight of `ids` is missing or on a ticket other than `ticketId`. */
function guardFlights(db: D1Database, ids: readonly string[], ticketId: string) {
	return db
		.prepare(
			`INSERT INTO tickets (uuid, airfare_cents) SELECT NULL, 1 FROM json_each(?1) AS j WHERE ${notFree}`
		)
		.bind(idsJson(ids), ticketId);
}

/** Links the flights of `ids` to `ticketId` and clears their typed price. */
function linkFlights(db: D1Database, ids: readonly string[], ticketId: string) {
	return db
		.prepare(
			"UPDATE flights SET ticket_id = ?1, price_cents = NULL, updated_at = datetime('now') " +
				'WHERE uuid IN (SELECT value FROM json_each(?2)) AND ticket_id IS NOT ?1'
		)
		.bind(ticketId, idsJson(ids));
}

/**
 * Finds the flights of `ids` that cannot be put on the ticket `ticketId`, in the order of `ids`:
 * those that do not exist and those on another saved ticket. None means the guard would pass.
 */
export async function findFlightConflicts(
	db: D1Database,
	ids: readonly string[],
	ticketId: string | null
): Promise<FlightConflict[]> {
	const { results } = await db
		.prepare(
			`SELECT j.value AS id, flights.uuid AS found, ` +
				`(${ON_TICKET} AND flights.ticket_id IS NOT ?2) AS taken ` +
				'FROM json_each(?1) AS j LEFT JOIN flights ON flights.uuid = j.value ORDER BY j.key'
		)
		.bind(idsJson(ids), ticketId)
		.all<{ id: string; found: string | null; taken: number | null }>();
	const conflicts: FlightConflict[] = [];
	for (const row of results) {
		if (row.found === null) conflicts.push({ id: row.id, reason: 'not-found' });
		else if (row.taken === 1) conflicts.push({ id: row.id, reason: 'on-another-ticket' });
	}
	return conflicts;
}

/** The statements that save a new ticket under `id`, after the guard on its flights. */
function prepareCreate(db: D1Database, id: string, input: TicketInput): D1PreparedStatement[] {
	return [
		guardFlights(db, input.flightIds, id),
		db
			.prepare('INSERT INTO tickets (uuid, airfare_cents) VALUES (?, ?)')
			.bind(id, input.airfareCents),
		linkFlights(db, input.flightIds, id)
	];
}

/** What an add of a ticket came to, apart from a keyed add's own answers. */
export type TicketAddResult =
	| KeyedAddResult
	/** A flight of the body is missing or on another ticket. Nothing was saved. */
	| { kind: 'conflict'; conflicts: FlightConflict[] };

/**
 * Runs an add's batch, or its keyed add, and turns a failure of the guard into the conflicts it
 * found. Any other failure is thrown.
 */
async function guarded(
	db: D1Database,
	input: TicketInput,
	add: () => Promise<KeyedAddResult>
): Promise<TicketAddResult> {
	try {
		return await add();
	} catch (error) {
		const conflicts = await findFlightConflicts(db, input.flightIds, null);
		if (conflicts.length > 0) return { kind: 'conflict', conflicts };
		throw error;
	}
}

/**
 * Saves a new ticket under a fresh `crypto.randomUUID()`, links its flights to it and clears their
 * typed prices, all in one batch, or saves nothing and returns the flights that stop it.
 */
export async function createTicket(db: D1Database, input: TicketInput): Promise<TicketAddResult> {
	return guarded(db, input, async () => {
		const id = crypto.randomUUID();
		await db.batch(prepareCreate(db, id, input));
		return { kind: 'created', id };
	});
}

/**
 * The SHA-256 of a ticket's body as an `Idempotency-Key` compares it: the airfare, and the sorted ids
 * joined by commas, in the canonical form that `idempotency.ts` describes.
 */
export function ticketBodySha256(input: TicketInput): Promise<string> {
	return bodySha256({
		airfareCents: input.airfareCents,
		flightIds: [...input.flightIds].sort().join(',')
	});
}

/**
 * Saves a new ticket for an add that carries an `Idempotency-Key`, by the rules of `idempotency.ts`:
 * the key, the ticket and its links are saved in one batch, and a key that an earlier add saved
 * answers the add without saving anything. A flight that stops it is returned as for
 * {@link createTicket}, and the key is not saved.
 */
export async function createTicketWithKey(
	db: D1Database,
	input: TicketInput,
	key: string,
	now: Date = new Date()
): Promise<TicketAddResult> {
	const sha = await ticketBodySha256(input);
	return guarded(db, input, () =>
		addWithKey(db, {
			key,
			resource: 'tickets',
			bodySha256: sha,
			now,
			insert: (id) => prepareCreate(db, id, input)
		})
	);
}

/** What a replace of a ticket came to. */
export type TicketReplaceResult =
	{ kind: 'done' } | { kind: 'not-found' } | { kind: 'conflict'; conflicts: FlightConflict[] };

/**
 * Replaces a ticket's airfare and its flights in one batch: the flights it no longer lists are taken
 * off it, and so have no price, and those it now lists are linked and their typed prices cleared.
 * The batch first checks that the ticket is still saved and that each listed flight exists and is on
 * no other ticket, and saves nothing when either fails. Throws when the database fails otherwise.
 */
export async function replaceTicket(
	db: D1Database,
	id: string,
	input: TicketInput
): Promise<TicketReplaceResult> {
	const ids = idsJson(input.flightIds);
	try {
		await db.batch([
			db
				.prepare(
					'INSERT INTO tickets (uuid, airfare_cents) SELECT NULL, 1 ' +
						'WHERE NOT EXISTS (SELECT 1 FROM tickets WHERE uuid = ?)'
				)
				.bind(id),
			guardFlights(db, input.flightIds, id),
			db
				.prepare(
					"UPDATE tickets SET airfare_cents = ?, updated_at = datetime('now') WHERE uuid = ?"
				)
				.bind(input.airfareCents, id),
			db
				.prepare(
					"UPDATE flights SET ticket_id = NULL, updated_at = datetime('now') " +
						'WHERE ticket_id = ?1 AND uuid NOT IN (SELECT value FROM json_each(?2))'
				)
				.bind(id, ids),
			linkFlights(db, input.flightIds, id)
		]);
	} catch (error) {
		if ((await getTicket(db, id)) === null) return { kind: 'not-found' };
		const conflicts = await findFlightConflicts(db, input.flightIds, id);
		if (conflicts.length > 0) return { kind: 'conflict', conflicts };
		throw error;
	}
	return { kind: 'done' };
}

/**
 * Deletes a ticket and takes its flights off it in one batch, so that each of them has no price and
 * is estimated. Returns false when no ticket has that id, and throws when the database fails.
 */
export async function deleteTicket(db: D1Database, id: string): Promise<boolean> {
	const [, deleted] = await db.batch([
		db
			.prepare(
				"UPDATE flights SET ticket_id = NULL, updated_at = datetime('now') WHERE ticket_id = ?"
			)
			.bind(id),
		db.prepare('DELETE FROM tickets WHERE uuid = ?').bind(id)
	]);
	return deleted.meta.changes > 0;
}
