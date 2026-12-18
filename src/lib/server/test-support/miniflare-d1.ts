// Test support: a real D1 database, served by Miniflare's workerd, with the repository's migrations
// applied.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// This file MUST NOT be imported by code that ships in the Worker.
import { Miniflare } from 'miniflare';
import { bindings } from 'cf/config';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const migrationsDir = fileURLToPath(new URL('../../../../migrations/', import.meta.url));

/** A running Miniflare with one D1 database, and the means to reset and stop it. */
export type TestDb = {
	/** The D1 database, as the Worker's `DB` binding sees it. */
	db: D1Database;
	/**
	 * Drops every table and applies the files in `migrations/` again, so a test starts fresh. With
	 * `through`, it applies only the files numbered up to and including that number, so a test can
	 * put rows into an older schema and then call `applyMigration`.
	 */
	reset: (through?: number) => Promise<void>;
	/** Applies the one migration file with that number, such as 4 for `0004_...sql`. */
	applyMigration: (number: number) => Promise<void>;
	/**
	 * Applies every migration file numbered above `after`, in order, so that today's code, which
	 * needs the newest schema, can run on rows saved at an older one.
	 */
	applyMigrationsAfter: (after: number) => Promise<void>;
	/** Stops workerd. A test file MUST call it once, after its last test. */
	dispose: () => Promise<void>;
};

/**
 * Splits a migration file into its statements, after removing `--` comments.
 *
 * A `CREATE [TEMP] TRIGGER ... BEGIN ... END` is kept as one statement: the statements inside its
 * body end in `;`, and the trigger ends at the first statement that is only `END`, so a CASE
 * expression's `END` inside a body does not end it. It does not understand quoted strings, so a
 * migration with a `;` or `--` inside a string would be split wrongly and fail loudly in the
 * tests.
 */
export function statements(sql: string): string[] {
	const parts = sql
		.replace(/--.*$/gm, '')
		.split(';')
		.map((part) => part.trim());
	const result: string[] = [];
	let trigger: string[] | null = null;
	for (const part of parts) {
		if (trigger !== null) {
			trigger.push(part);
			if (/^END$/i.test(part)) {
				result.push(trigger.join(';\n'));
				trigger = null;
			}
		} else if (/^CREATE\s+(TEMP\s+|TEMPORARY\s+)?TRIGGER\b/i.test(part)) {
			trigger = [part];
		} else if (part !== '') {
			result.push(part);
		}
	}
	// A trigger with no closing END is a mistake in the migration, so it fails loudly.
	if (trigger !== null) throw new Error('A CREATE TRIGGER has no closing END.');
	return result;
}

/** The migration files in name order, each with the number its name starts with. */
function migrationFiles(): { file: string; number: number }[] {
	return readdirSync(migrationsDir)
		.filter((file) => file.endsWith('.sql'))
		.sort()
		.map((file) => ({ file, number: Number.parseInt(file, 10) }));
}

async function applyFile(db: D1Database, file: string): Promise<void> {
	const sql = readFileSync(migrationsDir + file, 'utf8');
	await db.batch(statements(sql).map((statement) => db.prepare(statement)));
}

/**
 * Starts Miniflare with an empty D1 database named `DB` and returns it with the migrations applied.
 * If the start fails, Miniflare is stopped before the error is rethrown.
 *
 * The migrations are the real files in `migrations/`, applied in name order, so a test exercises
 * the same SQL that `npm run db:migrate:local` and the deploy workflow run.
 */
export async function startTestDb(): Promise<TestDb> {
	const miniflare = new Miniflare({
		workers: [
			{
				config: {
					name: 'test-db-host',
					compatibilityDate: '2026-12-09',
					env: { DB: bindings.d1({ name: 'test-db', id: 'test-db' }) }
				},
				legacy: {
					serviceWorkerScript:
						'addEventListener("fetch", (event) => event.respondWith(new Response("ok")))'
				}
			}
		]
	});
	try {
		const db = await miniflare.getD1Database('DB');
		const reset = async (through = Number.POSITIVE_INFINITY) => {
			const { results } = await db
				.prepare(
					"SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'"
				)
				.all<{ name: string }>();
			for (const { name } of results) {
				await db.prepare(`DROP TABLE "${name}"`).run();
			}
			for (const { file, number } of migrationFiles()) {
				if (number <= through) await applyFile(db, file);
			}
		};
		const applyMigration = async (wanted: number) => {
			const found = migrationFiles().find(({ number }) => number === wanted);
			if (found === undefined) throw new Error(`There is no migration numbered ${wanted}.`);
			await applyFile(db, found.file);
		};
		const applyMigrationsAfter = async (after: number) => {
			for (const { file, number } of migrationFiles()) {
				if (number > after) await applyFile(db, file);
			}
		};
		await reset();
		return {
			db,
			reset,
			applyMigration,
			applyMigrationsAfter,
			dispose: () => miniflare.dispose()
		};
	} catch (error) {
		await miniflare.dispose();
		throw error;
	}
}
