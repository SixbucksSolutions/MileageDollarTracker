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
	/** Drops every table and applies the files in `migrations/` again, so a test starts fresh. */
	reset: () => Promise<void>;
	/** Stops workerd. A test file MUST call it once, after its last test. */
	dispose: () => Promise<void>;
};

/**
 * Splits a migration file into its statements, after removing `--` comments.
 *
 * It does not understand quoted strings or trigger bodies, so a migration with a `;` or `--` inside
 * a string, or a CREATE TRIGGER ... BEGIN ... END, would be split wrongly and fail loudly in the
 * tests.
 */
function statements(sql: string): string[] {
	return sql
		.replace(/--.*$/gm, '')
		.split(';')
		.map((statement) => statement.trim())
		.filter((statement) => statement !== '');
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
		const reset = async () => {
			const { results } = await db
				.prepare(
					"SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'"
				)
				.all<{ name: string }>();
			for (const { name } of results) {
				await db.prepare(`DROP TABLE "${name}"`).run();
			}
			const files = readdirSync(migrationsDir)
				.filter((file) => file.endsWith('.sql'))
				.sort();
			for (const file of files) {
				const sql = readFileSync(migrationsDir + file, 'utf8');
				await db.batch(statements(sql).map((statement) => db.prepare(statement)));
			}
		};
		await reset();
		return { db, reset, dispose: () => miniflare.dispose() };
	} catch (error) {
		await miniflare.dispose();
		throw error;
	}
}
